import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@stuvin/db', () => ({
  prisma: {},
  platformPrisma: {
    organization: { findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null) },
    customDomain: { findFirst: vi.fn(async () => null) },
  },
}))

vi.mock('@stuvin/auth', () => ({
  validateImpersonationSession: vi.fn(async () => ({ valid: false })),
  isCommunityEdition: vi.fn(() => false),
}))

vi.mock('@stuvin/redis', () => ({
  getRedisClient: vi.fn(() => ({ status: 'end', connect: vi.fn(), get: vi.fn(), set: vi.fn() })),
  checkRateLimit: vi.fn(async () => true),
  getTenantFromCache: vi.fn(async () => null),
  setTenantInCache: vi.fn(async () => undefined),
  getTenantCacheKey: vi.fn((scope: string, key: string) => `${scope}:${key}`),
  invalidateTenantCache: vi.fn(async () => undefined),
}))

import { proxy } from '@/proxy'
import {
  formatDisplayStarCount,
  getDocsCanonicalUrl,
  getDocsInternalHref,
  getDocsLink,
  getGitHubEditUrl,
  getMainSiteHref,
  getOpenSourceConfig,
} from '@/lib/open-source'
import {
  clearGitHubStatsMemoryCache,
  getGitHubRepoStats,
} from '@/lib/github-stats'
import {
  ORDERED_DOCS,
  getAdjacentDocs,
  getDocBySlug,
  searchDocs,
} from '@/lib/docs/registry'

describe('STUVIN Open Source configuration & star formatting', () => {
  it('defaults to stuvin-hq/stuvin with a >= 50 star display threshold', () => {
    const cfg = getOpenSourceConfig({})
    expect(cfg.repo).toBe('stuvin-hq/stuvin')
    expect(cfg.repoUrl).toBe('https://github.com/stuvin-hq/stuvin')
    expect(cfg.discussionsUrl).toBe('https://github.com/stuvin-hq/stuvin/discussions')
    expect(cfg.starMinDisplay).toBe(50)
    expect(cfg.licenseName).toBe('AGPL-3.0')
  })

  it('normalizes repository overrides and generates GitHub edit links', () => {
    const cfg = getOpenSourceConfig({
      NEXT_PUBLIC_GITHUB_REPO: 'https://github.com/stuvin-hq/stuvin.git',
      NEXT_PUBLIC_GITHUB_STAR_MIN_DISPLAY: '100',
    })
    expect(cfg.repo).toBe('stuvin-hq/stuvin')
    expect(cfg.starMinDisplay).toBe(100)
    expect(getGitHubEditUrl('/README.md', { NEXT_PUBLIC_GITHUB_REPO: 'stuvin-hq/stuvin' })).toBe(
      'https://github.com/stuvin-hq/stuvin/edit/main/README.md',
    )
  })

  it('hides star counts below threshold and formats counts cleanly above threshold', () => {
    expect(formatDisplayStarCount(null, 50)).toBeNull()
    expect(formatDisplayStarCount(0, 50)).toBeNull()
    expect(formatDisplayStarCount(49, 50)).toBeNull()
    expect(formatDisplayStarCount(50, 50)).toBe('50')
    expect(formatDisplayStarCount(999, 50)).toBe('999')
    expect(formatDisplayStarCount(1000, 50)).toBe('1k')
    expect(formatDisplayStarCount(1250, 50)).toBe('1.3k')
    expect(formatDisplayStarCount(12400, 50)).toBe('12.4k')
  })

  it('computes canonical docs.stuvin.com URLs and environment-aware links', () => {
    expect(getDocsCanonicalUrl('', { APP_DOMAIN: 'stuvin.com' })).toBe('https://docs.stuvin.com/')
    expect(getDocsCanonicalUrl('self-hosting/docker', { APP_DOMAIN: 'stuvin.com' })).toBe(
      'https://docs.stuvin.com/self-hosting/docker',
    )
    expect(getDocsLink('/self-hosting/docker', { NEXT_PUBLIC_APP_DOMAIN: 'stuvin.com' })).toBe(
      'https://docs.stuvin.com/self-hosting/docker',
    )
    expect(getDocsLink('/self-hosting/docker', { NEXT_PUBLIC_APP_DOMAIN: 'localhost' })).toBe(
      '/docs/self-hosting/docker',
    )
    expect(
      getDocsLink('/self-hosting/docker', {
        NEXT_PUBLIC_APP_DOMAIN: 'stuvin.com',
        NEXT_PUBLIC_STUVIN_EDITION: 'community',
      }),
    ).toBe('/docs/self-hosting/docker')

    expect(getDocsInternalHref('', true)).toBe('/')
    expect(getDocsInternalHref('self-hosting/docker', true)).toBe('/self-hosting/docker')
    expect(getDocsInternalHref('', false)).toBe('/docs')
    expect(getDocsInternalHref('self-hosting/docker', false)).toBe('/docs/self-hosting/docker')
    expect(getMainSiteHref('/pricing', true, { NEXT_PUBLIC_APP_DOMAIN: 'stuvin.com' })).toBe(
      'https://stuvin.com/pricing',
    )
    expect(getMainSiteHref('/pricing', false)).toBe('/pricing')
  })
})

describe('GitHub stats server fetcher', () => {
  afterEach(() => {
    clearGitHubStatsMemoryCache()
  })

  it('parses real GitHub API payload cleanly', async () => {
    const mockFetch = (async () =>
      new Response(
        JSON.stringify({
          stargazers_count: 128,
          forks_count: 19,
          open_issues_count: 4,
          license: { spdx_id: 'AGPL-3.0' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as unknown as typeof fetch

    const stats = await getGitHubRepoStats({
      fetchImpl: mockFetch,
      skipRedis: true,
      env: { NEXT_PUBLIC_GITHUB_REPO: 'stuvin-hq/stuvin' },
    })

    expect(stats.available).toBe(true)
    expect(stats.stars).toBe(128)
    expect(stats.forks).toBe(19)
    expect(stats.openIssues).toBe(4)
    expect(stats.license).toBe('AGPL-3.0')
    expect(stats.minDisplay).toBe(50)
  })

  it('degrades safely with null stars (zero fabricated numbers) on rate-limit or network error', async () => {
    const rateLimitedFetch = (async () =>
      new Response(JSON.stringify({ message: 'API rate limit exceeded' }), {
        status: 403,
      })) as unknown as typeof fetch

    const stats = await getGitHubRepoStats({
      fetchImpl: rateLimitedFetch,
      skipRedis: true,
      env: { NEXT_PUBLIC_GITHUB_REPO: 'stuvin-hq/stuvin' },
    })

    expect(stats.available).toBe(false)
    expect(stats.stars).toBeNull()
    expect(stats.license).toBe('AGPL-3.0')
  })
})

describe('STUVIN Docs registry integrity & brand capitalization', () => {
  it('contains unique slugs, valid internal links, bilingual content, and zero mixed-case brand names', () => {
    const slugs = new Set<string>()
    expect(ORDERED_DOCS.length).toBeGreaterThanOrEqual(10)

    for (const doc of ORDERED_DOCS) {
      expect(slugs.has(doc.slug)).toBe(false)
      slugs.add(doc.slug)

      for (const locale of ['vi', 'en'] as const) {
        const content = doc[locale]
        expect(content.title.trim().length).toBeGreaterThan(0)
        expect(content.description.trim().length).toBeGreaterThan(0)
        expect(content.sections.length).toBeGreaterThan(0)

        const serialized = JSON.stringify(content)
        expect(/\bStuvin\b/.test(serialized)).toBe(false)

        for (const section of content.sections) {
          for (const block of section.blocks) {
            if (block.type === 'cards') {
              for (const card of block.items) {
                if (!card.external) {
                  expect(getDocBySlug(card.href)).not.toBeNull()
                }
              }
            }
          }
        }
      }
    }

    const dockerDoc = getDocBySlug(['self-hosting', 'docker'])
    expect(dockerDoc?.slug).toBe('self-hosting/docker')

    const adj = getAdjacentDocs('self-hosting/docker')
    expect(adj.prev).not.toBeNull()
    expect(adj.next).not.toBeNull()

    const resultsVi = searchDocs('Docker', 'vi')
    expect(resultsVi.some((r) => r.slug === 'self-hosting/docker')).toBe(true)
    const resultsEn = searchDocs('FORCE RLS', 'en')
    expect(resultsEn.some((r) => r.slug === 'architecture')).toBe(true)
  })
})

describe('docs.stuvin.com & docs.localhost proxy routing', () => {
  it('rewrites docs.localhost requests to /docs without tenant lookup', async () => {
    const reqRoot = new NextRequest('http://docs.localhost:4000/', {
      headers: { host: 'docs.localhost:4000' },
    })
    const resRoot = await proxy(reqRoot)
    expect(resRoot.status).toBe(200)
    expect(resRoot.headers.get('x-middleware-rewrite')).toBe('http://docs.localhost:4000/docs')

    const reqArticle = new NextRequest('http://docs.localhost:4000/self-hosting/docker', {
      headers: { host: 'docs.localhost:4000' },
    })
    const resArticle = await proxy(reqArticle)
    expect(resArticle.status).toBe(200)
    expect(resArticle.headers.get('x-middleware-rewrite')).toBe(
      'http://docs.localhost:4000/docs/self-hosting/docker',
    )

    const reqRedundant = new NextRequest('http://docs.localhost:4000/docs/editions', {
      headers: { host: 'docs.localhost:4000' },
    })
    const resRedundant = await proxy(reqRedundant)
    expect(resRedundant.status).toBe(301)
    expect(resRedundant.headers.get('location')).toBe('http://docs.localhost:4000/editions')
  })

  it('passes through /docs on localhost directly for local development', async () => {
    const req = new NextRequest('http://localhost:4000/docs/self-hosting/docker', {
      headers: { host: 'localhost:4000' },
    })
    const res = await proxy(req)
    expect(res.status).toBe(200)
    expect(res.headers.get('location')).toBeNull()
  })
})
