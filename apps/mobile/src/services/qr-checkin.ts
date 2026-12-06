/**
 * Signed Member Check-in QR Token Service for STUVIN Mobile App
 *
 * Fetches short-lived cryptographic signed token from backend.
 * Provides countdown timer and auto-refresh before expiration.
 */

import { mobileApiClient } from './api'
import { z } from 'zod'
import { authService } from './auth'
import type { MemberQrTokenView } from '@stuvin/api-client'

export type SignedMemberQrData = Omit<MemberQrTokenView, 'success'>

const TokenResponse = z.object({
  success: z.literal(true),
  organizationId: z.string().min(1), viewerUserId: z.string().min(1),
  viewerSessionId: z.string().min(1), customerProfileId: z.string().min(1),
  token: z.string().min(1).max(8192).regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/),
  expiresAt: z.string().datetime(), issuedAt: z.string().datetime(),
  ttlSeconds: z.number().int().min(1).max(90),
  customerName: z.string().min(1), organizationName: z.string().min(1),
}).strict()

/** A cache namespace, never a substitute for the server's profile/grant authority. */
export function currentMemberQrScope(): string | null {
  const user = authService.getCurrentUser(), session = authService.getCurrentSessionId(), organization = authService.getActiveTenantId()
  const member = authService.getMemberships().find(row => row.id === organization)
  if (!user || !session || !organization || member?.featureFlags?.feature_customer_portal_enabled !== true || member.featureFlags.feature_mobile_qr_attendance_enabled !== true) return null
  return JSON.stringify([user.id, session, organization, authService.getActiveGeneration()])
}

export class QrCheckInService {
  private static instance: QrCheckInService
  private cachedQrData: SignedMemberQrData | null = null
  private scope: string | null = null
  private version = 0
  private scopeSignal: AbortSignal | null = null
  private readonly changedGeneration = () => this.clear()
  private pending: { scope: string; controller: AbortController; promise: Promise<SignedMemberQrData | null> } | null = null

  private constructor() {
    authService.subscribe(() => { if (this.scope !== currentMemberQrScope()) this.clear() })
  }

  static getInstance(): QrCheckInService {
    if (!this.instance) {
      this.instance = new QrCheckInService()
    }
    return this.instance
  }

  /**
   * Fetches fresh signed QR token for the active customer.
   */
  async getMemberQrToken(forceRefresh = false): Promise<SignedMemberQrData | null> {
    const scope = currentMemberQrScope()
    if (!scope) { this.clear(); return null }
    if (this.scope !== scope) this.clear()
    this.scope = scope
    const signal = authService.getAbortSignal()
    if (this.scopeSignal !== signal) {
      this.scopeSignal?.removeEventListener('abort', this.changedGeneration)
      this.scopeSignal = signal
      signal.addEventListener('abort', this.changedGeneration, { once: true })
    }
    if (forceRefresh) this.cachedQrData = null
    if (
      !forceRefresh &&
      this.cachedQrData &&
      new Date(this.cachedQrData.expiresAt).getTime() - Date.now() > 15000
    ) {
      return this.cachedQrData
    }

    if (this.pending?.scope === scope) return this.pending.promise
    const controller = new AbortController(), version = ++this.version
    const operation = this.fetchToken(scope, version, controller.signal).finally(() => {
      if (this.pending?.promise === operation) this.pending = null
    })
    this.pending = { scope, controller, promise: operation }
    return operation
  }

  private async fetchToken(scope: string, version: number, signal: AbortSignal): Promise<SignedMemberQrData | null> {
    try {
      const expectedScope = { organizationId: authService.getActiveTenantId()!, viewerUserId: authService.getCurrentUser()!.id, viewerSessionId: authService.getCurrentSessionId()! }
      const raw = await mobileApiClient.portal.getSignedQrToken({ signal, expectedScope })
      if (signal.aborted || version !== this.version || currentMemberQrScope() !== scope) return null
      const { success: _success, ...data } = TokenResponse.parse(raw)
      if (data.organizationId !== expectedScope.organizationId || data.viewerUserId !== expectedScope.viewerUserId || data.viewerSessionId !== expectedScope.viewerSessionId) return null
      const issued = Date.parse(data.issuedAt), expires = Date.parse(data.expiresAt)
      if (expires <= Date.now() + 5000 || issued > Date.now() + 5000 || expires - issued !== data.ttlSeconds * 1000) return null
      this.cachedQrData = Object.freeze(data)
      return this.cachedQrData
    } catch {
      return null
    }
  }

  getRemainingSeconds(expiresAtStr?: string): number {
    if (!expiresAtStr && this.scope !== currentMemberQrScope()) return 0
    const expiresAt = expiresAtStr
      ? new Date(expiresAtStr).getTime()
      : this.cachedQrData
      ? new Date(this.cachedQrData.expiresAt).getTime()
      : 0
    return Number.isFinite(expiresAt) ? Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)) : 0
  }

  clear(): void {
    this.version++
    this.scopeSignal?.removeEventListener('abort', this.changedGeneration)
    this.scopeSignal = null
    this.pending?.controller.abort()
    this.pending = null
    this.scope = null
    this.cachedQrData = null
  }
}

export const qrCheckInService = QrCheckInService.getInstance()
