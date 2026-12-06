/**
 * Authentication Service for STUVIN Mobile App
 *
 * Security Invariants & Concurrency Rules:
 * 1. Concurrent 401s execute exactly one single-flight refresh call.
 * 2. Refresh uses bare transport and cannot recursively trigger 401 interceptors.
 * 3. Refresh completion is bound to the active session generation: if generation changed during refresh, the late response is discarded.
 * 4. Failed refresh deterministically logs out user and clears all secure secrets.
 * 5. Logout and account switch invalidate the active generation, abort in-flight requests, and purge platform secure secrets & caches.
 */

import { secureStorage } from './storage'
import { mobileCache } from './cache'
import { pushNotificationService } from './push'
import { env } from '../config/env'
import { NativeAuthError, nativeAuthRequest, nativeSessionCookie, nativeSessionSchema, type NativeSession } from './native-auth-transport'

export interface UserSession {
  id: string
  email: string
  name: string
  role: 'OWNER' | 'ADMIN' | 'TEACHER' | 'MEMBER'
  permissions: string[]
  featureFlags?: Record<string, boolean> | undefined
}

export interface OrganizationMembership {
  id: string
  name: string
  slug: string
  role: string
  featureFlags?: Record<string, boolean>
}

type AuthListener = (isAuthenticated: boolean) => void

export class AuthService {
  private static instance: AuthService

  private currentUser: UserSession | null = null
  private serverSessionId: string | null = null
  private memberships: OrganizationMembership[] = []
  private activeTenantId: string | null = null
  private activeGeneration = 1
  private activeAbortController: AbortController | null = null
  private refreshPromise: Promise<string | null> | null = null
  private listeners: Set<AuthListener> = new Set()
  private pendingChallenge = ''
  private mutation: Promise<void> = Promise.resolve()

  static getInstance(): AuthService {
    if (!this.instance) {
      this.instance = new AuthService()
    }
    return this.instance
  }

  isAuthenticated(): boolean {
    return this.currentUser !== null
  }

  getCurrentUser(): UserSession | null {
    return this.currentUser
  }

  getCurrentSessionId(): string | null {
    return this.serverSessionId
  }

  getMemberships(): OrganizationMembership[] {
    return this.memberships
  }

  getActiveTenantId(): string | null {
    return this.activeTenantId
  }

  setActiveTenantId(tenantId: string | null): void {
    this.activeTenantId = tenantId
    const flags = this.memberships.find(row => row.id === tenantId)?.featureFlags
    if (this.currentUser && flags) this.currentUser = { ...this.currentUser, featureFlags: flags }
    this.notify()
  }

  getActiveGeneration(): number {
    return this.activeGeneration
  }

  incrementGeneration(): number {
    this.activeGeneration++
    this.refreshPromise = null
    if (this.activeAbortController) {
      this.activeAbortController.abort()
    }
    this.activeAbortController = new AbortController()
    return this.activeGeneration
  }

  getAbortSignal(): AbortSignal {
    if (!this.activeAbortController) {
      this.activeAbortController = new AbortController()
    }
    return this.activeAbortController.signal
  }

  subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify(): void {
    const authenticated = this.isAuthenticated()
    for (const listener of this.listeners) {
      listener(authenticated)
    }
  }

  async setSession(
    user: UserSession,
    memberships: OrganizationMembership[],
    tokens: { accessToken: string; refreshToken?: string },
  ): Promise<void> {
    if (process.env.NODE_ENV !== 'test') throw new Error('Only server authentication may create a session')
    await this.persistSession(user, memberships, tokens, this.incrementGeneration())
  }

  private serializeMutation(action: () => Promise<void>): Promise<void> {
    const operation = this.mutation.then(action)
    this.mutation = operation.catch(() => {})
    return operation
  }

  private async persistSession(user: UserSession, memberships: OrganizationMembership[], tokens: { accessToken: string; refreshToken?: string; sessionId?: string }, generation: number): Promise<void> {
    await this.serializeMutation(async () => {
      if (generation !== this.activeGeneration) return
      try {
        await secureStorage.clearAuthSecrets()
        await secureStorage.setAuthToken(tokens.accessToken)
        if (tokens.refreshToken) await secureStorage.setRefreshToken(tokens.refreshToken)
        await secureStorage.setActiveUserId(user.id)
        if (generation !== this.activeGeneration) { await secureStorage.clearAuthSecrets(); return }
        const selected = memberships.find(row => row.id === this.activeTenantId) ?? memberships[0]
        this.currentUser = { ...user, featureFlags: selected?.featureFlags ?? user.featureFlags }
        this.serverSessionId = tokens.sessionId ?? null
        this.memberships = memberships
        this.activeTenantId = selected?.id ?? null
        this.notify()
      } catch (error) {
        this.currentUser = null; this.serverSessionId = null; this.memberships = []; this.activeTenantId = null
        try { await secureStorage.clearAuthSecrets() } finally { this.notify() }
        throw error
      }
    })
  }

  private async adoptServerSession(data: NativeSession, cookies: string, generation: number) {
    const cookie = nativeSessionCookie(cookies)
    if (!cookie) throw new Error('Server did not issue a session cookie')
    if (generation !== this.activeGeneration) return cookie
    // A new server session must never complete an operation captured under the previous session.
    const nextGeneration = this.currentUser && (this.currentUser.id !== data.user.id || this.serverSessionId !== data.session.id)
      ? this.incrementGeneration() : generation
    await this.persistSession({ ...data.user, role: 'MEMBER', permissions: ['portal.read', 'portal.book', 'portal.pay'] }, data.memberships, { accessToken: cookie, sessionId: data.session.id }, nextGeneration)
    return cookie
  }

  async signIn(email: string, password: string): Promise<'AUTHENTICATED' | 'TWO_FACTOR_REQUIRED'> {
    await this.logout()
    const generation = this.incrementGeneration()
    this.pendingChallenge = ''
    const response = await nativeAuthRequest(env.API_BASE_URL, '/api/auth/sign-in/email', '', { email: email.trim().toLowerCase(), password })
    if (generation !== this.activeGeneration) throw new Error('Yêu cầu đăng nhập đã được hủy.')
    if ((response.body as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
      this.pendingChallenge = response.cookies
      return 'TWO_FACTOR_REQUIRED'
    }
    const snapshot = await nativeAuthRequest(env.API_BASE_URL, '/api/mobile/session', response.cookies)
    await this.adoptServerSession(nativeSessionSchema.parse(snapshot.body), snapshot.cookies, generation)
    return 'AUTHENTICATED'
  }

  async signUp(
    name: string,
    email: string,
    password: string,
    phone?: string,
  ): Promise<'AUTHENTICATED'> {
    await this.logout()
    const generation = this.incrementGeneration()
    const cleanEmail = email.trim().toLowerCase()
    const cleanName = name.trim()

    // 1. Better Auth signup
    const response = await nativeAuthRequest(
      env.API_BASE_URL,
      '/api/auth/sign-up/email',
      '',
      { email: cleanEmail, password, name: cleanName },
    )
    if (generation !== this.activeGeneration) throw new Error('Yêu cầu đăng ký đã được hủy.')

    // 2. Fetch session snapshot
    const snapshot = await nativeAuthRequest(
      env.API_BASE_URL,
      '/api/mobile/session',
      response.cookies,
    )
    const sessionCookie = await this.adoptServerSession(
      nativeSessionSchema.parse(snapshot.body),
      snapshot.cookies,
      generation,
    )

    // 3. Register customer workspace & metadata
    try {
      const parts = cleanName.split(' ')
      const firstName = parts.slice(1).join(' ') || parts[0] || 'Member'
      const lastName = parts.length > 1 ? parts[0] : ''
      await nativeAuthRequest(
        env.API_BASE_URL,
        '/api/auth/register-customer',
        sessionCookie,
        { firstName, lastName, phone: phone?.trim() },
      )
    } catch {
      // Non-fatal if customer registration completes on next sync
    }

    return 'AUTHENTICATED'
  }

  async sendVerificationCode(email: string, locale: 'vi' | 'en' = 'vi'): Promise<{ success: boolean; message: string; retryAfter?: number }> {
    const cleanEmail = email.trim().toLowerCase()
    const response = await nativeAuthRequest(
      env.API_BASE_URL,
      '/api/auth/send-verification-code',
      '',
      { email: cleanEmail, locale },
    )
    const data = response.body as { success?: boolean; message?: string; error?: string; retryAfter?: number } | null
    if (!data?.success) {
      throw new Error(data?.error || 'Không thể gửi mã xác thực.')
    }
    return {
      success: true,
      message: data.message || 'Mã xác thực đã được gửi.',
      ...(typeof data.retryAfter === 'number' ? { retryAfter: data.retryAfter } : {}),
    }
  }

  async verifyCode(email: string, code: string): Promise<{ success: boolean; message: string }> {
    const cleanEmail = email.trim().toLowerCase()
    const cleanCode = code.trim()
    const response = await nativeAuthRequest(
      env.API_BASE_URL,
      '/api/auth/verify-code',
      '',
      { email: cleanEmail, code: cleanCode },
    )
    const data = response.body as { success?: boolean; message?: string; error?: string } | null
    if (!data?.success) {
      throw new Error(data?.error || 'Mã xác thực không hợp lệ.')
    }
    return {
      success: true,
      message: data.message || 'Xác thực thành công.',
    }
  }

  async forgotPassword(email: string): Promise<{ success: boolean; message: string }> {
    const cleanEmail = email.trim().toLowerCase()
    const response = await nativeAuthRequest(
      env.API_BASE_URL,
      '/api/auth/forgot-password',
      '',
      { email: cleanEmail },
    )
    const data = response.body as { success?: boolean; message?: string } | null
    return {
      success: data?.success ?? true,
      message: data?.message ?? 'Đã gửi yêu cầu đặt lại mật khẩu.',
    }
  }

  async followStudio(organizationId: string): Promise<void> {
    const token = await secureStorage.getAuthToken()
    if (!token) return
    try {
      await nativeAuthRequest(
        env.API_BASE_URL,
        `/api/portal/organizations/${organizationId}/follow`,
        token,
        {},
      )
    } catch {
      // Best-effort follow on mobile
    }
  }

  async verifySecondFactor(code: string, backup = false): Promise<void> {
    const generation = this.activeGeneration
    if (!this.pendingChallenge) throw new Error('Phiên xác thực đã hết hạn. Vui lòng đăng nhập lại.')
    try {
      const verified = await nativeAuthRequest(env.API_BASE_URL, backup ? '/api/auth/two-factor/verify-backup-code' : '/api/auth/two-factor/verify-totp', this.pendingChallenge, { code: code.trim(), trustDevice: false })
      if (generation !== this.activeGeneration) throw new Error('Yêu cầu đăng nhập đã được hủy.')
      const snapshot = await nativeAuthRequest(env.API_BASE_URL, '/api/mobile/session', verified.cookies)
      await this.adoptServerSession(nativeSessionSchema.parse(snapshot.body), snapshot.cookies, generation)
      if (generation === this.activeGeneration) this.pendingChallenge = ''
    } catch (error) {
      if (generation === this.activeGeneration && error instanceof NativeAuthError) this.pendingChallenge = error.cookies
      throw error
    }
  }

  cancelSignIn(): void { this.incrementGeneration(); this.pendingChallenge = '' }

  async restoreSession(): Promise<boolean> { return Boolean(await this.refreshSession()) }

  setSessionForTest(user: UserSession | null, memberships: OrganizationMembership[] = []): void {
    if (process.env.NODE_ENV !== 'test') throw new Error('Test sessions are only available in tests')
    this.currentUser = user
    this.serverSessionId = null
    this.memberships =
      memberships.length > 0
        ? memberships
        : user
        ? [{ id: 'mem_1', name: 'Studio A', slug: 'studio-a', role: user.role }]
        : []
    this.activeTenantId = this.memberships[0]?.id ?? null
    this.notify()
  }

  /**
   * Single-flight token refresh protection.
   * Multiple concurrent 401 triggers wait on the same active promise.
   */
  async refreshSession(): Promise<string | null> {
    if (this.refreshPromise) {
      return this.refreshPromise
    }

    const refreshGeneration = this.activeGeneration

    const operation = this.executeRefresh(refreshGeneration).finally(() => {
      if (this.refreshPromise === operation) this.refreshPromise = null
    })
    this.refreshPromise = operation
    return operation
  }

  /**
   * Bare refresh execution:
   * Uses un-intercepted transport.
   * Discards token if session generation changed while refresh was in flight.
   */
  private async executeRefresh(boundGeneration: number): Promise<string | null> {
    try {
      const stored = await secureStorage.getAuthToken(), cookie = nativeSessionCookie(stored ?? '')
      if (boundGeneration !== this.activeGeneration) return null
      if (!cookie) { await this.logout(); return null }
      const snapshot = await nativeAuthRequest(env.API_BASE_URL, '/api/mobile/session', cookie)
      if (boundGeneration !== this.activeGeneration) return null
      const refreshed = await this.adoptServerSession(nativeSessionSchema.parse(snapshot.body), snapshot.cookies, boundGeneration)
      return boundGeneration === this.activeGeneration ? refreshed : null
    } catch {
      // If we are still in the same generation, perform deterministic logout
      if (this.activeGeneration === boundGeneration) {
        await this.logout()
      }
      return null
    }
  }

  async logout(): Promise<void> {
    const generation = this.incrementGeneration()
    this.pendingChallenge = ''

    const userId = this.currentUser?.id
    if (userId) {
      mobileCache.purgeUser(userId)
    }

    try {
      await pushNotificationService.revokeCurrentInstallation().catch(() => {})
    } catch {
      // Best effort teardown
    }

    await this.serializeMutation(async () => {
      if (generation !== this.activeGeneration) return
      this.currentUser = null; this.serverSessionId = null; this.memberships = []; this.activeTenantId = null
      try {
        const stored = await secureStorage.getAuthToken()
        const cookie = nativeSessionCookie(stored ?? '')
        if (cookie) await nativeAuthRequest(env.API_BASE_URL, '/api/auth/sign-out', cookie, {}).catch(() => {})
      } finally {
        try { await secureStorage.clearAuthSecrets() }
        finally { mobileCache.purgeAll(); this.notify() }
      }
    })
  }
}

export const authService = AuthService.getInstance()
