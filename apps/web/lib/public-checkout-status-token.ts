import { createHmac, timingSafeEqual } from 'node:crypto'

const PURPOSE = 'PUBLIC_CLASS_PAYMENT_STATUS', TTL_SECONDS = 7200
export class CheckoutStatusConfigurationError extends Error {}
export interface CheckoutStatusClaims {
  v: 1
  purpose: typeof PURPOSE
  organizationId: string
  customerProfileId: string
  invoiceId: string
  classSessionId: string
  issuedAt: number
  expiresAt: number
}
export function checkoutStatusSigningKey() {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret || Buffer.byteLength(secret) < 32) throw new CheckoutStatusConfigurationError('Checkout status unavailable')
  return createHmac('sha256', secret).update('STUVIN:public-checkout-status:v1').digest()
}
export function signCheckoutStatus(input: Pick<CheckoutStatusClaims, 'organizationId' | 'customerProfileId' | 'invoiceId' | 'classSessionId'>, key: Buffer, now = Date.now()) {
  const issuedAt = Math.floor(now / 1000), expiresAt = issuedAt + TTL_SECONDS
  const claims: CheckoutStatusClaims = { v: 1, purpose: PURPOSE, ...input, issuedAt, expiresAt }
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return { token: payload + '.' + createHmac('sha256', key).update(payload).digest('base64url'), expiresAt: new Date(expiresAt * 1000).toISOString() }
}
export function verifyCheckoutStatus(token: unknown, key: Buffer, now = Date.now()): CheckoutStatusClaims | null {
  if (typeof token !== 'string' || token.length > 4096 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) return null
  const [payload, signature] = token.split('.') as [string, string]
  const expected = createHmac('sha256', key).update(payload).digest(), actual = Buffer.from(signature, 'base64url')
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) return null
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as CheckoutStatusClaims
    const seconds = Math.floor(now / 1000)
    if (claims.v !== 1 || claims.purpose !== PURPOSE || !Number.isSafeInteger(claims.issuedAt) || !Number.isSafeInteger(claims.expiresAt)
      || claims.issuedAt > seconds + 30 || claims.expiresAt <= seconds || claims.expiresAt <= claims.issuedAt || claims.expiresAt - claims.issuedAt > TTL_SECONDS
      || ![claims.organizationId, claims.customerProfileId, claims.invoiceId, claims.classSessionId].every(value => typeof value === 'string' && value.length > 0 && value.length <= 255)) return null
    return claims
  } catch { return null }
}
