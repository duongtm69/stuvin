/**
 * envelope.ts — Versioned encryption envelope format
 *
 * Encrypted secrets are stored as JSON envelopes (not raw bytes).
 * This allows key rotation: check `version`/`keyId` before decrypting.
 *
 * AAD (Additional Authenticated Data) ties the ciphertext to its context:
 * Decrypting with wrong AAD fails authentication — prevents cross-tenant reuse.
 */

export interface EncryptedEnvelope {
  readonly version: 1
  readonly keyId: string      // identifies which key encrypted this (for rotation)
  readonly algorithm: 'AES-256-GCM'
  readonly iv: string         // base64url, 12 bytes
  readonly ciphertext: string // base64url
  readonly authTag: string    // base64url, 16 bytes
}

export function serializeEnvelope(env: EncryptedEnvelope): string {
  return JSON.stringify(env)
}

export function deserializeEnvelope(raw: string): EncryptedEnvelope {
  const parsed: unknown = JSON.parse(raw)
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    (parsed as EncryptedEnvelope).version !== 1 ||
    (parsed as EncryptedEnvelope).algorithm !== 'AES-256-GCM'
  ) {
    throw new Error('Invalid or unsupported envelope format')
  }
  return parsed as EncryptedEnvelope
}
