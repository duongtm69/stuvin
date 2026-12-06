/**
 * packages/auth/src/auth.ts — Better Auth core and studio two-factor configuration
 *
 * Better Auth quản lý User/Session/Account và xác thực hai bước của studio/customer.
 * Organization, Invitation, Permission → tự implement (xem ARCHITECTURE.md Section 5).
 * Lý do: Permission Engine của STUVIN khác triết lý với Better Auth RBAC.
 */

import { betterAuth, type Auth, type BetterAuthOptions, type BetterAuthPlugin } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { twoFactor } from 'better-auth/plugins/two-factor'
import { studioTwoFactorPolicy } from './studio-two-factor-policy'
import { credentialSessionPolicy } from './credential-session-policy'
import { prisma } from '@stuvin/db'
import bcrypt from 'bcryptjs'

type StudioAuthOptions = BetterAuthOptions & { plugins: [BetterAuthPlugin, ReturnType<typeof twoFactor>, BetterAuthPlugin] }

function buildTrustedOrigins(): string[] {
  const origins = new Set<string>([
    'stuvin://',
    'http://localhost:4000',
    'http://pilot-studio.localhost:4000',
    'http://studio1.localhost:4000',
    'http://studio2.localhost:4000',
    'http://*.localhost:4000',
    'http://*.localhost',
  ])

  if (process.env.NODE_ENV !== 'production') {
    origins.add('http://localhost:*')
    origins.add('http://*.localhost:*')
  }

  const candidateOrigins = [
    process.env.BETTER_AUTH_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    ...(process.env.BETTER_AUTH_TRUSTED_ORIGINS?.split(',') ?? []),
  ]

  for (const rawEntry of candidateOrigins) {
    const trimmed = rawEntry?.trim()
    if (!trimmed) continue
    origins.add(trimmed)
    try {
      const parsed = new URL(trimmed.includes('*') ? trimmed.replace(/\*/g, 'wildcard') : trimmed)
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname.endsWith('.localhost'))
      ) {
        const portSuffix = parsed.port ? `:${parsed.port}` : ''
        origins.add(`${parsed.protocol}//localhost${portSuffix}`)
        origins.add(`${parsed.protocol}//127.0.0.1${portSuffix}`)
        origins.add(`${parsed.protocol}//*.localhost${portSuffix}`)
      }
    } catch {
      // Non-standard or wildcard-port origin pattern; raw entry already preserved above.
    }
  }

  if (process.env.APP_DOMAIN) {
    origins.add(`https://${process.env.APP_DOMAIN}`)
    origins.add(`https://*.${process.env.APP_DOMAIN}`)
    origins.add(`http://${process.env.APP_DOMAIN}`)
    origins.add(`http://*.${process.env.APP_DOMAIN}`)
  }

  return Array.from(origins)
}

export const auth: Auth<StudioAuthOptions> = betterAuth<StudioAuthOptions>({
  database: prismaAdapter(prisma, {
    provider: 'postgresql',
  }),
  plugins: [
    studioTwoFactorPolicy(),
    twoFactor({
      issuer: 'STUVIN',
      skipVerificationOnEnable: false,
      twoFactorCookieMaxAge: 600,
      accountLockout: { enabled: true, maxFailedAttempts: 10, durationSeconds: 900 },
      schema: {
        user: { fields: { twoFactorEnabled: 'studioTwoFactorEnabled' } },
        twoFactor: { modelName: 'studioTwoFactor' },
      },
    }),
    credentialSessionPolicy(),
  ],
  // Distributed edge/middleware rate limiting is enforced by Redis in proxy.ts; keep Better Auth's
  // internal limiter in memory to avoid 5s Postgres AuthRateLimit transaction stalls under load.
  rateLimit: {
    enabled: process.env.NODE_ENV !== 'test',
    storage: 'memory',
    window: 60,
    max: 100,
    customRules: {
      '/get-session': false,
      '/sign-in/email': { window: 60, max: 20 },
    },
  },

  // Email + Password — provider chính
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: process.env.NODE_ENV === 'production',
    minPasswordLength: 8,
    password: {
      hash: async (password) => {
        return bcrypt.hash(password, 10)
      },
      verify: async ({ hash, password }) => {
        return bcrypt.compare(password, hash)
      },
    },
  },

  // Session config
  session: {
    expiresIn: 60 * 60 * 24 * 30,        // 30 ngày
    updateAge: 60 * 60 * 24,             // Renew nếu còn < 24h
    cookieCache: {
      enabled: false,
      maxAge: 60 * 5,                    // Cache cookie 5 phút
    },
  },

  // App metadata
  appName: 'STUVIN',
  baseURL: process.env.BETTER_AUTH_URL ?? 'http://localhost:4000',
  secret: process.env.BETTER_AUTH_SECRET || (() => {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('BETTER_AUTH_SECRET is required in production')
    }
    return 'dev_secret_replace_in_production'
  })(),

  // Cross-subdomain session cookies for unified multi-studio login & switching (enabled in production or when custom domain with dots is configured)
  advanced: {
    disableOriginCheck: false,
    disableCSRFCheck: false,
    crossSubDomainCookies: {
      enabled: process.env.NODE_ENV === 'production' && !process.env.BETTER_AUTH_URL?.includes('localhost'),
    },
  },


  // Social providers (thêm ở Phase 2 nếu cần)
  // socialProviders: { google: { clientId: '', clientSecret: '' } },

  // Trusted origins — cho phép requests từ subdomains
  trustedOrigins: buildTrustedOrigins(),
})

export type Session = typeof auth.$Infer.Session
export type User = typeof auth.$Infer.Session.user

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash)
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10)
}

import { createHmac } from 'crypto'

export function signSessionToken(token: string): string {
  const secret = process.env.BETTER_AUTH_SECRET || 'dev_secret_replace_in_production'
  const sig = createHmac('sha256', secret).update(token).digest('base64')
  return `${token}.${sig}`
}
