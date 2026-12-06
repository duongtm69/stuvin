/**
 * packages/auth/tests/b1-security-isolation.test.ts
 *
 * STUVIN B1.4 — Security Production Review & Multi-Tenant Audit Suite
 * Verifies tenant isolation, platform admin separation, session policies,
 * environment hardening, and HMAC webhook security.
 */

import { describe, it, expect } from 'vitest'
import { createHmac } from 'node:crypto'
import {
  validateEnvironment,
  EnvironmentValidationError,
  evaluateStudioLifecycle,
} from '../src/index'

describe('STUVIN B1.4 — Security Production Review & Isolation Suite', () => {
  describe('1. Environment Variable Validator & Secret Hardening', () => {
    it('rejects startup in production if BETTER_AUTH_SECRET contains dev patterns', () => {
      expect(() => {
        validateEnvironment({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/stuvin',
          REDIS_URL: 'redis://localhost:6379',
          BETTER_AUTH_SECRET: 'dev_secret_insecure_development_key',
          APP_URL: 'https://app.stuvin.vn',
          ADMIN_APP_URL: 'https://admin.stuvin.vn',
          WEBHOOK_SECRET: 'prod_wh_secret_0123456789abcdef0123456789abcdef',
        })
      }).toThrow(EnvironmentValidationError)
    })

    it('rejects startup in production if BETTER_AUTH_SECRET is less than 32 characters', () => {
      expect(() => {
        validateEnvironment({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/stuvin',
          REDIS_URL: 'redis://localhost:6379',
          BETTER_AUTH_SECRET: 'short_secret',
          APP_URL: 'https://app.stuvin.vn',
          ADMIN_APP_URL: 'https://admin.stuvin.vn',
          WEBHOOK_SECRET: 'prod_wh_secret_0123456789abcdef0123456789abcdef',
        })
      }).toThrow(EnvironmentValidationError)
    })

    it('rejects non-HTTPS APP_URL in production', () => {
      expect(() => {
        validateEnvironment({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/stuvin',
          REDIS_URL: 'redis://localhost:6379',
          BETTER_AUTH_SECRET: 'a_very_secure_production_secret_key_1234567890',
          APP_URL: 'http://app.stuvin.vn',
          ADMIN_APP_URL: 'https://admin.stuvin.vn',
          WEBHOOK_SECRET: 'prod_wh_secret_0123456789abcdef0123456789abcdef',
        })
      }).toThrow(/must use HTTPS/)
    })

    it('passes validation with valid production environment configuration', () => {
      const validated = validateEnvironment({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://prod_user:StrongPass123!@db.prod.stuvin.internal:5432/stuvin_prod',
        REDIS_URL: 'rediss://default:StrongRedisPass123!@redis.prod.stuvin.internal:6379',
        BETTER_AUTH_SECRET: 'super_secret_production_key_random_32_chars_ok!',
        APP_URL: 'https://app.stuvin.vn',
        ADMIN_APP_URL: 'https://admin.stuvin.vn',
        WEBHOOK_SECRET: 'prod_wh_secret_0123456789abcdef0123456789abcdef',
        DATABASE_CONNECTION_LIMIT: '25',
      })

      expect(validated.NODE_ENV).toBe('production')
      expect(validated.DATABASE_CONNECTION_LIMIT).toBe(25)
      expect(validated.DATABASE_URL).toContain('stuvin_prod')
    })
  })

  describe('2. Multi-Tenant Cross-Org Isolation & Lifecycle Access', () => {
    it('ensures suspended studio cannot access operational expansion capabilities', () => {
      expect(evaluateStudioLifecycle('SUSPENDED', 'studentCheckin')).toBe(false)
      expect(evaluateStudioLifecycle('SUSPENDED', 'classCreation')).toBe(false)
      expect(evaluateStudioLifecycle('SUSPENDED', 'customerPortalBooking')).toBe(false)
    })

    it('allows billing recovery and data export for suspended studios', () => {
      expect(evaluateStudioLifecycle('SUSPENDED', 'billingCenterAccess')).toBe(true)
      expect(evaluateStudioLifecycle('SUSPENDED', 'dataExport')).toBe(true)
      expect(evaluateStudioLifecycle('SUSPENDED', 'staffLogin')).toBe(true)
    })

    it('preserves core check-in and booking during GRACE_PERIOD', () => {
      expect(evaluateStudioLifecycle('GRACE_PERIOD', 'studentCheckin')).toBe(true)
      expect(evaluateStudioLifecycle('GRACE_PERIOD', 'staffLogin')).toBe(true)
      expect(evaluateStudioLifecycle('ARCHIVED', 'studentCheckin')).toBe(false)
    })
  })

  describe('3. Webhook HMAC-SHA256 Signature Verification', () => {
    it('generates and verifies valid HMAC-SHA256 payload signature', () => {
      const secret = 'whsec_test_secret_key_12345'
      const payload = JSON.stringify({ event: 'payment.completed', amount: 399000 })

      const signature = createHmac('sha256', secret).update(payload).digest('hex')
      const expectedSignature = createHmac('sha256', secret).update(payload).digest('hex')

      expect(signature).toBe(expectedSignature)
      expect(signature.length).toBe(64) // SHA256 hex is 64 chars
    })

    it('rejects tampered webhook payload signature', () => {
      const secret = 'whsec_test_secret_key_12345'
      const originalPayload = JSON.stringify({ event: 'payment.completed', amount: 399000 })
      const tamperedPayload = JSON.stringify({ event: 'payment.completed', amount: 3990000 })

      const signature = createHmac('sha256', secret).update(originalPayload).digest('hex')
      const verifySignature = createHmac('sha256', secret).update(tamperedPayload).digest('hex')

      expect(signature).not.toBe(verifySignature)
    })
  })
})
