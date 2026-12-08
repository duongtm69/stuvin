/**
 * apps/web/lib/open-source.ts
 *
 * Single source of truth for STUVIN Open Source (Community Edition) URLs,
 * GitHub organization/repository configuration, star-display thresholds,
 * and Docs subdomain / path URL helpers.
 */

const DEFAULT_GITHUB_REPO = 'stuvin-hq/stuvin'
const DEFAULT_STAR_MIN_DISPLAY = 50
const DEFAULT_PUBLIC_APP_DOMAIN = 'stuvin.com'

export interface OpenSourceConfig {
  repo: string
  org: string
  repoName: string
  repoUrl: string
  issuesUrl: string
  discussionsUrl: string
  releasesUrl: string
  licenseUrl: string
  contributingUrl: string
  securityUrl: string
  starMinDisplay: number
  licenseName: 'AGPL-3.0'
}

function normalizeRepoSlug(raw?: string | null): string {
  const cleaned = (raw ?? '')
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '')

  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cleaned)) {
    return cleaned
  }
  return DEFAULT_GITHUB_REPO
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback
  const parsed = Number.parseInt(raw.trim(), 10)
  if (!Number.isFinite(parsed) || parsed < 0) return fallback
  return parsed
}

export function getOpenSourceConfig(
  env: Record<string, string | undefined> = process.env,
): OpenSourceConfig {
  const repo = normalizeRepoSlug(env.NEXT_PUBLIC_GITHUB_REPO || env.GITHUB_REPO)
  const [org = 'stuvin-hq', repoName = 'stuvin'] = repo.split('/')
  const repoUrl = `https://github.com/${repo}`
  const discussionsUrl =
    (env.NEXT_PUBLIC_COMMUNITY_DISCUSSIONS_URL || '').trim() ||
    `${repoUrl}/discussions`
  const starMinDisplay = parsePositiveInt(
    env.NEXT_PUBLIC_GITHUB_STAR_MIN_DISPLAY,
    DEFAULT_STAR_MIN_DISPLAY,
  )

  return {
    repo,
    org,
    repoName,
    repoUrl,
    issuesUrl: `${repoUrl}/issues`,
    discussionsUrl,
    releasesUrl: `${repoUrl}/releases`,
    licenseUrl: `${repoUrl}/blob/main/LICENSE`,
    contributingUrl: `${repoUrl}/blob/main/CONTRIBUTING.md`,
    securityUrl: `${repoUrl}/blob/main/SECURITY.md`,
    starMinDisplay,
    licenseName: 'AGPL-3.0',
  }
}

export function getGitHubEditUrl(
  repoRelativePath: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const { repoUrl } = getOpenSourceConfig(env)
  const cleanRel = repoRelativePath.replace(/^\/+/, '')
  return `${repoUrl}/edit/main/${cleanRel}`
}

/**
 * Formats GitHub star count cleanly (e.g. 50 -> "50", 1250 -> "1.3k", 12400 -> "12.4k").
 * Returns null if below the configured display threshold so cold-start repos
 * render a clean GitHub button without low numeric counts.
 */
export function formatDisplayStarCount(
  stars: number | null | undefined,
  minDisplay: number = getOpenSourceConfig().starMinDisplay,
): string | null {
  if (typeof stars !== 'number' || !Number.isFinite(stars) || stars < 0) {
    return null
  }
  if (stars < minDisplay) {
    return null
  }
  if (stars < 1000) {
    return String(Math.floor(stars))
  }
  if (stars < 10_000) {
    const k = Math.round((stars / 1000) * 10) / 10
    return `${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}k`
  }
  if (stars < 1_000_000) {
    const k = Math.round(stars / 100) / 10
    return `${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}k`
  }
  const m = Math.round((stars / 1_000_000) * 10) / 10
  return `${m % 1 === 0 ? m.toFixed(0) : m.toFixed(1)}M`
}

function normalizeDocSubpath(docPath?: string): string {
  if (!docPath) return ''
  const cleaned = docPath.trim().replace(/^\/+/, '').replace(/^docs\/?/i, '')
  return cleaned ? `/${cleaned}` : ''
}

function isLocalHostname(host: string): boolean {
  const bare = host.split(':')[0]?.toLowerCase() ?? ''
  return (
    !bare ||
    bare === 'localhost' ||
    bare === '127.0.0.1' ||
    bare === '10.0.2.2' ||
    bare.endsWith('.localhost')
  )
}

/**
 * Returns the canonical public Docs origin (defaults to https://docs.stuvin.com).
 * Used for <link rel="canonical">, OpenGraph metadata, and sitemap entries.
 */
export function getDocsCanonicalOrigin(
  env: Record<string, string | undefined> = process.env,
): string {
  const explicit = (env.NEXT_PUBLIC_DOCS_URL || '').trim().replace(/\/+$/, '')
  if (explicit) {
    return explicit
  }
  const appDomain = (env.NEXT_PUBLIC_APP_DOMAIN || env.APP_DOMAIN || DEFAULT_PUBLIC_APP_DOMAIN)
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
  if (!appDomain || isLocalHostname(appDomain)) {
    return `https://docs.${DEFAULT_PUBLIC_APP_DOMAIN}`
  }
  return `https://docs.${appDomain}`
}

export function getDocsCanonicalUrl(
  docPath?: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const origin = getDocsCanonicalOrigin(env)
  const suffix = normalizeDocSubpath(docPath)
  return suffix ? `${origin}${suffix}` : `${origin}/`
}

/**
 * Builds an href to a STUVIN Docs page for use across Marketing pages (Navbar, Footer, Pricing, Open Source).
 * - When NEXT_PUBLIC_DOCS_URL is explicitly configured or APP_DOMAIN is a non-local domain (e.g. stuvin.com)
 *   in Cloud mode, links go directly to https://docs.stuvin.com/<path>.
 * - On localhost or in self-hosted Community mode, links resolve to /docs/<path> so local navigation
 *   works seamlessly without requiring /etc/hosts entries.
 */
export function getDocsLink(
  docPath?: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const suffix = normalizeDocSubpath(docPath)
  const edition = (env.NEXT_PUBLIC_STUVIN_EDITION || env.STUVIN_EDITION || 'cloud')
    .trim()
    .toLowerCase()
  if (edition === 'community') {
    return suffix ? `/docs${suffix}` : '/docs'
  }

  const explicit = (env.NEXT_PUBLIC_DOCS_URL || '').trim().replace(/\/+$/, '')
  if (explicit) {
    return suffix ? `${explicit}${suffix}` : explicit
  }

  const appDomain = (env.NEXT_PUBLIC_APP_DOMAIN || env.APP_DOMAIN || '').trim().toLowerCase()
  if (appDomain && !isLocalHostname(appDomain)) {
    const cleanDomain = appDomain.replace(/^www\./, '')
    return suffix ? `https://docs.${cleanDomain}${suffix}` : `https://docs.${cleanDomain}`
  }

  return suffix ? `/docs${suffix}` : '/docs'
}

/**
 * Builds an internal navigation href inside the Docs shell itself:
 * - On the docs subdomain (docs.stuvin.com or docs.localhost:4000): "/" or "/self-hosting/docker"
 * - On the root host (/docs): "/docs" or "/docs/self-hosting/docker"
 */
export function getDocsInternalHref(docPath: string, isDocsHost: boolean): string {
  const suffix = normalizeDocSubpath(docPath)
  if (isDocsHost) {
    return suffix || '/'
  }
  return suffix ? `/docs${suffix}` : '/docs'
}

/**
 * Returns the root marketing site URL when linking out of the docs subdomain
 * (e.g. "STUVIN Cloud", "Pricing", "Get Started Free").
 */
export function getMainSiteHref(
  path: string,
  isDocsHost: boolean,
  env: Record<string, string | undefined> = process.env,
): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  if (!isDocsHost) {
    return normalizedPath
  }
  const explicit = (env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '')
  if (explicit) {
    return `${explicit}${normalizedPath}`
  }
  const appDomain = (env.NEXT_PUBLIC_APP_DOMAIN || env.APP_DOMAIN || DEFAULT_PUBLIC_APP_DOMAIN)
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
  if (isLocalHostname(appDomain)) {
    return `http://localhost:4000${normalizedPath}`
  }
  return `https://${appDomain}${normalizedPath}`
}
