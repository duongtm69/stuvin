/**
 * packages/auth/src/env-validator.ts
 *
 * STUVIN B1.1 — Production Environment Variable Validator & Infrastructure Hardening
 * Ensures fail-fast startup behavior if critical secrets or production variables are missing or insecure.
 */

export interface ValidatedEnvironment {
  NODE_ENV: 'development' | 'test' | 'staging' | 'production'
  DATABASE_URL: string
  REDIS_URL: string
  BETTER_AUTH_SECRET: string
  APP_URL: string
  ADMIN_APP_URL: string
  WEBHOOK_SECRET: string
  ADMIN_2FA_SECRET?: string | undefined
  SEPAY_API_KEY?: string | undefined
  SEPAY_WEBHOOK_SECRET?: string | undefined
  VIETQR_CLIENT_ID?: string | undefined
  VIETQR_API_KEY?: string | undefined
  RESEND_API_KEY?: string | undefined
  ZALO_APP_ID?: string | undefined
  ZALO_SECRET_KEY?: string | undefined
  DATABASE_CONNECTION_LIMIT: number
  REDIS_MAX_MEMORY_POLICY: string
}

export class EnvironmentValidationError extends Error {
  constructor(public errors: string[]) {
    super(`[FATAL] Environment Variable Validation Failed:\n${errors.map((e) => `  - ${e}`).join('\n')}`)
    this.name = 'EnvironmentValidationError'
  }
}

/**
 * Validates process environment variables.
 * In production or staging, throws EnvironmentValidationError if any requirement is violated.
 */
export function validateEnvironment(
  rawEnv: Record<string, string | undefined> = process.env,
): ValidatedEnvironment {
  const errors: string[] = []

  const nodeEnv = (rawEnv.NODE_ENV || 'development') as ValidatedEnvironment['NODE_ENV']
  const isProd = nodeEnv === 'production' || nodeEnv === 'staging'

  // 1. DATABASE_URL validation
  const databaseUrl = rawEnv.DATABASE_URL
  if (!databaseUrl) {
    errors.push('DATABASE_URL is required.')
  } else if (!databaseUrl.startsWith('postgresql://') && !databaseUrl.startsWith('postgres://')) {
    errors.push('DATABASE_URL must be a valid PostgreSQL connection string.')
  }

  // 2. REDIS_URL validation
  const redisUrl = rawEnv.REDIS_URL
  if (!redisUrl) {
    if (isProd) {
      errors.push('REDIS_URL is required in production/staging environments.')
    }
  } else if (!redisUrl.startsWith('redis://') && !redisUrl.startsWith('rediss://')) {
    errors.push('REDIS_URL must be a valid Redis connection string (redis:// or rediss://).')
  }

  // 3. BETTER_AUTH_SECRET validation
  const authSecret = rawEnv.BETTER_AUTH_SECRET
  if (!authSecret) {
    errors.push('BETTER_AUTH_SECRET is required.')
  } else if (isProd && authSecret.length < 32) {
    errors.push('BETTER_AUTH_SECRET must be at least 32 characters long in production/staging.')
  } else if (
    isProd &&
    (authSecret.toLowerCase().includes('dev_') ||
      authSecret.toLowerCase().includes('test_') ||
      authSecret.toLowerCase().includes('development') ||
      authSecret.toLowerCase().includes('change_me') ||
      authSecret === '12345678901234567890123456789012')
  ) {
    errors.push('BETTER_AUTH_SECRET contains insecure development patterns.')
  }

  // 4. WEBHOOK_SECRET validation
  const webhookSecret = rawEnv.WEBHOOK_SECRET
  if (!webhookSecret) {
    if (isProd) {
      errors.push('WEBHOOK_SECRET is required in production/staging for HMAC payload signing.')
    }
  }

  // 5. APP_URL & ADMIN_APP_URL validation
  const appUrl = rawEnv.APP_URL || rawEnv.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
  const adminAppUrl = rawEnv.ADMIN_APP_URL || 'http://localhost:4001'

  if (isProd) {
    if (!appUrl.startsWith('https://')) {
      errors.push(`APP_URL (${appUrl}) must use HTTPS in production/staging.`)
    }
    if (!adminAppUrl.startsWith('https://')) {
      errors.push(`ADMIN_APP_URL (${adminAppUrl}) must use HTTPS in production/staging.`)
    }
  }

  // 6. DB Connection Limit
  const connectionLimitStr = rawEnv.DATABASE_CONNECTION_LIMIT || '20'
  const connectionLimit = parseInt(connectionLimitStr, 10)
  if (isNaN(connectionLimit) || connectionLimit < 1) {
    errors.push('DATABASE_CONNECTION_LIMIT must be a positive integer.')
  }

  if (errors.length > 0) {
    throw new EnvironmentValidationError(errors)
  }

  return {
    NODE_ENV: nodeEnv,
    DATABASE_URL: databaseUrl!,
    REDIS_URL: redisUrl || 'redis://localhost:6379',
    BETTER_AUTH_SECRET: authSecret!,
    APP_URL: appUrl,
    ADMIN_APP_URL: adminAppUrl,
    WEBHOOK_SECRET: webhookSecret || 'dev_wh_secret_default_change_in_prod',
    ADMIN_2FA_SECRET: rawEnv.ADMIN_2FA_SECRET,
    SEPAY_API_KEY: rawEnv.SEPAY_API_KEY,
    SEPAY_WEBHOOK_SECRET: rawEnv.SEPAY_WEBHOOK_SECRET,
    VIETQR_CLIENT_ID: rawEnv.VIETQR_CLIENT_ID,
    VIETQR_API_KEY: rawEnv.VIETQR_API_KEY,
    RESEND_API_KEY: rawEnv.RESEND_API_KEY,
    ZALO_APP_ID: rawEnv.ZALO_APP_ID,
    ZALO_SECRET_KEY: rawEnv.ZALO_SECRET_KEY,
    DATABASE_CONNECTION_LIMIT: connectionLimit,
    REDIS_MAX_MEMORY_POLICY: rawEnv.REDIS_MAX_MEMORY_POLICY || 'noeviction',
  }
}
