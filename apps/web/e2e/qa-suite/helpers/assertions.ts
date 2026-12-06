import { expect, type BrowserContext, type ConsoleMessage, type Page, type Request, type Response } from '@playwright/test'
import { ADMIN_BASE_URL, WEB_BASE_URL, studioUrl } from './env'

export interface AllowedApiErrorRule {
  readonly urlPattern: string | RegExp
  readonly statuses: readonly number[]
}

export interface RuntimeGuardOptions {
  readonly allowedApiErrorStatuses?: readonly AllowedApiErrorRule[] | undefined
  readonly ignoreConsolePatterns?: readonly RegExp[] | undefined
  readonly allow4xxOnNonApi?: boolean | undefined
}

export interface RuntimeErrorRecord {
  readonly kind: 'pageerror' | 'console.error' | 'requestfailed' | 'api-error' | 'page-5xx'
  readonly message: string
  readonly url?: string | undefined
  readonly status?: number | undefined
}

export interface RuntimeGuardHandle {
  readonly errors: RuntimeErrorRecord[]
  assertClean: (label?: string) => void
  clear: () => void
}

function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.toLowerCase()
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.localhost')
    )
  } catch {
    return false
  }
}

function isAllowedApiStatus(
  url: string,
  status: number,
  rules: readonly AllowedApiErrorRule[] = []
): boolean {
  for (const rule of rules) {
    const matches =
      typeof rule.urlPattern === 'string'
        ? url.includes(rule.urlPattern)
        : rule.urlPattern.test(url)
    if (matches && rule.statuses.includes(status)) {
      return true
    }
  }
  return false
}

/**
 * Attaches strict zero-tolerance runtime listeners to a Page BEFORE navigation.
 * Captures:
 * - Uncaught `pageerror`
 * - `console.error`
 * - `requestfailed` on localhost / *.localhost
 * - Any `/api/*` response with status >= 400 (outside explicit allowlist)
 */
export function attachRuntimeGuards(
  page: Page,
  options: RuntimeGuardOptions = {}
): RuntimeGuardHandle {
  const errors: RuntimeErrorRecord[] = []
  const allowedRules = options.allowedApiErrorStatuses ?? []
  const ignoreConsole = options.ignoreConsolePatterns ?? []

  const onPageError = (err: Error) => {
    const msg = `${err.name}: ${err.message}`
    // React 19 / Next.js 16 dev server component profiler occasionally emits a negative timestamp performance.measure error during hydration
    if (
      msg.includes("Failed to execute 'measure' on 'Performance'") &&
      msg.includes('cannot have a negative time stamp')
    ) {
      return
    }
    errors.push({
      kind: 'pageerror',
      message: msg,
      url: page.url(),
    })
  }

  const onConsole = (msg: ConsoleMessage) => {
    if (msg.type() !== 'error') return
    const text = msg.text()
    if (text.includes('ERR_BLOCKED_BY_CLIENT')) return
    // HTTP status errors are tracked with full URL & allowlist context in onResponse / assertPageHealthy
    if (text.startsWith('Failed to load resource: the server responded with a status of 4')) return
    if (ignoreConsole.some((re) => re.test(text))) return
    errors.push({
      kind: 'console.error',
      message: text,
      url: page.url(),
    })
  }

  const onRequestFailed = (req: Request) => {
    const reqUrl = req.url()
    if (!isLocalhostUrl(reqUrl)) return
    const failureText = req.failure()?.errorText || 'unknown'
    // Ignore intentional navigation cancellations (e.g. client router.replace/redirect)
    if (failureText.includes('ERR_ABORTED')) return
    errors.push({
      kind: 'requestfailed',
      message: `${req.method()} ${reqUrl} failed (${failureText})`,
      url: reqUrl,
    })
  }

  const onResponse = (res: Response) => {
    const resUrl = res.url()
    if (!isLocalhostUrl(resUrl)) return
    const status = res.status()
    let pathname = ''
    try {
      pathname = new URL(resUrl).pathname
    } catch {
      return
    }

    if (pathname.startsWith('/api/')) {
      if (isAllowedApiStatus(resUrl, status, allowedRules)) return
      if (status >= 400) {
        errors.push({
          kind: 'api-error',
          message: `API ${res.request().method()} ${pathname} returned HTTP ${status}`,
          url: resUrl,
          status,
        })
      }
      return
    }

    if (status >= 500) {
      errors.push({
        kind: 'page-5xx',
        message: `Document/asset ${pathname} returned HTTP ${status}`,
        url: resUrl,
        status,
      })
    }
  }

  page.on('pageerror', onPageError)
  page.on('console', onConsole)
  page.on('requestfailed', onRequestFailed)
  page.on('response', onResponse)

  return {
    errors,
    assertClean(label = page.url()) {
      expect(
        errors,
        `Runtime errors detected on ${label}:\n${errors
          .map((e) => `  [${e.kind}] ${e.message} (${e.url || ''})`)
          .join('\n')}`
      ).toEqual([])
    },
    clear() {
      errors.length = 0
    },
  }
}

/**
 * Strips permitted technical STUVIN identifiers (per AGENTS.md / GEMINI.md)
 * before enforcing strict uppercase "STUVIN" in all user-facing UI text and titles.
 */
function stripTechnicalStuvinExemptions(raw: string): string {
  return raw
    .replace(/https?:\/\/[^\s"'<>)]*stuvin[^\s"'<>)]*/gi, ' ')
    .replace(/\/[a-z0-9/_-]*stuvin[a-z0-9/_-]*/g, ' ')
    .replace(/\b[a-z0-9]+(?:-[a-z0-9]+)*-stuvin(?:-[a-z0-9]+)*\b/g, ' ')
    .replace(/\bstuvin(?:-[a-z0-9]+)+\b/g, ' ')
    .replace(/[a-zA-Z0-9._%+-]+@stuvin\.[a-zA-Z0-9.-]+/gi, ' ')
    .replace(/@stuvin\/[a-z0-9-]+/gi, ' ')
    .replace(/\b[a-z0-9.-]*stuvin\.(com|vn|local|internal|test)\b/gi, ' ')
    .replace(
      /\b(stuvin_locale|stuvin_theme|stuvin_dev|stuvin_app|stuvin_platform_admin|refer-stuvin|stuvin-api|stuvin-logo-[a-z0-9-]+|x-stuvin-[a-z0-9-]+|stuvin:[a-z0-9:-]+|scase_stuvin_[0-9]+|bpost_stuvin_[0-9]+)\b/g,
      ' '
    )
    .replace(/\bsendStuvin[A-Za-z0-9]*\b/g, ' ')
    .replace(/\bStuvinQueryProvider\b/g, ' ')
}

async function evaluateWithNavRetry<T>(page: Page, fn: () => T): Promise<T> {
  let lastError: unknown
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await page.evaluate(fn)
    } catch (err) {
      lastError = err
      const msg = err instanceof Error ? err.message : String(err)
      if (!/Execution context was destroyed|Cannot find context with specified id/i.test(msg) || attempt === 3) {
        throw err
      }
      await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {})
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {})
    }
  }
  throw lastError
}

export async function assertStuvinBrandCompliance(page: Page, label?: string): Promise<void> {
  const { title, bodyText, placeholders } = await evaluateWithNavRetry(page, () => {
    const phs: string[] = []
    for (const el of document.querySelectorAll('input[placeholder], textarea[placeholder]')) {
      const style = window.getComputedStyle(el)
      if (style.display !== 'none' && style.visibility !== 'hidden') {
        const val = el.getAttribute('placeholder')?.trim()
        if (val) phs.push(val)
      }
    }
    return {
      title: document.title || '',
      bodyText: document.body?.innerText || '',
      placeholders: phs.join('\n'),
    }
  })

  const combined = stripTechnicalStuvinExemptions(`${title}\n${bodyText}\n${placeholders}`)
  const brandViolationRegex = /(?!STUVIN)[Ss][Tt][Uu][Vv][Ii][Nn]/g
  const matches = combined.match(brandViolationRegex) || []
  if (matches.length > 0) {
    const snippets: string[] = []
    const lines = combined.split('\n')
    for (const line of lines) {
      if (/(?!STUVIN)[Ss][Tt][Uu][Vv][Ii][Nn]/.test(line)) {
        snippets.push(line.trim().slice(0, 140))
      }
    }
    expect(
      matches,
      `STUVIN brand capitalization violation on ${label || page.url()}:\n${snippets.slice(0, 5).join('\n')}`
    ).toEqual([])
  }
}

export async function assertNoHorizontalOverflow(page: Page, label?: string): Promise<void> {
  const metrics = await evaluateWithNavRetry(page, () => {
    const docEl = document.documentElement
    const body = document.body
    const scrollWidth = Math.max(docEl?.scrollWidth ?? 0, body?.scrollWidth ?? 0)
    const clientWidth = docEl?.clientWidth ?? 0
    return {
      scrollWidth,
      clientWidth,
      overflow: scrollWidth - clientWidth,
    }
  })
  expect(
    metrics.overflow,
    `Horizontal overflow (${metrics.overflow}px: scrollWidth=${metrics.scrollWidth}, clientWidth=${metrics.clientWidth}) on ${label || page.url()}`
  ).toBeLessThanOrEqual(1)
}

export interface PageHealthOptions {
  readonly label?: string | undefined
  readonly allow404?: boolean | undefined
  readonly skipOverflowCheck?: boolean | undefined
  readonly skipBrandCheck?: boolean | undefined
}

const ERROR_BOUNDARY_PATTERNS = [
  /Application error:\s*a client-side exception has occurred/i,
  /Internal Server Error/i,
  /Unhandled Runtime Error/i,
]

export async function assertPageHealthy(
  page: Page,
  options: PageHealthOptions = {}
): Promise<void> {
  const label = options.label || page.url()
  await page.waitForLoadState('domcontentloaded')
  await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {
    // Pages with SSE/polling streams may remain active; DOM readiness suffices
  })

  // Wait up to 15s for Next.js 16 dev server streaming SSR / on-demand compilation to finish painting body text
  await expect
    .poll(
      async () =>
        page
          .evaluate(() => document.body?.innerText?.trim().length ?? 0)
          .catch(() => 0),
      { timeout: 15000, message: `Blank rendered page body on ${label}` }
    )
    .toBeGreaterThan(0)

  const { text, hasNextError } = await evaluateWithNavRetry(page, () => {
    const inner = document.body?.innerText?.trim() || ''
    const nextErr = Boolean(document.querySelector('#__next_error__'))
    return { text: inner, hasNextError: nextErr }
  })

  expect(text.length, `Blank rendered page body on ${label}`).toBeGreaterThan(0)
  expect(hasNextError, `Next.js #__next_error__ boundary rendered on ${label}`).toBe(false)

  for (const pattern of ERROR_BOUNDARY_PATTERNS) {
    expect(
      pattern.test(text),
      `Error boundary text matching ${pattern} found on ${label}`
    ).toBe(false)
  }

  if (!options.allow404) {
    const isEnglish404 = /404\s*[:\-–]?\s*This page could not be found/i.test(text)
    const isVietnamese404 = /Trang Không Tồn Tại/i.test(text) && /\b404\b/.test(text)
    expect(
      isEnglish404 || isVietnamese404,
      `Unexpected 404 page rendered on ${label}`
    ).toBe(false)
  }

  if (!options.skipBrandCheck) {
    await assertStuvinBrandCompliance(page, label)
  }
  if (!options.skipOverflowCheck) {
    await assertNoHorizontalOverflow(page, label)
  }
}

/**
 * Pre-seeds `stuvin_locale` across target origins so LocaleAutoDetector
 * does not trigger an unexpected reload during crawls.
 */
export async function preseedLocale(
  context: BrowserContext,
  locale: 'vi' | 'en',
  origins: readonly string[] = [WEB_BASE_URL, ADMIN_BASE_URL, studioUrl('yoga-flow')]
): Promise<void> {
  const cookies = origins.map((origin) => {
    const parsed = new URL(origin)
    return {
      name: 'stuvin_locale',
      value: locale,
      domain: parsed.hostname,
      path: '/',
      sameSite: 'Lax' as const,
    }
  })
  await context.addCookies(cookies)
}

export async function preseedTheme(
  context: BrowserContext,
  theme: 'light' | 'dark'
): Promise<void> {
  await context.addInitScript((targetTheme: string) => {
    try {
      window.localStorage.setItem('stuvin_theme', targetTheme)
    } catch {
      // ignore
    }
  }, theme)
}

/**
 * Cycles theme toggle button (light -> dark -> system) until <html> has/lacks `dark`.
 */
export async function toggleThemeViaUi(
  page: Page,
  targetTheme: 'light' | 'dark'
): Promise<void> {
  const toggleBtn = page
    .locator(
      'button[aria-label="Toggle theme"]:visible, button[aria-label="Toggle Theme"]:visible, button[aria-label="Đổi giao diện"]:visible'
    )
    .first()
  await expect(toggleBtn, 'Theme toggle button must be visible').toBeVisible({ timeout: 10000 })

  const wantDark = targetTheme === 'dark'
  for (let attempt = 0; attempt < 4; attempt++) {
    const isDark = await page.evaluate(() =>
      document.documentElement.classList.contains('dark')
    )
    if (isDark === wantDark) return
    await toggleBtn.click()
    await page.waitForTimeout(200)
  }

  const finalDark = await page.evaluate(() =>
    document.documentElement.classList.contains('dark')
  )
  expect(finalDark, `Expected <html> dark class=${wantDark}`).toBe(wantDark)
}

export type LocalePortalType =
  | 'public-navbar'
  | 'login'
  | 'studio-desktop'
  | 'studio-mobile'
  | 'customer'
  | 'admin'

export async function toggleLocaleViaUi(
  page: Page,
  portal: LocalePortalType,
  targetLocale: 'vi' | 'en'
): Promise<void> {
  const targetLabel = targetLocale === 'en' ? /English/i : /Tiếng Việt/i

  if (portal === 'public-navbar') {
    await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {})
    const btn = page.locator('button[title="Switch Language"]:visible').first()
    await expect(btn).toBeVisible({ timeout: 10000 })
    const current = (await btn.innerText()).trim().toUpperCase()
    if (current !== targetLocale.toUpperCase()) {
      await expect(async () => {
        const nowText = (await btn.innerText()).trim().toUpperCase()
        if (nowText !== targetLocale.toUpperCase()) {
          await btn.click()
        }
        await expect(btn).toHaveText(new RegExp(`^${targetLocale}$`, 'i'), { timeout: 3000 })
      }).toPass({ timeout: 15000 })
      await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {})
    }
    return
  }

  if (portal === 'login') {
    const btn = page
      .locator('button[title="Switch to English"], button[title="Chuyển sang Tiếng Việt"]')
      .first()
    await expect(btn).toBeVisible()
    const txt = (await btn.innerText()).toUpperCase()
    if (!txt.includes(targetLocale.toUpperCase())) {
      await Promise.all([
        page.waitForEvent('load', { timeout: 15000 }).catch(() => {}),
        btn.click(),
      ])
    }
    return
  }

  if (portal === 'studio-mobile') {
    const btn = page
      .locator('button[aria-label="Language Switcher"], button[aria-label="Đổi ngôn ngữ"]')
      .first()
    await expect(btn).toBeVisible()
    const txt = (await btn.innerText()).trim().toUpperCase()
    if (!txt.includes(targetLocale.toUpperCase())) {
      await Promise.all([
        page.waitForEvent('load', { timeout: 15000 }).catch(() => {}),
        btn.click(),
      ])
    }
    return
  }

  if (portal === 'admin') {
    await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {})
    const trigger = page.locator('button[aria-controls="admin-language-options"]').first()
    await expect(trigger).toBeVisible({ timeout: 10000 })
    const opt = page.locator('#admin-language-options button').filter({ hasText: targetLabel }).first()
    await expect(async () => {
      if (!(await opt.isVisible())) {
        await trigger.click()
      }
      await expect(opt).toBeVisible({ timeout: 1500 })
    }).toPass({ timeout: 10000 })
    await Promise.all([
      page.waitForEvent('load', { timeout: 15000 }).catch(() => {}),
      opt.click(),
    ])
    return
  }

  // studio-desktop & customer share User Dropdown -> language submenu pattern
  await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {})
  const userMenuTrigger = page
    .locator('header button[aria-haspopup="menu"]:visible, header > div:last-child > div:last-child > button:visible')
    .first()
  await expect(userMenuTrigger).toBeVisible({ timeout: 10000 })

  const langSubTrigger = page
    .locator('header button')
    .filter({ hasText: /🇻🇳\s*Tiếng Việt|🇺🇸\s*English/ })
    .first()
  await expect(async () => {
    if (!(await langSubTrigger.isVisible())) {
      await userMenuTrigger.click()
    }
    await expect(langSubTrigger).toBeVisible({ timeout: 1500 })
  }).toPass({ timeout: 10000 })
  await langSubTrigger.click()

  const choice = page
    .locator('header button')
    .filter({ hasText: targetLocale === 'en' ? /🇺🇸\s*English/ : /🇻🇳\s*Tiếng Việt/ })
    .last()
  await expect(choice).toBeVisible({ timeout: 5000 })
  await Promise.all([
    page.waitForEvent('load', { timeout: 15000 }).catch(() => {}),
    choice.click(),
  ])
}

/**
 * Performs a real full F5 reload (`page.reload`) and runs the caller's DB-backed persistence assertion.
 */
export async function reloadAndVerifyPersistence(
  page: Page,
  assertFn: () => Promise<void>
): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {})
  await assertFn()
}

/**
 * Navigates with bounded retries ONLY on transient Chromium localhost socket resets
 * (`net::ERR_NETWORK_CHANGED` / `net::ERR_CONNECTION_RESET`) during Next.js dev compilation.
 */
export async function safeGoto(
  page: Page,
  url: string,
  options: Parameters<Page['goto']>[1] = { waitUntil: 'domcontentloaded' }
): Promise<Awaited<ReturnType<Page['goto']>>> {
  const maxAttempts = 3
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await page.goto(url, options)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      const isTransientSocketReset = /ERR_NETWORK_CHANGED|ERR_CONNECTION_RESET/.test(message)
      if (!isTransientSocketReset || attempt === maxAttempts) {
        throw err
      }
      await page.waitForTimeout(1000)
    }
  }
  throw new Error(`Unreachable safeGoto retry exit for ${url}`)
}
