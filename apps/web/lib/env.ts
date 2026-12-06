import { z } from 'zod'

/**
 * Server-side & Client-side Environment Variable Validation
 * Ensures that mission-critical configuration is valid at runtime.
 *
 * SECURITY NOTE (STUVIN parity — Phase 1):
 *   DATABASE_URL and BETTER_AUTH_SECRET have NO default fallbacks.
 *   A production container missing these variables will throw loudly at startup.
 *   This prevents silent connections to dev localhost databases.
 */
const envSchema = z.object({
  // Database — REQUIRED, no fallback. Must be set in every environment.
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL phải được cấu hình — không có giá trị mặc định an toàn'),

  // Authentication (Better Auth) — REQUIRED, must be ≥32 chars, cannot start with dev_ in prod
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, 'BETTER_AUTH_SECRET phải tối thiểu 32 ký tự')
    .refine(
      (val) => process.env.NODE_ENV !== 'production' || !val.startsWith('dev_'),
      'BETTER_AUTH_SECRET không được dùng giá trị dev_ trong production',
    ),
  BETTER_AUTH_URL: z.string().default(process.env.BETTER_AUTH_URL || 'http://localhost:3000'),

  // Payments & Gateways
  SEPAY_WEBHOOK_SECRET: z.string().optional(),
  VIETQR_API_KEY: z.string().optional(),

  // Notifications & Emails
  RESEND_API_KEY: z.string().optional(),

  // App & Domain
  NEXT_PUBLIC_APP_URL: z.string().default(process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'),
  APP_DOMAIN: z.string().default(process.env.APP_DOMAIN || 'localhost'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
})

export type Env = z.infer<typeof envSchema>

// Parse environment variables safely.
// Production: missing DATABASE_URL or BETTER_AUTH_SECRET throws immediately at startup.
// Development: Zod validation error messages guide the developer.
export const env: Env = envSchema.parse({
  DATABASE_URL: process.env.DATABASE_URL,
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
  SEPAY_WEBHOOK_SECRET: process.env.SEPAY_WEBHOOK_SECRET,
  VIETQR_API_KEY: process.env.VIETQR_API_KEY,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  APP_DOMAIN: process.env.APP_DOMAIN,
  NODE_ENV: process.env.NODE_ENV,
})
