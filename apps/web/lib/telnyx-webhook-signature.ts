import { createPublicKey, verify } from 'node:crypto'

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')
const MAX_AGE_SECONDS = 300

export function isTelnyxPublicKey(
  value: string | null | undefined,
): value is string {
  if (!value || !/^[A-Za-z0-9+/]{43}=$/.test(value)) return false
  return Buffer.from(value, 'base64').length === 32
}

export function verifyTelnyxWebhookSignature(params: {
  rawBody: string
  signature: string | null
  timestamp: string | null
  publicKey: string | null | undefined
  now?: number
}): boolean {
  const { rawBody, signature, timestamp, publicKey, now = Date.now() } = params
  if (!isTelnyxPublicKey(publicKey) || !signature || !timestamp) return false
  if (!/^\d{10}$/.test(timestamp) || !/^[A-Za-z0-9+/]{86}==$/.test(signature))
    return false

  const signedAt = Number(timestamp)
  if (Math.abs(Math.floor(now / 1000) - signedAt) > MAX_AGE_SECONDS)
    return false

  try {
    const key = createPublicKey({
      key: Buffer.concat([
        ED25519_SPKI_PREFIX,
        Buffer.from(publicKey, 'base64'),
      ]),
      format: 'der',
      type: 'spki',
    })
    return verify(
      null,
      Buffer.from(`${timestamp}|${rawBody}`, 'utf8'),
      key,
      Buffer.from(signature, 'base64'),
    )
  } catch {
    return false
  }
}
