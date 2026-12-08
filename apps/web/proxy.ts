/**
 * apps/web/proxy.ts — Subdomain → Tenant Context
 * (Next.js 16+ convention, formerly middleware.ts)
 *
 * QUAN TRỌNG: export runtime = 'nodejs' — bắt buộc để dùng ioredis (TCP client).
 * Edge runtime (V8 isolate) không hỗ trợ TCP. Khai báo tường minh để tránh
 * lỗi âm thầm chỉ xuất hiện ở production.
 *
 * Flow:
 *  request: studio1.stuvin.com/dashboard
 *    → extract slug: "studio1"
 *    → cache lookup: slug → { organizationId, name, timezone, planTier }
 *    → set headers: x-org-id, x-org-slug, x-org-name, x-org-timezone, x-org-plan
 *    → pass through
 *
 * Root domain (stuvin.com hoặc localhost): pass through (marketing page)
 * Unknown slug: return 404 response
 */

import { NextRequest, NextResponse } from 'next/server'
import { platformPrisma, type PrismaClient } from '@stuvin/db'
import {
  checkRateLimit,
  getTenantFromCache,
  setTenantInCache,
  getTenantCacheKey,
  invalidateTenantCache,
  type OrgCacheEntry,
} from '@stuvin/redis'
import { validateImpersonationSession, isCommunityEdition } from '@stuvin/auth'
import {
  detectLocaleFromHeaders,
  appendOrUpdateCookie,
  type Locale,
} from './lib/locale-detect'

// ----------------------------------------------------------------
// Distributed Cache Wrappers: slug/domain → org info
// ----------------------------------------------------------------
async function getFromCache(cacheKey: string): Promise<OrgCacheEntry | null> {
  return getTenantFromCache(cacheKey)
}

async function setCache(cacheKey: string, entry: OrgCacheEntry): Promise<void> {
  await setTenantInCache(cacheKey, entry, 120) // 120s TTL; mutations call invalidateTenantCache
}

export function invalidateSlugCache(slug: string): void {
  void invalidateTenantCache({ slug })
}

// ----------------------------------------------------------------
// Slug extraction
// ----------------------------------------------------------------
function extractSlug(host: string, appDomain: string): string | null {
  // Bỏ port nếu có: "studio1.localhost:4000" → "studio1.localhost"
  const hostWithoutPort = host.split(':')[0]
  if (!hostWithoutPort) return null

  // localhost / loopback: không phải subdomain → root
  if (hostWithoutPort === 'localhost') return null
  if (hostWithoutPort === '127.0.0.1') return null
  if (hostWithoutPort === '10.0.2.2') return null
  if (hostWithoutPort === appDomain) return null
  if (hostWithoutPort === `www.${appDomain}`) return null

  // *.localhost pattern: "studio1.localhost" → "studio1"
  if (hostWithoutPort.endsWith('.localhost')) {
    const parts = hostWithoutPort.split('.')
    if (parts.length === 2) return parts[0] ?? null
  }

  // *.stuvin.com pattern: "studio1.stuvin.com" → "studio1"
  if (hostWithoutPort.endsWith(`.${appDomain}`)) {
    const subdomain = hostWithoutPort.slice(0, -(appDomain.length + 1))
    // Chỉ một level subdomain (không hỗ trợ "a.b.stuvin.com")
    if (!subdomain.includes('.')) return subdomain
  }

  // Fallback for stuvin.com domain if appDomain is localhost
  if (appDomain !== 'stuvin.com' && hostWithoutPort.endsWith('.stuvin.com') && hostWithoutPort !== 'stuvin.com' && hostWithoutPort !== 'www.stuvin.com') {
    const subdomain = hostWithoutPort.slice(0, -('.stuvin.com'.length))
    if (!subdomain.includes('.')) return subdomain
  }

  return null
}

// ----------------------------------------------------------------
// Proxy (Next.js 16+)
// ----------------------------------------------------------------
const APP_DOMAIN = process.env.APP_DOMAIN ?? 'localhost'

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname

  // Fast-path for container health probes and internal On-Demand TLS verification:
  // strip client-supplied tenant headers and bypass Redis/DB middleware overhead.
  if (pathname === '/api/health' || pathname === '/api/internal/tls-check') {
    const cleanHeaders = new Headers(request.headers)
    cleanHeaders.delete('x-org-id')
    cleanHeaders.delete('x-org-slug')
    cleanHeaders.delete('x-org-name')
    cleanHeaders.delete('x-org-timezone')
    cleanHeaders.delete('x-org-currency')
    cleanHeaders.delete('x-org-plan')
    cleanHeaders.delete('x-org-sub-status')
    return NextResponse.next({ request: { headers: cleanHeaders } })
  }

  // 0. Rate Limiting cho các endpoint nhạy cảm (Auth, POS Checkout, Trial Booking)
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || '127.0.0.1'

  const isSensitiveAuthRoute =
    pathname.startsWith('/api/auth') &&
    pathname !== '/api/auth/get-session' &&
    pathname !== '/api/auth/workspaces'

  if (
    isSensitiveAuthRoute ||
    pathname.startsWith('/api/pos/checkout') ||
    pathname.startsWith('/api/trial/book')
  ) {
    const isAllowed = await checkRateLimit({ ip, endpoint: pathname, limit: 20, windowMs: 60_000 })
    if (!isAllowed) {
      return new NextResponse(
        JSON.stringify({
          error: 'too_many_requests',
          message: 'Quá nhiều yêu cầu từ địa chỉ IP này. Vui lòng thử lại sau 1 phút.',
        }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': '60',
          },
        },
      )
    }
  }

  // 0.5. Impersonation Session Integrity & Guardrails Server Enforcement (P0-1 & P0-2 Closure)
  const impersonateToken = request.cookies.get('x-impersonate-token')?.value
  const impersonateModeCookie = request.cookies.get('x-impersonate-mode')?.value
  const impersonateActive = request.cookies.get('x-impersonate-active')?.value

  if (impersonateToken || impersonateModeCookie || impersonateActive) {
    const isMutationMethod = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method.toUpperCase())
    const isImpersonateEnd = pathname === '/api/impersonate/end'
    const isAuthLogout = pathname.startsWith('/api/auth/sign-out') || pathname.startsWith('/api/auth/logout')

    // Always validate session token cryptographically (FAIL CLOSED if unsigned, missing, or tampered)
    const validation = validateImpersonationSession({
      token: impersonateToken,
      modeCookie: impersonateModeCookie,
    })

    if (!validation.isValid) {
      return new NextResponse(
        JSON.stringify({
          error: validation.errorCode ?? 'IMPERSONATION_SECURITY_FAILED',
          message: validation.errorMessage ?? 'Xác thực phiên Impersonate thất bại.',
        }),
        {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    const effectiveMode = validation.mode ?? 'OBSERVE'

    if (isMutationMethod && !isImpersonateEnd && !isAuthLogout) {
      if (effectiveMode === 'OBSERVE') {
        return new NextResponse(
          JSON.stringify({
            error: 'OBSERVE_MODE_MUTATION_BLOCKED',
            message:
              'Hành động bị từ chối: Phiên Impersonate đang ở chế độ CHỈ ĐỌC (OBSERVE). Không được phép thay đổi dữ liệu hoặc trạng thái nghiệp vụ của Studio.',
          }),
          {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          },
        )
      }

      if (effectiveMode === 'ACT') {
        // High-risk mutations prohibited under ACT mode via action-level / path guard
        const PROHIBITED_ACT_PATHS = [
          '/api/organization/delete',
          '/api/billing/refund',
          '/api/billing/payment-accounts',
          '/api/billing/mark-paid',
          '/api/billing/adjust',
          '/api/team/role-assign',
          '/api/security/role-assign',
          '/api/privacy/delete',
        ]
        if (PROHIBITED_ACT_PATHS.some((p) => pathname.startsWith(p))) {
          return new NextResponse(
            JSON.stringify({
              error: 'ACT_MODE_PROHIBITED_MUTATION',
              message:
                'Hành động bị từ chối: Thao tác đặc quyền cao này bị nghiêm cấm thực hiện khi đang trong phiên Impersonate.',
            }),
            {
              status: 403,
              headers: { 'Content-Type': 'application/json' },
            },
          )
        }
      }
    }
  }

  // 1. QUAN TRỌNG: Clear toàn bộ client-supplied x-org-* headers để chống Header Injection/Spoofing
  // Kẻ tấn công gửi `x-org-id: fake` từ client sẽ bị xóa sạch tại đây trước khi xuống downstream code
  const requestHeaders = new Headers(request.headers)
  requestHeaders.delete('x-org-id')
  requestHeaders.delete('x-org-slug')
  requestHeaders.delete('x-org-name')
  requestHeaders.delete('x-org-timezone')
  requestHeaders.delete('x-org-currency')
  requestHeaders.delete('x-org-sub-status')
  requestHeaders.delete('x-stuvin-docs-host')
  // 1.5. Automatic Visitor Locale Detection & Cookie Management
  // Priority 0: Explicit ?lang=vi|en query parameter (e.g. cross-subdomain login redirect or language deep-link).
  // Priority 1: User's manual selection via cookie 'stuvin_locale' ('vi' | 'en') is strictly preserved.
  // Priority 2: Auto-detect from Edge Geolocation / Accept-Language (VN -> 'vi', International -> 'en').
  const queryLang = request.nextUrl.searchParams.get('lang')
  const hasQueryLang = queryLang === 'vi' || queryLang === 'en'
  const existingCookieLocale = request.cookies.get('stuvin_locale')?.value
  const hasManualLocale = existingCookieLocale === 'vi' || existingCookieLocale === 'en'

  let activeLocale: Locale
  let shouldPersistLocaleCookie = false

  if (hasQueryLang) {
    activeLocale = queryLang
    shouldPersistLocaleCookie = existingCookieLocale !== queryLang
    const existingCookies = requestHeaders.get('cookie')
    requestHeaders.set('cookie', appendOrUpdateCookie(existingCookies, 'stuvin_locale', activeLocale))
  } else if (hasManualLocale) {
    activeLocale = existingCookieLocale
  } else {
    activeLocale = detectLocaleFromHeaders(request.headers)
    shouldPersistLocaleCookie = true

    // Inject into downstream request cookie header so Server Components reading cookies() see the detected locale immediately
    const existingCookies = requestHeaders.get('cookie')
    requestHeaders.set('cookie', appendOrUpdateCookie(existingCookies, 'stuvin_locale', activeLocale))
  }

  requestHeaders.set('x-stuvin-locale', activeLocale)

  function applyLocaleResponseHeaders(res: NextResponse, cookieDomain?: string): NextResponse {
    if (shouldPersistLocaleCookie) {
      res.cookies.set('stuvin_locale', activeLocale, {
        path: '/',
        maxAge: 31536000,
        sameSite: 'lax',
        ...(cookieDomain ? { domain: cookieDomain } : {}),
      })
    }
    res.headers.set('x-stuvin-locale', activeLocale)
    return res
  }

  function finalizePassThrough(reqHeaders: Headers, cookieDomain?: string): NextResponse {
    const res = NextResponse.next({ request: { headers: reqHeaders } })
    return applyLocaleResponseHeaders(res, cookieDomain)
  }

  const host = request.headers.get('host') ?? ''
  const hostWithoutPort = host.split(':')[0] ?? ''
  const clientTenantSlug = request.headers.get('x-tenant-slug')
  const isLocalHost = hostWithoutPort === 'localhost' || hostWithoutPort === '127.0.0.1' || hostWithoutPort === '10.0.2.2'
  const slug = extractSlug(host, APP_DOMAIN) || (clientTenantSlug && isLocalHost ? clientTenantSlug : null)
  const communityMode = isCommunityEdition()
  const normalizedAppDomain = APP_DOMAIN.trim().toLowerCase().replace(/^www\./, '')
  const sharedCookieDomain =
    normalizedAppDomain &&
    normalizedAppDomain !== 'localhost' &&
    (hostWithoutPort === normalizedAppDomain || hostWithoutPort.endsWith(`.${normalizedAppDomain}`))
      ? `.${normalizedAppDomain}`
      : undefined

  // ----------------------------------------------------------------
  // STUVIN Documentation Portal Subdomain (docs.stuvin.com / docs.localhost)
  // Serves apps/web/app/docs/** as the canonical developer & self-hosting docs host
  // without treating "docs" as a Studio tenant slug.
  // ----------------------------------------------------------------
  if (slug === 'docs') {
    requestHeaders.set('x-stuvin-docs-host', '1')

    // Allow API, static assets, and Next.js internals directly without path prefixing
    if (
      pathname.startsWith('/api/') ||
      pathname.startsWith('/_next/') ||
      pathname === '/manifest.webmanifest' ||
      pathname === '/sw.js' ||
      /\.(?:png|jpg|jpeg|webp|svg|ico|woff2?|ttf|css|js|txt|xml|json)$/i.test(pathname)
    ) {
      return finalizePassThrough(requestHeaders, sharedCookieDomain)
    }

    // Avoid redundant /docs prefix on docs.stuvin.com (e.g. docs.stuvin.com/docs/x -> docs.stuvin.com/x)
    if (pathname === '/docs' || pathname.startsWith('/docs/')) {
      const strippedPath = pathname.slice('/docs'.length) || '/'
      const canonicalUrl = new URL(strippedPath, request.url)
      canonicalUrl.search = request.nextUrl.search
      return NextResponse.redirect(canonicalUrl, 301)
    }

    const rewriteUrl = request.nextUrl.clone()
    rewriteUrl.pathname = pathname === '/' ? '/docs' : `/docs${pathname}`
    const rewriteRes = NextResponse.rewrite(rewriteUrl, { request: { headers: requestHeaders } })
    return applyLocaleResponseHeaders(rewriteRes, sharedCookieDomain)
  }

  // On production root Cloud host (stuvin.com/docs/*), 301-redirect to canonical docs.stuvin.com/*
  // Local dev (localhost:4000/docs/*) and self-hosted Community Edition keep /docs/* directly accessible.
  const isProductionCloudRoot =
    !communityMode &&
    slug === null &&
    !isLocalHost &&
    normalizedAppDomain !== '' &&
    normalizedAppDomain !== 'localhost' &&
    (hostWithoutPort === normalizedAppDomain || hostWithoutPort === `www.${normalizedAppDomain}`)

  if (isProductionCloudRoot && (pathname === '/docs' || pathname.startsWith('/docs/'))) {
    const proto =
      request.headers.get('x-forwarded-proto') ||
      (request.nextUrl.protocol ? request.nextUrl.protocol.replace(':', '') : 'https')
    const strippedPath = pathname.slice('/docs'.length) || '/'
    const targetUrl = new URL(strippedPath, `${proto}://docs.${normalizedAppDomain}`)
    targetUrl.search = request.nextUrl.search
    return NextResponse.redirect(targetUrl, 301)
  }

  // ----------------------------------------------------------------
  // Centralized Universal Login (Phương án B):
  // Any attempt to access /login or /sign-in on a subdomain or custom domain
  // is redirected (302) to the single centralized login at Root Domain.
  // ----------------------------------------------------------------
  const isTenantDomain = slug !== null || (
    Boolean(hostWithoutPort) &&
    hostWithoutPort !== 'localhost' &&
    hostWithoutPort !== APP_DOMAIN &&
    hostWithoutPort !== `www.${APP_DOMAIN}`
  )

  if (!communityMode && isTenantDomain && (pathname === '/login' || pathname === '/sign-in')) {
    const portMatch = host.match(/:(\d+)$/)
    const port = portMatch ? `:${portMatch[1]}` : ''
    const proto = request.headers.get('x-forwarded-proto') || (request.nextUrl.protocol ? request.nextUrl.protocol.replace(':', '') : 'http')

    const isLocalEnv = isLocalHost || hostWithoutPort.endsWith('.localhost')
    const rootOrigin = isLocalEnv
      ? `http://localhost${port}`
      : (process.env.NEXT_PUBLIC_APP_URL || `${proto}://${APP_DOMAIN}`)

    const redirectUrl = new URL('/login', rootOrigin)

    // Preserve existing search params
    request.nextUrl.searchParams.forEach((val, key) => {
      redirectUrl.searchParams.set(key, val)
    })

    // Set studio context
    if (slug && !redirectUrl.searchParams.has('studio')) {
      redirectUrl.searchParams.set('studio', slug)
    }

    // Preserve active locale across subdomain → root login redirect
    if (!redirectUrl.searchParams.has('lang') && (activeLocale === 'vi' || activeLocale === 'en')) {
      redirectUrl.searchParams.set('lang', activeLocale)
    }

    // Resolve returnUrl
    const incomingReturnUrl = redirectUrl.searchParams.get('returnUrl') || redirectUrl.searchParams.get('redirect')
    if (!incomingReturnUrl) {
      redirectUrl.searchParams.set('returnUrl', `${proto}://${host}/dashboard`)
    } else if (incomingReturnUrl.startsWith('/') && !incomingReturnUrl.startsWith('//')) {
      redirectUrl.searchParams.set('returnUrl', `${proto}://${host}${incomingReturnUrl}`)
    }

    const redirectUrlStr = redirectUrl.toString()

    if (isLocalEnv) {
      // On localhost dev server, Next.js Turbopack internal adapter normalizes 302
      // cross-subdomain Location headers (pilot-studio.localhost → localhost) into relative paths (/login),
      // which triggers net::ERR_TOO_MANY_REDIRECTS in browsers.
      // We return an instant HTML meta-refresh + JS replace to ensure seamless browser redirection.
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Redirecting to STUVIN Login...</title><meta http-equiv="refresh" content="0;url=${redirectUrlStr}"><script>window.location.replace(${JSON.stringify(redirectUrlStr)});</script></head><body style="background:#0F172A;color:#94A3B8;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;"><p>Redirecting to STUVIN Central Login...</p></body></html>`

      return new NextResponse(html, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'x-stuvin-redirect': redirectUrlStr,
        },
      })
    }

    const redirectRes = NextResponse.redirect(redirectUrl, 302)
    redirectRes.headers.set('x-stuvin-redirect', redirectUrlStr)
    return redirectRes
  }

  let orgEntry: OrgCacheEntry | null = null

  // 1. If it has a subdomain slug (e.g. studio1.localhost or studio1.stuvin.com)
  if (slug !== null) {
    const cacheKey = getTenantCacheKey('subdomain', slug)
    orgEntry = await getFromCache(cacheKey)

    if (!orgEntry) {
      try {
        const db: PrismaClient = platformPrisma
        const org = await db.organization.findUnique({
          where: { slug, deletedAt: null },
          select: {
            id: true,
            slug: true,
            name: true,
            timezone: true,
            currency: true,
            planTier: true,
            platformSubscription: {
              select: { status: true },
            },
          },
        })

        if (!org) {
          return new NextResponse(
            JSON.stringify({
              error: 'not_found',
              message: `Studio "${slug}" không tồn tại hoặc đã bị xóa`,
            }),
            {
              status: 404,
              headers: { 'Content-Type': 'application/json' },
            },
          )
        }

        orgEntry = {
          organizationId: org.id,
          slug: org.slug,
          name: org.name,
          timezone: org.timezone,
          currency: org.currency ?? 'VND',
          planTier: org.planTier,
          subscriptionStatus: org.platformSubscription?.status ?? 'ACTIVE',
          cachedAt: Date.now(),
        }

        await setCache(cacheKey, orgEntry)
      } catch (err) {
        console.error('[Middleware] DB error while resolving tenant slug:', err)
        return new NextResponse('Service temporarily unavailable', { status: 503 })
      }
    }
  } else if (
    hostWithoutPort &&
    hostWithoutPort !== 'localhost' &&
    hostWithoutPort !== '127.0.0.1' &&
    hostWithoutPort !== '10.0.2.2' &&
    hostWithoutPort !== APP_DOMAIN &&
    hostWithoutPort !== `www.${APP_DOMAIN}`
  ) {
    // 2. Custom Domain lookup (e.g. portal.yogalife.vn)
    const customDomainKey = getTenantCacheKey('custom', hostWithoutPort)
    orgEntry = await getFromCache(customDomainKey)

    if (!orgEntry) {
      try {
        const db: PrismaClient = platformPrisma
        const domainRecord = await db.customDomain.findFirst({
          where: {
            domain: hostWithoutPort.toLowerCase(),
            status: 'ACTIVE',
            deletedAt: null,
          },
          include: {
            organization: {
              select: {
                id: true,
                slug: true,
                name: true,
                timezone: true,
                currency: true,
                planTier: true,
                platformSubscription: {
                  select: { status: true },
                },
              },
            },
          },
        })

        if (domainRecord && domainRecord.organization) {
          const org = domainRecord.organization
          orgEntry = {
            organizationId: org.id,
            slug: org.slug,
            name: org.name,
            timezone: org.timezone,
            currency: org.currency ?? 'VND',
            planTier: org.planTier,
            subscriptionStatus: org.platformSubscription?.status ?? 'ACTIVE',
            cachedAt: Date.now(),
          }
          await setCache(customDomainKey, orgEntry)
        } else {
          return new NextResponse(
            JSON.stringify({
              error: 'domain_not_configured',
              message: `Tên miền "${hostWithoutPort}" chưa được cấu hình hoặc chưa được kích hoạt trên STUVIN.`,
            }),
            {
              status: 404,
              headers: { 'Content-Type': 'application/json' },
            },
          )
        }
      } catch (err) {
        console.error('[Middleware] DB error while resolving custom domain:', err)
        return new NextResponse('Service temporarily unavailable', { status: 503 })
      }
    }
  } else if (communityMode) {
    // STUVIN Community (Open Source Single-Studio Mode):
    // Serve the single studio directly on the root domain without wildcard DNS.
    const singleSlug = process.env.SINGLE_STUDIO_SLUG?.trim().toLowerCase()
    const communityCacheKey = getTenantCacheKey('community', singleSlug || 'default')
    orgEntry = await getFromCache(communityCacheKey)

    if (!orgEntry) {
      try {
        const db: PrismaClient = platformPrisma
        const org = await db.organization.findFirst({
          where: {
            ...(singleSlug ? { slug: singleSlug } : {}),
            deletedAt: null,
          },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            slug: true,
            name: true,
            timezone: true,
            currency: true,
            planTier: true,
            platformSubscription: {
              select: { status: true },
            },
          },
        })

        if (!org) {
          if (pathname === '/' || pathname.startsWith('/dashboard')) {
            return NextResponse.redirect(new URL('/register', request.url), 302)
          }
          return finalizePassThrough(requestHeaders)
        }

        orgEntry = {
          organizationId: org.id,
          slug: org.slug,
          name: org.name,
          timezone: org.timezone,
          currency: org.currency ?? 'VND',
          planTier: 'SCALE',
          subscriptionStatus: org.platformSubscription?.status ?? 'ACTIVE',
          cachedAt: Date.now(),
        }
        await setCache(communityCacheKey, orgEntry)
      } catch (err) {
        console.error('[Middleware] DB error while resolving community single-studio:', err)
        return new NextResponse('Service temporarily unavailable', { status: 503 })
      }
    }
  } else {
    // Root domain (Cloud SaaS) → marketing page, pass through
    return finalizePassThrough(requestHeaders)
  }

  if (!orgEntry) {
    return new NextResponse('Service temporarily unavailable', { status: 503 })
  }

  // Inject tenant context vào headers
  requestHeaders.set('x-org-id', orgEntry.organizationId)
  requestHeaders.set('x-org-slug', orgEntry.slug)
  requestHeaders.set('x-org-name', encodeURIComponent(orgEntry.name))
  requestHeaders.set('x-org-timezone', orgEntry.timezone)
  requestHeaders.set('x-org-currency', orgEntry.currency ?? 'VND')
  requestHeaders.set('x-org-plan', orgEntry.planTier)
  requestHeaders.set('x-org-sub-status', orgEntry.subscriptionStatus ?? 'ACTIVE')

  requestHeaders.set('x-invoke-path', request.nextUrl.pathname)

  return finalizePassThrough(requestHeaders)
}

// Backward compatibility alias for tests & legacy imports
export const middleware = proxy

export const config = {
  matcher: [
    // Chạy proxy cho tất cả paths, trừ static assets và API internals
    '/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)',
  ],
}
