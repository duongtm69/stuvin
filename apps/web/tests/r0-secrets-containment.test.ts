/**
 * apps/web/tests/r0-secrets-containment.test.ts
 *
 * GAP-015 Secret Fallbacks Removal & Fail-Closed Suite
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createMediaStorageAdapter, StorageConfigurationError } from '@stuvin/media'
import { createFinanceService } from '../lib/service-factory'
import { createSignedImpersonationToken } from '@stuvin/auth'

describe('R0-2 Insecure Secret Fallbacks Containment Suite', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    process.env = { ...originalEnv }
  })

  afterEach(() => {
    process.env = { ...originalEnv }
  })

  it('1. Media storage: throws StorageConfigurationError if MEDIA_SIGNING_SECRET is missing in production', () => {
    ;(process.env as any).NODE_ENV = 'production'
    process.env.STORAGE_R2_BUCKET_NAME = 'test-bucket'
    process.env.STORAGE_R2_ACCESS_KEY_ID = 'test-key'
    process.env.STORAGE_R2_SECRET_ACCESS_KEY = 'test-secret'
    delete process.env.MEDIA_SIGNING_SECRET

    expect(() => createMediaStorageAdapter()).toThrow(StorageConfigurationError)
    expect(() => createMediaStorageAdapter()).toThrow(/MEDIA_SIGNING_SECRET/)
  })

  it('2. Finance service: throws Error if PAYMENT_ENCRYPTION_KEY is missing in production', () => {
    ;(process.env as any).NODE_ENV = 'production'
    delete process.env.PAYMENT_ENCRYPTION_KEY

    expect(() => createFinanceService('test-org')).toThrow(/PAYMENT_ENCRYPTION_KEY is required in production/)
  })

  it('3. Impersonation token signing: throws Error if secret is empty or missing', () => {
    ;(process.env as any).NODE_ENV = 'production'
    delete process.env.IMPERSONATE_SECRET

    expect(() =>
      createSignedImpersonationToken(
        {
          sessionId: 's1',
          actorId: 'a1',
          targetOrgId: 'o1',
          mode: 'OBSERVE',
          issuedAt: Date.now(),
          expiresAt: Date.now() + 60000,
        },
        '',
      ),
    ).toThrow(/IMPERSONATE_SECRET is required/)
  })
})
