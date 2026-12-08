/**
 * apps/web/lib/github-stats.ts
 *
 * Server-side GitHub repository metadata fetcher with Redis fresh + stale caching,
 * strict timeout protection, and zero fabricated fallback metrics.
 */

import { getRedisClient } from '@stuvin/redis'
import { getOpenSourceConfig } from './open-source'

export interface GitHubRepoStats {
  repo: string
  repoUrl: string
  stars: number | null
  forks: number | null
  openIssues: number | null
  license: string
  available: boolean
  stale: boolean
  fetchedAt: string | null
  minDisplay: number
}

const FRESH_TTL_SECONDS = 3600 // 1 hour
const STALE_TTL_SECONDS = 86_400 // 24 hours
const FETCH_TIMEOUT_MS = 2500

interface CachedPayload {
  stars: number
  forks: number
  openIssues: number
  license: string
  fetchedAt: string
}

// In-process L1 memoization to avoid redundant Redis/network work within a single worker burst
const memoryCache = new Map<string, { payload: CachedPayload; expiresAt: number }>()

function parseCachedPayload(raw: string | null): CachedPayload | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<CachedPayload>
    if (
      typeof parsed.stars === 'number' &&
      Number.isFinite(parsed.stars) &&
      parsed.stars >= 0 &&
      typeof parsed.forks === 'number' &&
      Number.isFinite(parsed.forks) &&
      parsed.forks >= 0 &&
      typeof parsed.openIssues === 'number' &&
      Number.isFinite(parsed.openIssues) &&
      parsed.openIssues >= 0 &&
      typeof parsed.fetchedAt === 'string'
    ) {
      return {
        stars: Math.floor(parsed.stars),
        forks: Math.floor(parsed.forks),
        openIssues: Math.floor(parsed.openIssues),
        license: typeof parsed.license === 'string' && parsed.license ? parsed.license : 'AGPL-3.0',
        fetchedAt: parsed.fetchedAt,
      }
    }
  } catch {
    // Corrupted cache entry; fall through to refresh
  }
  return null
}

async function readRedisKey(key: string): Promise<string | null> {
  try {
    const client = getRedisClient()
    if (client.status === 'wait') {
      await client.connect()
    }
    if (client.status !== 'ready') return null
    return await client.get(key)
  } catch {
    return null
  }
}

async function writeRedisKey(key: string, value: string, ttlSeconds: number): Promise<void> {
  try {
    const client = getRedisClient()
    if (client.status === 'wait') {
      await client.connect()
    }
    if (client.status !== 'ready') return
    await client.set(key, value, 'EX', ttlSeconds)
  } catch {
    // Non-fatal: degraded mode continues without Redis
  }
}

export interface FetchGitHubStatsOptions {
  fetchImpl?: typeof fetch
  env?: Record<string, string | undefined>
  skipRedis?: boolean
}

export async function getGitHubRepoStats(
  options: FetchGitHubStatsOptions = {},
): Promise<GitHubRepoStats> {
  const env = options.env ?? process.env
  const config = getOpenSourceConfig(env)
  const freshKey = `stuvin:public:github-stats:fresh:${config.repo}`
  const staleKey = `stuvin:public:github-stats:stale:${config.repo}`

  // 1. Check L1 in-memory cache
  const now = Date.now()
  const memHit = memoryCache.get(config.repo)
  if (memHit && memHit.expiresAt > now) {
    return {
      repo: config.repo,
      repoUrl: config.repoUrl,
      stars: memHit.payload.stars,
      forks: memHit.payload.forks,
      openIssues: memHit.payload.openIssues,
      license: memHit.payload.license,
      available: true,
      stale: false,
      fetchedAt: memHit.payload.fetchedAt,
      minDisplay: config.starMinDisplay,
    }
  }

  // 2. Check L2 Redis fresh cache
  if (!options.skipRedis) {
    const redisFresh = parseCachedPayload(await readRedisKey(freshKey))
    if (redisFresh) {
      memoryCache.set(config.repo, {
        payload: redisFresh,
        expiresAt: now + 5 * 60 * 1000,
      })
      return {
        repo: config.repo,
        repoUrl: config.repoUrl,
        stars: redisFresh.stars,
        forks: redisFresh.forks,
        openIssues: redisFresh.openIssues,
        license: redisFresh.license,
        available: true,
        stale: false,
        fetchedAt: redisFresh.fetchedAt,
        minDisplay: config.starMinDisplay,
      }
    }
  }

  // 3. Live GitHub API lookup with strict AbortController timeout
  const fetchFn = options.fetchImpl ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)

  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'STUVIN-Web/1.0 (+https://stuvin.com)',
      'X-GitHub-Api-Version': '2022-11-28',
    }
    const token = (env.GITHUB_TOKEN || '').trim()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }

    const res = await fetchFn(`https://api.github.com/repos/${config.repo}`, {
      headers,
      signal: controller.signal,
      cache: 'no-store',
    })

    if (res.ok) {
      const data = (await res.json()) as {
        stargazers_count?: unknown
        forks_count?: unknown
        open_issues_count?: unknown
        license?: { spdx_id?: unknown } | null
      }

      if (typeof data.stargazers_count === 'number' && Number.isFinite(data.stargazers_count)) {
        const payload: CachedPayload = {
          stars: Math.max(0, Math.floor(data.stargazers_count)),
          forks:
            typeof data.forks_count === 'number' && Number.isFinite(data.forks_count)
              ? Math.max(0, Math.floor(data.forks_count))
              : 0,
          openIssues:
            typeof data.open_issues_count === 'number' && Number.isFinite(data.open_issues_count)
              ? Math.max(0, Math.floor(data.open_issues_count))
              : 0,
          license:
            typeof data.license?.spdx_id === 'string' &&
            data.license.spdx_id &&
            data.license.spdx_id !== 'NOASSERTION'
              ? data.license.spdx_id
              : config.licenseName,
          fetchedAt: new Date().toISOString(),
        }

        memoryCache.set(config.repo, {
          payload,
          expiresAt: Date.now() + 5 * 60 * 1000,
        })

        if (!options.skipRedis) {
          const serialized = JSON.stringify(payload)
          await Promise.all([
            writeRedisKey(freshKey, serialized, FRESH_TTL_SECONDS),
            writeRedisKey(staleKey, serialized, STALE_TTL_SECONDS),
          ])
        }

        return {
          repo: config.repo,
          repoUrl: config.repoUrl,
          stars: payload.stars,
          forks: payload.forks,
          openIssues: payload.openIssues,
          license: payload.license,
          available: true,
          stale: false,
          fetchedAt: payload.fetchedAt,
          minDisplay: config.starMinDisplay,
        }
      }
    }
  } catch {
    // Timeout, offline, or rate-limited — degrade gracefully to stale cache or unavailable state
  } finally {
    clearTimeout(timer)
  }

  // 4. Stale Redis fallback (if GitHub API is temporarily unreachable or rate-limited)
  if (!options.skipRedis) {
    const redisStale = parseCachedPayload(await readRedisKey(staleKey))
    if (redisStale) {
      return {
        repo: config.repo,
        repoUrl: config.repoUrl,
        stars: redisStale.stars,
        forks: redisStale.forks,
        openIssues: redisStale.openIssues,
        license: redisStale.license,
        available: true,
        stale: true,
        fetchedAt: redisStale.fetchedAt,
        minDisplay: config.starMinDisplay,
      }
    }
  }

  // 5. Clean unavailable fallback — zero fabricated star counts
  return {
    repo: config.repo,
    repoUrl: config.repoUrl,
    stars: null,
    forks: null,
    openIssues: null,
    license: config.licenseName,
    available: false,
    stale: false,
    fetchedAt: null,
    minDisplay: config.starMinDisplay,
  }
}

export function clearGitHubStatsMemoryCache(): void {
  memoryCache.clear()
}
