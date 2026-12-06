import crypto from 'crypto'

export interface SessionQrPayload {
  organizationId: string
  classSessionId: string
  locationId: string
  sessionVersion: number
  issuedAt: number // Unix epoch ms
  expiresAt: number // Unix epoch ms
  nonce: string
}

export interface QrTokenHeader {
  alg: 'HS256'
  ver: string // key version, e.g. "v1", "v2"
  typ: 'STUVIN_SESSION_QR'
}

export interface SignSessionQrOptions {
  keyVersion?: string
  ttlSeconds?: number
}

export class QrTokenError extends Error {
  constructor(message: string, public code: string) {
    super(message)
    this.name = 'QrTokenError'
  }
}

export class QrTokenMalformedError extends QrTokenError {
  constructor(message = 'Malformed QR token format') {
    super(message, 'QR_TOKEN_MALFORMED')
  }
}

export class QrTokenExpiredError extends QrTokenError {
  constructor(message = 'QR token has expired') {
    super(message, 'QR_TOKEN_EXPIRED')
  }
}

export class QrTokenInvalidSignatureError extends QrTokenError {
  constructor(message = 'Invalid QR token signature') {
    super(message, 'QR_TOKEN_INVALID_SIGNATURE')
  }
}

export class QrTokenUnknownKeyVersionError extends QrTokenError {
  constructor(keyVersion: string) {
    super(`Unknown QR token signing key version: ${keyVersion}`, 'QR_TOKEN_UNKNOWN_KEY_VERSION')
  }
}

export class QrTokenOrganizationMismatchError extends QrTokenError {
  constructor(message = 'QR token does not belong to the target organization') {
    super(message, 'QR_TOKEN_ORGANIZATION_MISMATCH')
  }
}

export class QrTokenPurposeMismatchError extends QrTokenError {
  constructor(message = 'QR token purpose is invalid or does not match required action') {
    super(message, 'QR_TOKEN_PURPOSE_MISMATCH')
  }
}

export class QrTokenReplayError extends QrTokenError {
  constructor(message = 'QR token has already been consumed (replay rejected)') {
    super(message, 'QR_TOKEN_REPLAY_REJECTED')
  }
}

function base64UrlEncode(data: string | Buffer): string {
  const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

function base64UrlDecode(str: string): string {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/')
  while (base64.length % 4) {
    base64 += '='
  }
  return Buffer.from(base64, 'base64').toString('utf8')
}

function createHmacSha256(data: string, secretKey: string): Buffer {
  return crypto.createHmac('sha256', secretKey).update(data).digest()
}

export function signSessionQrToken(
  params: {
    organizationId: string
    classSessionId: string
    locationId: string
    sessionVersion: number
  },
  secretKey: string,
  options: SignSessionQrOptions = {},
): { token: string; expiresAt: Date; nonce: string; payload: SessionQrPayload } {
  const keyVersion = options.keyVersion ?? 'v1'
  const ttlSeconds = options.ttlSeconds ?? 60 // Default 60 seconds lifetime
  const now = Date.now()
  const expiresAtMs = now + ttlSeconds * 1000
  const nonce = crypto.randomBytes(16).toString('hex')

  const header: QrTokenHeader = {
    alg: 'HS256',
    ver: keyVersion,
    typ: 'STUVIN_SESSION_QR',
  }

  const payload: SessionQrPayload = {
    organizationId: params.organizationId,
    classSessionId: params.classSessionId,
    locationId: params.locationId,
    sessionVersion: params.sessionVersion,
    issuedAt: now,
    expiresAt: expiresAtMs,
    nonce,
  }

  const encodedHeader = base64UrlEncode(JSON.stringify(header))
  const encodedPayload = base64UrlEncode(JSON.stringify(payload))
  const message = `${encodedHeader}.${encodedPayload}`

  const signature = createHmacSha256(message, secretKey)
  const encodedSignature = base64UrlEncode(signature)

  const token = `${message}.${encodedSignature}`

  return {
    token,
    expiresAt: new Date(expiresAtMs),
    nonce,
    payload,
  }
}

export function verifySessionQrToken(
  token: string,
  keyResolver: (keyVersion: string) => string | null,
  options: { allowedClockSkewMs?: number } = {},
): SessionQrPayload {
  if (!token || typeof token !== 'string') {
    throw new QrTokenMalformedError('Token must be a non-empty string')
  }

  const parts = token.split('.')
  if (parts.length !== 3) {
    throw new QrTokenMalformedError('Token must have 3 segments (header.payload.signature)')
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts as [string, string, string]

  let header: QrTokenHeader
  let payload: SessionQrPayload

  try {
    header = JSON.parse(base64UrlDecode(encodedHeader)) as QrTokenHeader
    payload = JSON.parse(base64UrlDecode(encodedPayload)) as SessionQrPayload
  } catch {
    throw new QrTokenMalformedError('Failed to parse token segments')
  }

  if (header.alg !== 'HS256' || header.typ !== 'STUVIN_SESSION_QR' || !header.ver) {
    throw new QrTokenMalformedError('Invalid header metadata')
  }

  const secretKey = keyResolver(header.ver)
  if (!secretKey) {
    throw new QrTokenUnknownKeyVersionError(header.ver)
  }

  const message = `${encodedHeader}.${encodedPayload}`
  const expectedSignature = createHmacSha256(message, secretKey)
  const actualSignature = Buffer.from(
    encodedSignature.replace(/-/g, '+').replace(/_/g, '/'),
    'base64',
  )

  if (
    expectedSignature.length !== actualSignature.length ||
    !crypto.timingSafeEqual(expectedSignature, actualSignature)
  ) {
    throw new QrTokenInvalidSignatureError('Signature does not match expected cryptographic hash')
  }

  // Validate expiry
  const now = Date.now()
  const clockSkew = options.allowedClockSkewMs ?? 5000 // 5s clock skew tolerance
  if (now > payload.expiresAt + clockSkew) {
    throw new QrTokenExpiredError(`QR token expired at ${new Date(payload.expiresAt).toISOString()}`)
  }

  if (payload.issuedAt > now + clockSkew) {
    throw new QrTokenMalformedError('QR token issued in future')
  }

  return payload
}

export interface MemberCheckInQrPayload {
  organizationId: string
  customerId: string
  studentId?: string | null
  purpose: 'MEMBER_CHECK_IN'
  jti: string
  issuedAt: number // Unix epoch ms
  expiresAt: number // Unix epoch ms
  nonce: string
}

export function signMemberCheckInQrToken(
  params: {
    organizationId: string
    customerId: string
    studentId?: string | null
  },
  secretKey: string,
  options: SignSessionQrOptions = {},
): { token: string; expiresAt: Date; nonce: string; payload: MemberCheckInQrPayload } {
  const keyVersion = options.keyVersion ?? 'v1'
  const ttlSeconds = options.ttlSeconds ?? 90 // Default 90 seconds lifetime (30-90s window)
  const now = Date.now()
  const expiresAtMs = now + ttlSeconds * 1000
  const nonce = crypto.randomBytes(16).toString('hex')
  const jti = `jti_qr_${crypto.randomUUID()}`

  const header: { alg: 'HS256'; ver: string; typ: 'STUVIN_MEMBER_QR' } = {
    alg: 'HS256',
    ver: keyVersion,
    typ: 'STUVIN_MEMBER_QR',
  }

  const payload: MemberCheckInQrPayload = {
    organizationId: params.organizationId,
    customerId: params.customerId,
    studentId: params.studentId || null,
    purpose: 'MEMBER_CHECK_IN',
    jti,
    issuedAt: now,
    expiresAt: expiresAtMs,
    nonce,
  }

  const encodedHeader = base64UrlEncode(JSON.stringify(header))
  const encodedPayload = base64UrlEncode(JSON.stringify(payload))
  const message = `${encodedHeader}.${encodedPayload}`

  const signature = createHmacSha256(message, secretKey)
  const encodedSignature = base64UrlEncode(signature)

  const token = `${message}.${encodedSignature}`

  return {
    token,
    expiresAt: new Date(expiresAtMs),
    nonce,
    payload,
  }
}

export interface VerifyMemberCheckInOptions {
  allowedClockSkewMs?: number
  expectedOrganizationId?: string
  consumedJtis?: Set<string>
}

export function verifyMemberCheckInQrToken(
  token: string,
  keyResolver: (keyVersion: string) => string | null,
  options: VerifyMemberCheckInOptions = {},
): MemberCheckInQrPayload {
  if (!token || typeof token !== 'string') {
    throw new QrTokenMalformedError('Token must be a non-empty string')
  }

  const parts = token.split('.')
  if (parts.length !== 3) {
    throw new QrTokenMalformedError('Token must have 3 segments (header.payload.signature)')
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts as [string, string, string]

  let header: { alg: string; ver: string; typ: string }
  let payload: MemberCheckInQrPayload

  try {
    header = JSON.parse(base64UrlDecode(encodedHeader))
    payload = JSON.parse(base64UrlDecode(encodedPayload))
  } catch {
    throw new QrTokenMalformedError('Failed to parse token segments')
  }

  if (header.alg !== 'HS256' || header.typ !== 'STUVIN_MEMBER_QR' || !header.ver) {
    throw new QrTokenMalformedError('Invalid header metadata')
  }

  const secretKey = keyResolver(header.ver)
  if (!secretKey) {
    throw new QrTokenUnknownKeyVersionError(header.ver)
  }

  const message = `${encodedHeader}.${encodedPayload}`
  const expectedSignature = createHmacSha256(message, secretKey)
  const actualSignature = Buffer.from(
    encodedSignature.replace(/-/g, '+').replace(/_/g, '/'),
    'base64',
  )

  if (
    expectedSignature.length !== actualSignature.length ||
    !crypto.timingSafeEqual(expectedSignature, actualSignature)
  ) {
    throw new QrTokenInvalidSignatureError('Signature does not match expected cryptographic hash')
  }

  // Purpose claim enforcement
  if (payload.purpose !== 'MEMBER_CHECK_IN') {
    throw new QrTokenPurposeMismatchError(`Unexpected QR token purpose: ${payload.purpose}`)
  }

  // Organization scope check
  if (options.expectedOrganizationId && payload.organizationId !== options.expectedOrganizationId) {
    throw new QrTokenOrganizationMismatchError(
      `Token organization ${payload.organizationId} does not match expected organization ${options.expectedOrganizationId}`,
    )
  }

  // Replay check
  if (options.consumedJtis && payload.jti && options.consumedJtis.has(payload.jti)) {
    throw new QrTokenReplayError(`QR token ${payload.jti} has already been consumed`)
  }

  const now = Date.now()
  const clockSkew = options.allowedClockSkewMs ?? 5000
  if (now > payload.expiresAt + clockSkew) {
    throw new QrTokenExpiredError(`Member QR token expired at ${new Date(payload.expiresAt).toISOString()}`)
  }

  if (payload.issuedAt > now + clockSkew) {
    throw new QrTokenMalformedError('Member QR token issued in future')
  }

  return payload
}
