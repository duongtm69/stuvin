import { createHmac, timingSafeEqual } from 'node:crypto'
import { prisma } from '@stuvin/db'
import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { symmetricDecrypt } from 'better-auth/crypto'

// Better Auth verifies the OTP and applies its persisted challenge/account attempt budgets.
// This policy adds enrollment expiry, prevents silent replacement, and atomically rejects OTP replay.
export function studioTwoFactorPolicy(): BetterAuthPlugin {
  return {
    id: 'studio-two-factor-policy',
    hooks: { before: [{
      matcher: ctx => ['/two-factor/enable', '/two-factor/verify-totp', '/two-factor/verify-backup-code'].includes(ctx.path ?? ''),
      handler: createAuthMiddleware(async ctx => {
        const session = await getSessionFromCtx(ctx)
        let userId = session?.user.id
        if (!userId && ctx.path !== '/two-factor/enable') {
          const cookie = ctx.context.createAuthCookie('two_factor')
          const challenge = await ctx.getSignedCookie(cookie.name, ctx.context.secret)
          if (challenge) {
            const record = await ctx.context.internalAdapter.findVerificationValue(challenge)
            if (record && record.expiresAt > new Date()) userId = record.value
          }
        }
        if (!userId) return // The native endpoint rejects unauthenticated or expired challenges.
        const factor = await prisma.studioTwoFactor.findUnique({ where: { userId } })
        if (ctx.path === '/two-factor/enable') {
          const user = await prisma.user.findUnique({ where: { id: userId }, select: { studioTwoFactorEnabled: true } })
          if (factor?.verified || user?.studioTwoFactorEnabled) {
            throw new APIError('BAD_REQUEST', { code: 'TWO_FACTOR_ALREADY_ENABLED', message: 'Disable existing two-step verification before enrolling another authenticator.' })
          }
          return
        }
        if (!factor) return
        if (ctx.path === '/two-factor/verify-backup-code') {
          if (!factor.verified) throw new APIError('BAD_REQUEST', { code: 'TWO_FACTOR_NOT_ENROLLED', message: 'Complete authenticator setup before using a backup code.' })
          return
        }
        if (!factor.verified && factor.createdAt.getTime() + 15 * 60_000 <= Date.now()) {
          throw new APIError('BAD_REQUEST', { code: 'TWO_FACTOR_ENROLLMENT_EXPIRED', message: 'Authenticator setup expired. Start setup again.' })
        }
        if (!session && factor.lockedUntil && factor.lockedUntil > new Date()) return
        const code = ctx.body?.code
        if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return
        const secret = await symmetricDecrypt({ key: ctx.context.secretConfig, data: factor.secret })
        const step = Math.floor(Date.now() / 30_000)
        let matched: bigint | undefined
        for (const candidate of [step - 1, step, step + 1]) {
          const counter = Buffer.alloc(8)
          counter.writeBigUInt64BE(BigInt(candidate))
          const digest = createHmac('sha1', secret).update(counter).digest()
          const offset = digest[digest.length - 1]! & 15
          const expected = String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
          if (timingSafeEqual(Buffer.from(code), Buffer.from(expected))) matched = BigInt(candidate)
        }
        if (matched === undefined) return // Native verification counts invalid attempts.
        const consumed = await prisma.studioTwoFactor.updateMany({
          where: { id: factor.id, secret: factor.secret, lastUsedStep: { lt: matched } },
          data: { lastUsedStep: matched },
        })
        if (consumed.count !== 1) {
          throw new APIError('UNAUTHORIZED', { code: 'TWO_FACTOR_CODE_REUSED', message: 'This authenticator code has already been used. Wait for the next code.' })
        }
      }),
    }] },
  }
}
