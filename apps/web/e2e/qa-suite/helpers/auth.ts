import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import {
  ADMIN_BASE_URL,
  ADMIN_PORT,
  PERSONAS,
  STUDIOS,
  WEB_BASE_URL,
  WEB_PORT,
  adminUrl,
  installLocalhostOnlyRouteGuard,
  studioUrl,
  webUrl,
  type PersonaKey,
} from './env'
import { preseedLocale, preseedTheme } from './assertions'

const CACHE_MAX_AGE_MS = 30 * 60 * 1000 // 30 minutes
const WEB_AUTH_CACHE_DIR = path.join(os.tmpdir(), `stuvin-qa-web-auth-${WEB_PORT}`)
const ADMIN_AUTH_CACHE_DIR = path.join(os.tmpdir(), `stuvin-qa-admin-auth-${ADMIN_PORT}`)
const ADMIN_TOTP_CACHE_FILE = path.join(os.tmpdir(), `stuvin-qa-admin-totp-${ADMIN_PORT}.json`)

interface AdminTotpEntry {
  secretBase32: string
  backupCodes: string[]
}

const memoryTotpCache = new Map<string, AdminTotpEntry>()

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true })
  }
}

function readTotpCacheFile(): Record<string, AdminTotpEntry> {
  try {
    if (fs.existsSync(ADMIN_TOTP_CACHE_FILE)) {
      return JSON.parse(fs.readFileSync(ADMIN_TOTP_CACHE_FILE, 'utf8')) as Record<
        string,
        AdminTotpEntry
      >
    }
  } catch {
    // ignore corrupt cache
  }
  return {}
}

function writeTotpCacheEntry(email: string, entry: AdminTotpEntry): void {
  memoryTotpCache.set(email, entry)
  try {
    const all = readTotpCacheFile()
    all[email] = entry
    fs.writeFileSync(ADMIN_TOTP_CACHE_FILE, JSON.stringify(all, null, 2), 'utf8')
  } catch {
    // ignore fs errors
  }
}

export function getCachedAdminTotp(email: string): AdminTotpEntry | undefined {
  const inMem = memoryTotpCache.get(email)
  if (inMem) return inMem
  const onDisk = readTotpCacheFile()[email]
  if (onDisk) {
    memoryTotpCache.set(email, onDisk)
    return onDisk
  }
  return undefined
}

/**
 * Pure Node RFC-6238 SHA-1 6-digit TOTP generator (matches `apps/admin/lib/totp.ts`).
 */
export function generateTotp(secretBase32: string, timestampMs = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const cleaned = secretBase32.toUpperCase().replace(/[^A-Z2-7]/g, '')
  let bits = 0
  let value = 0
  const bytes: number[] = []
  for (const ch of cleaned) {
    const idx = alphabet.indexOf(ch)
    if (idx === -1) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  const key = Buffer.from(bytes)
  const counter = Math.floor(timestampMs / 1000 / 30)
  const counterBuf = Buffer.alloc(8)
  counterBuf.writeBigUInt64BE(BigInt(counter))

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest()
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f
  const binCode =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff)
  const otp = binCode % 1_000_000
  return String(otp).padStart(6, '0')
}

export interface WebUiLoginOptions {
  readonly email: string
  readonly password: string
  readonly studioSlug?: string | undefined
  readonly targetPath?: string | undefined
  readonly preferCustomer?: boolean | undefined
}

/**
 * Performs genuine opaque-box UI login on `${WEB_BASE_URL}/login`,
 * handling `/workspace-selector` and `/api/auth/session-handoff` redirect.
 */
export async function loginViaWebUi(page: Page, options: WebUiLoginOptions): Promise<void> {
  const loginUrl = options.studioSlug
    ? webUrl(
        `/login?studio=${encodeURIComponent(options.studioSlug)}&returnUrl=${encodeURIComponent(
          studioUrl(options.studioSlug, options.targetPath || '/dashboard')
        )}`
      )
    : webUrl('/login')

  await page.goto(loginUrl, { waitUntil: 'load' })
  await expect(page.locator('#email')).toBeVisible({ timeout: 15000 })
  await page.locator('#email').fill(options.email)
  await page.locator('#password').fill(options.password)
  await expect(page.locator('#email')).toHaveValue(options.email)

  await Promise.all([
    page.waitForURL((url) => !url.pathname.endsWith('/login'), {
      timeout: 90000,
      waitUntil: 'domcontentloaded',
    }),
    page.locator('button[type="submit"]').click(),
  ])

  const current = new URL(page.url())
  if (current.pathname.startsWith('/workspace-selector')) {
    if (options.preferCustomer) {
      const custBtn = page.locator('button').filter({ hasText: /Customer dashboard/i }).first()
      await expect(custBtn).toBeVisible({ timeout: 10000 })
      await Promise.all([
        page.waitForURL((u) => u.pathname.startsWith('/customer'), {
          timeout: 60000,
          waitUntil: 'domcontentloaded',
        }),
        custBtn.click(),
      ])
    } else if (options.studioSlug) {
      const studioPattern = new RegExp(options.studioSlug.replace(/-/g, '[\\s-]'), 'i')
      const studioBtn = page.locator('button').filter({ hasText: studioPattern }).first()
      await expect(studioBtn, `Studio button matching ${options.studioSlug} on /workspace-selector`).toBeVisible({
        timeout: 10000,
      })
      await Promise.all([
        page.waitForURL(
          (u) => u.hostname.includes('.localhost') && !u.pathname.includes('/api/auth/session-handoff'),
          { timeout: 60000, waitUntil: 'domcontentloaded' }
        ),
        studioBtn.click(),
      ])
    }
  } else {
    // Wait for session-handoff redirect to finish if still transitioning
    await page
      .waitForURL(
        (u) => !u.pathname.includes('/api/auth/session-handoff'),
        { timeout: 60000, waitUntil: 'domcontentloaded' }
      )
  }

  // Note: login/page.tsx rewrites /teacher/* and /staff/* returnUrl to /dashboard;
  // navigate to desired portal path after subdomain session cookie is established.
  if (
    options.studioSlug &&
    options.targetPath &&
    (options.targetPath.startsWith('/teacher') ||
      options.targetPath.startsWith('/staff') ||
      options.targetPath.startsWith('/customer') ||
      options.targetPath.startsWith('/portal'))
  ) {
    await page.goto(studioUrl(options.studioSlug, options.targetPath), {
      waitUntil: 'domcontentloaded',
    })
  }
}

function isCacheFresh(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath)
    return Date.now() - stat.mtimeMs < CACHE_MAX_AGE_MS
  } catch {
    return false
  }
}

export interface ContextOptions {
  readonly locale?: 'vi' | 'en' | undefined
  readonly theme?: 'light' | 'dark' | undefined
  readonly viewport?: { width: number; height: number } | undefined
  readonly studioSlug?: string | undefined
  readonly forceFreshLogin?: boolean | undefined
}

/**
 * Returns an authenticated BrowserContext for a seeded web persona,
 * caching storageState in os.tmpdir() so `/api/auth/sign-in/email` stays well below
 * `apps/web/proxy.ts` 20 req/60s rate limit across 200+ route tests.
 */
export async function createAuthenticatedWebContext(
  browser: Browser,
  personaKey: PersonaKey,
  options: ContextOptions = {}
): Promise<{ context: BrowserContext; page: Page; storageStatePath: string }> {
  const persona = PERSONAS[personaKey]
  const slug = options.studioSlug ?? ('studioSlug' in persona ? persona.studioSlug : undefined)
  const locale = options.locale ?? 'vi'
  const cacheFile = path.join(WEB_AUTH_CACHE_DIR, `${persona.key}_${slug || 'root'}.json`)
  ensureDir(WEB_AUTH_CACHE_DIR)

  if (options.forceFreshLogin || !isCacheFresh(cacheFile)) {
    const authContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    try {
      await installLocalhostOnlyRouteGuard(authContext)
      await preseedLocale(
        authContext,
        locale,
        slug ? [WEB_BASE_URL, studioUrl(slug)] : [WEB_BASE_URL]
      )
      const authPage = await authContext.newPage()
      await loginViaWebUi(authPage, {
        email: persona.email,
        password: persona.password,
        ...(slug ? { studioSlug: slug } : {}),
        preferCustomer: persona.portalType === 'CUSTOMER' && !slug,
      })

      // Pure CUSTOMER personas do not get redirected to <slug>.localhost by login/page.tsx;
      // establish the subdomain session explicitly via /api/auth/workspaces + /api/auth/session-handoff.
      if (persona.portalType === 'CUSTOMER' && slug && !authPage.url().includes(`${slug}.localhost`)) {
        const wsRes = await authPage.request.get(webUrl('/api/auth/workspaces'))
        expect(wsRes.status(), 'Customer /api/auth/workspaces status').toBe(200)
        const wsJson = (await wsRes.json()) as { sessionToken?: string }
        const sessionToken = wsJson.sessionToken
        expect(sessionToken, 'Customer sessionToken from /api/auth/workspaces').toBeTruthy()
        await authPage.goto(
          studioUrl(
            slug,
            `/api/auth/session-handoff?token=${encodeURIComponent(sessionToken!)}&redirect=${encodeURIComponent('/customer/feed')}`
          ),
          { waitUntil: 'domcontentloaded' }
        )
        await authPage.waitForURL(
          (u) =>
            u.hostname.startsWith(`${slug}.`) && !u.pathname.includes('/api/auth/session-handoff'),
          { timeout: 20000 }
        )
      }

      if (slug) {
        const targetHost = `${slug}.localhost`
        const state = await authContext.storageState()
        const hasSubdomainCookie = state.cookies.some(
          (c) =>
            c.name === 'better-auth.session_token' &&
            (c.domain === targetHost || c.domain === `.${targetHost}`)
        )
        expect(
          hasSubdomainCookie,
          `Expected better-auth.session_token cookie on ${targetHost} before saving storageState`
        ).toBe(true)
      }

      await authContext.storageState({ path: cacheFile })
    } finally {
      await authContext.close()
    }
  }

  const context = await browser.newContext({
    storageState: cacheFile,
    viewport: options.viewport ?? { width: 1440, height: 900 },
  })
  await installLocalhostOnlyRouteGuard(context)
  await preseedLocale(
    context,
    locale,
    slug ? [WEB_BASE_URL, studioUrl(slug), studioUrl(STUDIOS.saigonDance)] : [WEB_BASE_URL]
  )
  if (options.theme) {
    await preseedTheme(context, options.theme)
  }
  const page = await context.newPage()
  return { context, page, storageStatePath: cacheFile }
}

/**
 * Performs genuine UI login on `${ADMIN_BASE_URL}/login`, handling both
 * first-time `/setup-2fa` wizard and subsequent `/login/2fa` verification.
 */
export async function loginAdminViaUi(
  page: Page,
  email: string,
  password: string
): Promise<AdminTotpEntry | undefined> {
  await page.goto(adminUrl('/login'), { waitUntil: 'load' })
  await expect(page.locator('#email')).toBeVisible({ timeout: 15000 })
  await page.locator('#email').fill(email)
  await page.locator('#password').fill(password)
  await expect(page.locator('#email')).toHaveValue(email)

  await Promise.all([
    page.waitForURL((u) => !u.pathname.endsWith('/login') && !u.pathname.startsWith('/entry'), {
      timeout: 90000,
      waitUntil: 'domcontentloaded',
    }),
    page.locator('#admin-login-submit').click(),
  ])

  const pathname = new URL(page.url()).pathname

  if (pathname.startsWith('/setup-2fa')) {
    // Step 1 -> Step 2
    await page.getByRole('button', { name: /Tiếp theo/i }).click()
    const secretEl = page.locator('p.font-mono').first()
    await expect(secretEl).toBeVisible({ timeout: 45000 })
    await expect(secretEl).not.toBeEmpty()
    const secretBase32 = (await secretEl.innerText()).trim()
    await page.getByRole('button', { name: /Tiếp theo/i }).click()

    // Step 3: Enter generated 6-digit TOTP
    const code = generateTotp(secretBase32)
    await page.locator('input[inputMode="numeric"][placeholder="000000"]').fill(code)
    await page.getByRole('button', { name: /^Xác nhận$/i }).click()

    // Step 4: Capture backup codes, acknowledge, finish -> /entry
    const ackCheckbox = page.locator('input[type="checkbox"]').first()
    await expect(ackCheckbox).toBeVisible({ timeout: 45000 })
    const backupCodes = await page
      .locator('.grid .font-mono')
      .allInnerTexts()
      .then((items) => items.map((s) => s.trim()).filter(Boolean))

    const entry: AdminTotpEntry = { secretBase32, backupCodes }
    writeTotpCacheEntry(email, entry)

    await ackCheckbox.check()
    await Promise.all([
      page.waitForURL(
        (u) => !u.pathname.startsWith('/setup-2fa') && !u.pathname.startsWith('/entry'),
        { timeout: 90000, waitUntil: 'domcontentloaded' }
      ),
      page.getByRole('button', { name: /Hoàn tất/i }).click(),
    ])
    return entry
  }

  if (pathname.startsWith('/login/2fa')) {
    const cached = getCachedAdminTotp(email)
    // eslint-disable-next-line turbo/no-undeclared-env-vars
    const envSecret = process.env.STUVIN_ADMIN_TOTP_SECRET
    const secret = cached?.secretBase32 || envSecret

    if (secret) {
      const code = generateTotp(secret)
      const digitInputs = page.locator('input[inputMode="numeric"]')
      await expect(digitInputs.first()).toBeVisible({ timeout: 10000 })
      // TwoFAPage auto-submits when pasting/filling 6 digits into first input or filling all 6
      await digitInputs.first().fill(code)
      await page.waitForURL(
        (u) => !u.pathname.startsWith('/login') && !u.pathname.startsWith('/entry'),
        { timeout: 120000, waitUntil: 'domcontentloaded' }
      )
      return cached
    }

    if (cached?.backupCodes?.length) {
      const backupCode = cached.backupCodes.shift()!
      writeTotpCacheEntry(email, cached)
      await page.getByRole('button', { name: /Dùng mã khôi phục/i }).click()
      await page.locator('input[placeholder="ABCD-1234-EF56"]').fill(backupCode)
      await Promise.all([
        page.waitForURL(
          (u) => !u.pathname.startsWith('/login') && !u.pathname.startsWith('/entry'),
          { timeout: 60000, waitUntil: 'domcontentloaded' }
        ),
        page.getByRole('button', { name: /^Dùng mã khôi phục$/i }).click(),
      ])
      return cached
    }

    throw new Error(
      `Admin ${email} landed on /login/2fa without cached TOTP secret or STUVIN_ADMIN_TOTP_SECRET env var.`
    )
  }

  return getCachedAdminTotp(email)
}

export async function createAuthenticatedAdminContext(
  browser: Browser,
  adminKey: 'adminMaker' | 'adminChecker' | 'adminFinance' | 'adminSupport' = 'adminMaker',
  options: Omit<ContextOptions, 'studioSlug'> = {}
): Promise<{ context: BrowserContext; page: Page; storageStatePath: string }> {
  const persona = PERSONAS[adminKey]
  const locale = options.locale ?? 'vi'
  const cacheFile = path.join(ADMIN_AUTH_CACHE_DIR, `${persona.key}.json`)
  ensureDir(ADMIN_AUTH_CACHE_DIR)

  if (options.forceFreshLogin || !isCacheFresh(cacheFile)) {
    const authContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    try {
      await installLocalhostOnlyRouteGuard(authContext)
      await preseedLocale(authContext, locale, [ADMIN_BASE_URL])
      const authPage = await authContext.newPage()
      await loginAdminViaUi(authPage, persona.email, persona.password)
      await authPage.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {})
      await authContext.storageState({ path: cacheFile })
    } finally {
      await authContext.close()
    }
  }

  const context = await browser.newContext({
    storageState: cacheFile,
    viewport: options.viewport ?? { width: 1440, height: 900 },
  })
  await installLocalhostOnlyRouteGuard(context)
  await preseedLocale(context, locale, [ADMIN_BASE_URL])
  const page = await context.newPage()
  return { context, page, storageStatePath: cacheFile }
}
