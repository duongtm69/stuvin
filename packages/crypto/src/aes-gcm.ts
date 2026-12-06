/**
 * aes-gcm.ts — AES-256-GCM encrypt/decrypt using Node.js built-in crypto
 *
 * Key requirements:
 * - PAYMENT_ENCRYPTION_KEY env var: Base64 of exactly 32 bytes
 * - Validated at startup — fail fast if missing or wrong length
 *
 * Security properties:
 * - Random 12-byte IV per encryption (never reuse IV with same key)
 * - 16-byte GCM auth tag — tamper detection
 * - AAD (Additional Authenticated Data) binds ciphertext to context
 *   Format: `{organizationId}|{providerAccountId}|{provider}`
 *   Prevents a ciphertext from being transplanted to a different org/account
 *
 * Never logs plaintext or key material.
 */

import crypto from 'node:crypto'
import type { EncryptedEnvelope } from './envelope.ts'
import { serializeEnvelope, deserializeEnvelope } from './envelope.ts'

const ALGORITHM = 'aes-256-gcm' as const
const IV_BYTES = 12

/**
 * parseEncryptionKey — parse and validate the base64-encoded 32-byte key.
 * Call this at app startup; throw if invalid so the app refuses to start.
 */
export function parseEncryptionKey(keyStr: string): Buffer {
  if (!keyStr || typeof keyStr !== 'string') {
    throw new Error('Encryption key must be a non-empty string')
  }
  // Support 64-character hex encoding (32 bytes)
  if (/^[0-9a-fA-F]{64}$/.test(keyStr)) {
    return Buffer.from(keyStr, 'hex')
  }
  const key = Buffer.from(keyStr, 'base64')
  if (key.length !== 32) {
    throw new Error(
      `PAYMENT_ENCRYPTION_KEY must be Base64 or Hex of exactly 32 bytes (got ${key.length} bytes). ` +
      'Generate with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"',
    )
  }
  return key
}

export interface CryptoContext {
  organizationId: string
  providerAccountId: string
  provider: string           // 'SEPAY'
}

function buildAad(ctx: CryptoContext): Buffer {
  return Buffer.from(`${ctx.organizationId}|${ctx.providerAccountId}|${ctx.provider}`, 'utf8')
}

/**
 * encrypt — encrypt a plaintext string, return a serialized versioned envelope.
 * keyId is an opaque label for the key (VD: "v1", "2026-08") — for rotation tracking.
 */
export function encrypt(
  plaintext: string,
  key: Buffer,
  keyId: string,
  ctx: CryptoContext,
): string {
  const iv = crypto.randomBytes(IV_BYTES)
  const aad = buildAad(ctx)
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv)
  cipher.setAAD(aad)

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()

  const envelope: EncryptedEnvelope = {
    version: 1,
    keyId,
    algorithm: 'AES-256-GCM',
    iv: iv.toString('base64url'),
    ciphertext: encrypted.toString('base64url'),
    authTag: authTag.toString('base64url'),
  }

  return serializeEnvelope(envelope)
}

/**
 * decrypt — decrypt a serialized envelope, return the plaintext string.
 * Throws if signature is wrong, AAD doesn't match, or envelope is malformed.
 */
export function decrypt(
  serializedEnvelope: string,
  key: Buffer,
  ctx: CryptoContext,
): string {
  const envelope = deserializeEnvelope(serializedEnvelope)
  const iv = Buffer.from(envelope.iv, 'base64url')
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64url')
  const authTag = Buffer.from(envelope.authTag, 'base64url')
  const aad = buildAad(ctx)

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv)
  decipher.setAAD(aad)
  decipher.setAuthTag(authTag)

  try {
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()])
    return decrypted.toString('utf8')
  } catch {
    // Do NOT log key or plaintext
    throw new Error('Decryption failed: authentication tag mismatch or corrupted ciphertext')
  }
}
