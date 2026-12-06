import { describe, it, expect } from 'vitest'
import {
  signSessionQrToken,
  verifySessionQrToken,
  QrTokenExpiredError,
  QrTokenInvalidSignatureError,
  QrTokenMalformedError,
  QrTokenUnknownKeyVersionError,
} from '../src/qr.ts'

describe('QR Attendance Contract — Cryptographic Token Verification', () => {
  const secretV1 = 'key_secret_v1_very_secure_random_string_32b'
  const secretV2 = 'key_secret_v2_rotated_secret_string_32b'

  const keyResolver = (version: string): string | null => {
    if (version === 'v1') return secretV1
    if (version === 'v2') return secretV2
    return null
  }

  const sampleParams = {
    organizationId: 'org_studio1',
    classSessionId: 'sess_101',
    locationId: 'loc_d1',
    sessionVersion: 1,
  }

  it('signs and verifies a valid session QR token', () => {
    const { token, expiresAt, nonce, payload } = signSessionQrToken(sampleParams, secretV1, {
      keyVersion: 'v1',
      ttlSeconds: 60,
    })

    expect(token).toBeTypeOf('string')
    expect(token.split('.')).toHaveLength(3)
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now())
    expect(nonce).toBeTypeOf('string')
    expect(payload.organizationId).toBe('org_studio1')

    const verified = verifySessionQrToken(token, keyResolver)
    expect(verified.organizationId).toBe('org_studio1')
    expect(verified.classSessionId).toBe('sess_101')
    expect(verified.locationId).toBe('loc_d1')
    expect(verified.sessionVersion).toBe(1)
    expect(verified.nonce).toBe(nonce)
  })

  it('P0-11: rejects expired QR token', async () => {
    // Generate token with 0 TTL
    const { token } = signSessionQrToken(sampleParams, secretV1, {
      keyVersion: 'v1',
      ttlSeconds: -10, // already expired
    })

    expect(() => verifySessionQrToken(token, keyResolver, { allowedClockSkewMs: 0 })).toThrow(
      QrTokenExpiredError,
    )
  })

  it('P0-12: rejects tampered QR token payload or signature', () => {
    const { token } = signSessionQrToken(sampleParams, secretV1, {
      keyVersion: 'v1',
      ttlSeconds: 60,
    })

    const [header, payload, signature] = token.split('.')

    // Tamper payload (change organizationId)
    const decodedPayload = JSON.parse(Buffer.from(payload as string, 'base64').toString('utf8'))
    decodedPayload.organizationId = 'org_hacked_tenant'
    const tamperedPayload = Buffer.from(JSON.stringify(decodedPayload)).toString('base64url')

    const tamperedToken = `${header}.${tamperedPayload}.${signature}`

    expect(() => verifySessionQrToken(tamperedToken, keyResolver)).toThrow(
      QrTokenInvalidSignatureError,
    )

    // Tamper signature
    const badSigToken = `${header}.${payload}.${signature}abc`
    expect(() => verifySessionQrToken(badSigToken, keyResolver)).toThrow(
      QrTokenInvalidSignatureError,
    )
  })

  it('P0-25: asserts QR payload contains zero student or customer PII', () => {
    const { payload } = signSessionQrToken(sampleParams, secretV1)
    const rawJson = JSON.stringify(payload).toLowerCase()

    expect(rawJson).not.toContain('student')
    expect(rawJson).not.toContain('customer')
    expect(rawJson).not.toContain('email')
    expect(rawJson).not.toContain('name')
    expect(rawJson).not.toContain('phone')
    expect(rawJson).not.toContain('token')
  })

  it('P0-26: key rotation accepts bounded current and previous key versions', () => {
    // Token signed with v1
    const tokenV1 = signSessionQrToken(sampleParams, secretV1, { keyVersion: 'v1' }).token
    // Token signed with rotated v2
    const tokenV2 = signSessionQrToken(sampleParams, secretV2, { keyVersion: 'v2' }).token

    // Both resolve correctly through multi-version keyResolver
    expect(verifySessionQrToken(tokenV1, keyResolver).organizationId).toBe('org_studio1')
    expect(verifySessionQrToken(tokenV2, keyResolver).organizationId).toBe('org_studio1')

    // Unknown key version is rejected
    const tokenV99 = signSessionQrToken(sampleParams, secretV1, { keyVersion: 'v99' }).token
    expect(() => verifySessionQrToken(tokenV99, keyResolver)).toThrow(
      QrTokenUnknownKeyVersionError,
    )
  })

  it('rejects malformed token strings', () => {
    expect(() => verifySessionQrToken('', keyResolver)).toThrow(QrTokenMalformedError)
    expect(() => verifySessionQrToken('invalid.jwt', keyResolver)).toThrow(QrTokenMalformedError)
    expect(() => verifySessionQrToken('a.b.c.d', keyResolver)).toThrow(QrTokenMalformedError)
  })
})
