/**
 * aes-gcm.test.ts — Security tests for AES-256-GCM encryption
 *
 * Covers:
 * a. Encrypt/decrypt round-trip
 * b. Same plaintext encrypted twice → different ciphertext/IV (randomized IV)
 * c. Tampered ciphertext or authTag → decrypt throws
 * d. Wrong AAD (organizationId / providerAccountId) → decrypt throws (cross-tenant)
 * e. Wrong key → decrypt throws
 * f. Key not exactly 32 bytes → parseEncryptionKey throws at startup
 *
 * SECURITY: never log plaintext, key, or decrypted secret in test output.
 */

import { describe, it, expect, beforeAll } from 'vitest'
import { encrypt, decrypt, parseEncryptionKey } from '../src/index.ts'
import type { CryptoContext } from '../src/index.ts'

// Test key — 32 bytes, base64-encoded, NEVER use a real key here
const TEST_KEY_B64 = Buffer.from('a'.repeat(32)).toString('base64')
const KEY_ID = 'test-v1'

let testKey: Buffer

beforeAll(() => {
  testKey = parseEncryptionKey(TEST_KEY_B64)
})

const AAD: CryptoContext = {
  organizationId: 'org_test_001',
  providerAccountId: 'acct_test_001',
  provider: 'SEPAY',
}

describe('AES-256-GCM Security Tests', () => {
  // ---------------------------------------------------------------------------
  // a. Round-trip
  // ---------------------------------------------------------------------------
  it('a. round-trip: decrypt(encrypt(plaintext)) === plaintext', () => {
    const plaintext = 'super-secret-hmac-key-from-sepay'
    const envelope = encrypt(plaintext, testKey, KEY_ID, AAD)
    const recovered = decrypt(envelope, testKey, AAD)
    expect(recovered).toBe(plaintext)
  })

  // ---------------------------------------------------------------------------
  // b. Randomized IV — same plaintext → different ciphertext each time
  // ---------------------------------------------------------------------------
  it('b. same plaintext produces different IV and ciphertext each time', () => {
    const plaintext = 'same-plaintext-secret'
    const e1 = encrypt(plaintext, testKey, KEY_ID, AAD)
    const e2 = encrypt(plaintext, testKey, KEY_ID, AAD)

    const p1 = JSON.parse(e1) as { iv: string; ciphertext: string }
    const p2 = JSON.parse(e2) as { iv: string; ciphertext: string }

    expect(p1.iv).not.toBe(p2.iv)
    expect(p1.ciphertext).not.toBe(p2.ciphertext)

    // Both still decrypt correctly
    expect(decrypt(e1, testKey, AAD)).toBe(plaintext)
    expect(decrypt(e2, testKey, AAD)).toBe(plaintext)
  })

  // ---------------------------------------------------------------------------
  // c. Tampered ciphertext → auth tag mismatch
  // ---------------------------------------------------------------------------
  it('c1. tampered ciphertext causes decrypt to throw', () => {
    const envelope = encrypt('legitimate-secret', testKey, KEY_ID, AAD)
    const parsed = JSON.parse(envelope) as { ciphertext: string }
    const chars = parsed.ciphertext.split('')
    // Flip one character (base64url uses A-Z a-z 0-9 - _)
    chars[0] = chars[0] === 'A' ? 'B' : 'A'
    const tampered = JSON.stringify({ ...parsed, ciphertext: chars.join('') })
    expect(() => decrypt(tampered, testKey, AAD)).toThrow()
  })

  it('c2. tampered authTag causes decrypt to throw', () => {
    const envelope = encrypt('another-secret', testKey, KEY_ID, AAD)
    const parsed = JSON.parse(envelope) as { authTag: string }
    const chars = parsed.authTag.split('')
    chars[0] = chars[0] === 'A' ? 'B' : 'A'
    const tampered = JSON.stringify({ ...parsed, authTag: chars.join('') })
    expect(() => decrypt(tampered, testKey, AAD)).toThrow()
  })

  // ---------------------------------------------------------------------------
  // d. Wrong AAD (cross-tenant protection)
  // ---------------------------------------------------------------------------
  it('d1. wrong organizationId in AAD causes decrypt to throw', () => {
    const envelope = encrypt('secret', testKey, KEY_ID, AAD)
    expect(() => decrypt(envelope, testKey, { ...AAD, organizationId: 'org_WRONG' })).toThrow()
  })

  it('d2. wrong providerAccountId in AAD causes decrypt to throw', () => {
    const envelope = encrypt('secret', testKey, KEY_ID, AAD)
    expect(() => decrypt(envelope, testKey, { ...AAD, providerAccountId: 'acct_WRONG' })).toThrow()
  })

  it('d3. cross-tenant: org_A ciphertext cannot be decrypted with org_B context', () => {
    const aadA: CryptoContext = { organizationId: 'org_A', providerAccountId: 'acct_001', provider: 'SEPAY' }
    const aadB: CryptoContext = { organizationId: 'org_B', providerAccountId: 'acct_002', provider: 'SEPAY' }
    const envelopeA = encrypt('org-a-secret', testKey, KEY_ID, aadA)
    expect(() => decrypt(envelopeA, testKey, aadB)).toThrow()
  })

  // ---------------------------------------------------------------------------
  // e. Wrong key → decrypt throws
  // ---------------------------------------------------------------------------
  it('e. wrong encryption key causes decrypt to throw', () => {
    const envelope = encrypt('secret', testKey, KEY_ID, AAD)
    const wrongKey = parseEncryptionKey(Buffer.from('b'.repeat(32)).toString('base64'))
    expect(() => decrypt(envelope, wrongKey, AAD)).toThrow()
  })

  // ---------------------------------------------------------------------------
  // f. Key validation at startup — parseEncryptionKey
  // ---------------------------------------------------------------------------
  it('f1. key shorter than 32 bytes throws during parseEncryptionKey', () => {
    const shortKey = Buffer.from('short-key').toString('base64') // 9 bytes
    expect(() => parseEncryptionKey(shortKey)).toThrow(/32 bytes/)
  })

  it('f2. key longer than 32 bytes throws during parseEncryptionKey', () => {
    const longKey = Buffer.from('a'.repeat(64)).toString('base64') // 64 bytes
    expect(() => parseEncryptionKey(longKey)).toThrow(/32 bytes/)
  })

  it('f3. empty string throws during parseEncryptionKey', () => {
    expect(() => parseEncryptionKey('')).toThrow()
  })

  it('f4. valid 32-byte key does not throw', () => {
    expect(() => parseEncryptionKey(TEST_KEY_B64)).not.toThrow()
  })

  it('f5. valid 64-character hex key parses to 32 bytes', () => {
    const hexKey = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f'
    const parsed = parseEncryptionKey(hexKey)
    expect(parsed.length).toBe(32)
  })
})
