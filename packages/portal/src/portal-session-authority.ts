import type { Prisma } from '@stuvin/db'
import { PortalDomainError } from './types.ts'

/** Global credentials lock user before session, as password reset does before revocation. */
export async function lockCurrentPortalSession(tx: Prisma.TransactionClient, ctx: { userId: string; sessionId: string }) {
  const denied = () => new PortalDomainError('Vui lòng đăng nhập lại.', 'UNAUTHORIZED', 401)
  if (!ctx.userId || !ctx.sessionId) throw denied()
  const users = await tx.$queryRaw<Array<{ id: string; disabledAt: Date | null }>>`SELECT id,"disabledAt" FROM users WHERE id=${ctx.userId} FOR SHARE`
  if (users.length !== 1 || users[0]!.disabledAt) throw denied()
  const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM sessions WHERE id=${ctx.sessionId} AND "userId"=${ctx.userId} FOR SHARE`
  if (locked.length !== 1) throw denied()
  // Evaluate expiry after the lock wait, using PostgreSQL time rather than a pre-wait predicate.
  const current = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM sessions WHERE id=${ctx.sessionId} AND "userId"=${ctx.userId} AND "expiresAt">clock_timestamp()`
  if (current.length !== 1) throw denied()
}
