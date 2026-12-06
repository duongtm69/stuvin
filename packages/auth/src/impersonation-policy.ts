/**
 * packages/auth/src/impersonation-policy.ts
 *
 * STUVIN P2.4-R.1 — Privileged Session & Impersonation Policy Engine
 * Enforces cryptographic session validation, bound authority derivation,
 * and centralized action-level mutation policy.
 */
import crypto from 'crypto'

export type ImpersonationMode = 'OBSERVE' | 'ACT'

export const DEFAULT_IMPERSONATE_SECRET =
  process.env.IMPERSONATE_SECRET ??
  (process.env.NODE_ENV === 'production' ? '' : 'dev-impersonate-secret-change-in-prod')

export const SENSITIVE_IMPERSONATION_ACTIONS = [
  'organization.delete',
  'billing.refund',
  'billing.mark_paid',
  'billing.adjust',
  'billing.balance_correct',
  'subscription.override',
  'entitlement.override',
  'security.role_assign',
  'privacy.delete',
  'config.secret_rotate',
] as const

export type SensitiveImpersonationAction =
  (typeof SENSITIVE_IMPERSONATION_ACTIONS)[number]

export interface ImpersonationSessionClaims {
  type: 'impersonate_session'
  sessionId: string
  actorId: string
  targetOrgId: string
  mode: ImpersonationMode
  issuedAt: number
  expiresAt: number
}

export class ImpersonationPolicyViolationError extends Error {
  public readonly code: string
  public readonly actionId: string | undefined
  public readonly mode: ImpersonationMode | undefined

  constructor(
    message: string,
    options: {
      code: string
      actionId?: string | undefined
      mode?: ImpersonationMode | undefined
    },
  ) {
    super(message)
    this.name = 'ImpersonationPolicyViolationError'
    this.code = options.code
    this.actionId = options.actionId
    this.mode = options.mode
  }
}

/**
 * Creates a cryptographically signed HMAC token for an impersonation session.
 */
export function createSignedImpersonationToken(
  claims: Omit<ImpersonationSessionClaims, 'type'>,
  secret = DEFAULT_IMPERSONATE_SECRET,
): string {
  if (!secret) {
    throw new Error('IMPERSONATE_SECRET is required and must not be empty')
  }
  const fullPayload: ImpersonationSessionClaims = {
    ...claims,
    type: 'impersonate_session',
  }
  const payloadB64 = Buffer.from(JSON.stringify(fullPayload)).toString('base64url')
  const signature = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url')

  return `${payloadB64}.${signature}`
}

/**
 * Verifies the cryptographic HMAC token and returns claims if authentic and unexpired.
 */
export function verifySignedImpersonationToken(
  token: string,
  secret = DEFAULT_IMPERSONATE_SECRET,
): ImpersonationSessionClaims | null {
  try {
    if (!token || typeof token !== 'string') return null
    const parts = token.split('.')
    if (parts.length !== 2) return null
    const [payloadB64, signature] = parts
    if (!payloadB64 || !signature) return null

    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(payloadB64)
      .digest('base64url')

    if (
      signature.length !== expectedSig.length ||
      !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig))
    ) {
      return null
    }

    const payload = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf-8'),
    ) as ImpersonationSessionClaims

    if (payload.type !== 'impersonate_session') return null
    if (payload.expiresAt && payload.expiresAt <= Date.now()) return null

    return payload
  } catch {
    return null
  }
}

export interface ImpersonationValidationParams {
  token?: string | null | undefined
  modeCookie?: string | null | undefined
  currentOrgId?: string | null | undefined
  actorId?: string | null | undefined
  dbSession?: {
    id?: string
    actorId: string
    targetOrgId: string
    mode: ImpersonationMode
    expiresAt: Date | number
    endedAt: Date | number | null
  } | null | undefined
  secret?: string | undefined
}

export interface ImpersonationValidationResult {
  isValid: boolean
  isImpersonating: boolean
  mode?: ImpersonationMode
  claims?: ImpersonationSessionClaims
  errorCode?:
    | 'MISSING_IMPERSONATION_TOKEN'
    | 'INVALID_SIGNATURE'
    | 'SESSION_EXPIRED'
    | 'SESSION_REVOKED'
    | 'COOKIE_MODE_MISMATCH'
    | 'TARGET_ORG_MISMATCH'
    | 'ACTOR_MISMATCH'
    | 'SESSION_TERMINATED'
  errorMessage?: string
}

/**
 * Validates impersonation session integrity against:
 * 1. Cryptographic HMAC signature
 * 2. Unsigned/tampered cookie mismatch
 * 3. Expiration timestamp
 * 4. Revoked / endedAt state
 * 5. Target organization and actor binding
 *
 * FAILS CLOSED on any tampering, mismatch, or expiry.
 */
export function validateImpersonationSession(
  params: ImpersonationValidationParams,
): ImpersonationValidationResult {
  const secret = params.secret ?? DEFAULT_IMPERSONATE_SECRET

  // If neither token nor mode cookie is provided, not impersonating
  if (!params.token && !params.modeCookie && !params.dbSession) {
    return { isValid: true, isImpersonating: false }
  }

  // Security Rule 1: Fail closed if mode cookie exists without valid signed token
  if (!params.token) {
    return {
      isValid: false,
      isImpersonating: true,
      errorCode: 'MISSING_IMPERSONATION_TOKEN',
      errorMessage:
        'Truy cập bị từ chối: Thiếu token phiên impersonate được ký số (Missing signed impersonation token).',
    }
  }

  // Security Rule 2: Verify cryptographic signature of token
  const claims = verifySignedImpersonationToken(params.token, secret)
  if (!claims) {
    return {
      isValid: false,
      isImpersonating: true,
      errorCode: 'INVALID_SIGNATURE',
      errorMessage:
        'Chữ ký token phiên Impersonate không hợp lệ hoặc đã bị thay đổi (Tampered signature).',
    }
  }

  // Security Rule 3: Validate expiration
  if (claims.expiresAt <= Date.now()) {
    return {
      isValid: false,
      isImpersonating: true,
      errorCode: 'SESSION_EXPIRED',
      errorMessage:
        'Phiên Impersonate đã hết hạn hiệu lực (Session expired).',
    }
  }

  // Security Rule 4: Cookie Mode Mismatch Check (Tamper Detection)
  // If a client sets or modifies modeCookie, it MUST match the signed claims.mode
  if (params.modeCookie && params.modeCookie !== claims.mode) {
    return {
      isValid: false,
      isImpersonating: true,
      errorCode: 'COOKIE_MODE_MISMATCH',
      errorMessage:
        `Phát hiện can thiệp chế độ phiên: Cookie (${params.modeCookie}) không khớp chữ ký xác thực (${claims.mode}).`,
    }
  }

  // If mode cookie was removed during an active impersonation session, fail closed
  if (!params.modeCookie) {
    return {
      isValid: false,
      isImpersonating: true,
      errorCode: 'COOKIE_MODE_MISMATCH',
      errorMessage:
        'Phát hiện gỡ bỏ cookie chế độ khi đang trong phiên Impersonate. Yêu cầu thất bại để đảm bảo an toàn (Fail closed).',
    }
  }

  // Security Rule 5: Target Workspace / Org Binding
  if (params.currentOrgId && params.currentOrgId !== claims.targetOrgId) {
    return {
      isValid: false,
      isImpersonating: true,
      errorCode: 'TARGET_ORG_MISMATCH',
      errorMessage:
        'Phiên Impersonate không khớp với Studio/Workspace hiện tại.',
    }
  }

  // Security Rule 6: Actor Identity Binding
  if (params.actorId && params.actorId !== claims.actorId) {
    return {
      isValid: false,
      isImpersonating: true,
      errorCode: 'ACTOR_MISMATCH',
      errorMessage:
        'Tài khoản quản trị viên không khớp với đối tượng được cấp quyền trong phiên Impersonate.',
    }
  }

  // Security Rule 7: Server-side DB Session Check (Revocation & Termination)
  if (params.dbSession) {
    if (params.dbSession.endedAt !== null && params.dbSession.endedAt !== undefined) {
      return {
        isValid: false,
        isImpersonating: true,
        errorCode: 'SESSION_REVOKED',
        errorMessage:
          'Phiên Impersonate đã bị thu hồi hoặc chấm dứt trước đó (Session revoked).',
      }
    }

    const dbExpiresAt =
      params.dbSession.expiresAt instanceof Date
        ? params.dbSession.expiresAt.getTime()
        : Number(params.dbSession.expiresAt)

    if (dbExpiresAt <= Date.now()) {
      return {
        isValid: false,
        isImpersonating: true,
        errorCode: 'SESSION_EXPIRED',
        errorMessage:
          'Phiên Impersonate đã hết hạn theo dữ liệu máy chủ.',
      }
    }

    if (params.dbSession.mode !== claims.mode) {
      return {
        isValid: false,
        isImpersonating: true,
        errorCode: 'COOKIE_MODE_MISMATCH',
        errorMessage:
          'Chế độ phiên không đồng nhất với bản ghi quản trị máy chủ.',
      }
    }
  }

  return {
    isValid: true,
    isImpersonating: true,
    mode: claims.mode,
    claims,
  }
}

/**
 * Centralized Action-Level Impersonation Policy Enforcer.
 * Does not rely solely on path blacklists.
 *
 * Rules:
 * - If not impersonating: allows action.
 * - Under OBSERVE: strictly denies all mutation operations.
 * - Under ACT: strictly denies high-risk operations (organization delete, billing refund,
 *   mark paid, adjustments, balance corrections, overrides, role assign, secret rotation, privacy delete).
 */
export function assertImpersonationAllows(
  actionId: string,
  context?: {
    mode?: ImpersonationMode | undefined
    isImpersonating?: boolean | undefined
  },
): void {
  if (!context || !context.isImpersonating) {
    return
  }

  const mode = context.mode ?? 'OBSERVE'

  if (mode === 'OBSERVE') {
    throw new ImpersonationPolicyViolationError(
      `OBSERVE_MODE_MUTATION_BLOCKED: Thao tác '${actionId}' bị từ chối vì phiên Impersonate đang ở chế độ CHỈ ĐỌC (OBSERVE).`,
      {
        code: 'OBSERVE_MODE_MUTATION_BLOCKED',
        actionId,
        mode: 'OBSERVE',
      },
    )
  }

  // ACT Mode checks: sensitive actions are forbidden under impersonation
  if (SENSITIVE_IMPERSONATION_ACTIONS.includes(actionId as SensitiveImpersonationAction)) {
    throw new ImpersonationPolicyViolationError(
      `ACT_MODE_PROHIBITED_MUTATION: Thao tác '${actionId}' có rủi ro cao và bị nghiêm cấm thực hiện khi đang trong phiên Impersonate.`,
      {
        code: 'ACT_MODE_PROHIBITED_MUTATION',
        actionId,
        mode: 'ACT',
      },
    )
  }
}
