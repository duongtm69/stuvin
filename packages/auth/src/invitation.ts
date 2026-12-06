/**
 * packages/auth/src/invitation.ts — Self-implemented Invitation Flow
 *
 * Tại sao tự implement thay vì dùng Better Auth organization plugin:
 * → Permission Engine của STUVIN khác triết lý với Better Auth RBAC.
 * → Organization có nhiều field đặc thù ngoài scope Better Auth.
 * → Dùng plugin song song tạo 2 hệ thống chồng chéo.
 *
 * Flow:
 * 1. createInvitation(orgId, email, role, invitedBy)
 *    → sinh token (cuid2-style random), set expiresAt = +7 ngày
 *    → gửi email (hoặc trả token cho dev)
 * 2. acceptInvitation(token, userId)
 *    → verify token còn hạn, chưa accepted/revoked
 *    → tạo Membership
 *    → mark acceptedAt
 *    → publish InvitationAcceptedEvent
 * 3. revokeInvitation(invitationId, revokedBy)
 *    → mark revokedAt
 */

import { platformPrisma, withTenantContext, type Role, type Prisma } from '@stuvin/db'
import { eventBus } from '@stuvin/events'
import { invalidatePermissionCache, normalizeStudioRole, type FounderStudioRole } from './permission'

export class InvitationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvitationError'
  }
}

// ----------------------------------------------------------------
// Token generation (không cần thư viện ngoài)
// ----------------------------------------------------------------
function generateToken(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return Array.from(bytes)
    .map((b) => chars[b % chars.length])
    .join('')
}

const INVITATION_EXPIRY_DAYS = 7

// ----------------------------------------------------------------
// createInvitation
// ----------------------------------------------------------------
export interface CreateInvitationInput {
  organizationId: string
  email: string
  role: FounderStudioRole | string
  invitedBy: string // userId
}

export async function createInvitation(
  input: CreateInvitationInput,
  transaction?: Prisma.TransactionClient,
): Promise<{ invitationId: string; token: string; acceptUrl: string }> {
  const { organizationId, email, role, invitedBy } = input
  const normalizedEmail = email.trim().toLowerCase()
  const normalizedRole = (normalizeStudioRole(role) || 'INSTRUCTOR') as Role

  const create = async (tx: Prisma.TransactionClient) => {
    // Không tạo lại nếu đã có invitation pending cho email này
    const existing = await tx.invitation.findFirst({
      where: {
        organizationId,
        email: normalizedEmail,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    })

    if (existing) {
      throw new InvitationError(
        `An active invitation already exists for ${normalizedEmail} in this organization`,
      )
    }

    // Không mời người đã là member
    const existingMember = await tx.membership.findFirst({
      where: {
        organizationId,
        user: { email: normalizedEmail },
        deletedAt: null,
      },
      include: { user: { select: { email: true } } },
    })

    if (existingMember) {
      throw new InvitationError(`${normalizedEmail} is already a member of this organization`)
    }

    const token = generateToken()
    const expiresAt = new Date()
    expiresAt.setDate(expiresAt.getDate() + INVITATION_EXPIRY_DAYS)

    const invitation = await tx.invitation.create({
      data: {
        organizationId,
        email: normalizedEmail,
        role: normalizedRole,
        invitedBy,
        token,
        expiresAt,
      },
    })

    const baseUrl = process.env.BETTER_AUTH_URL ?? 'http://localhost:4000'
    const acceptUrl = `${baseUrl}/api/auth/accept-invite?token=${token}`

    // Token delivered via email or secure caller retrieval; never log credentials
    return { invitationId: invitation.id, token, acceptUrl }
  }
  return transaction ? create(transaction) : withTenantContext(organizationId, create)
}

// ----------------------------------------------------------------
// acceptInvitation
// ----------------------------------------------------------------
export async function acceptInvitation(
  token: string,
  userId: string,
  sessionEmail?: string,
): Promise<{ membershipId: string; organizationId: string; role: string }> {
  // 1. Read token authority
  // The invitee has no tenant membership yet. Resolve only the exact token
  // through the platform connection, then perform all tenant writes in RLS context.
  const invitation = await platformPrisma.invitation.findUnique({
    where: { token },
  })

  if (!invitation) {
    return acceptLegacyTeamInvitation(token, userId, sessionEmail)
  }
  if (invitation.acceptedAt) {
    throw new InvitationError('This invitation has already been accepted')
  }
  if (invitation.revokedAt) {
    throw new InvitationError('This invitation has been revoked')
  }
  if (invitation.expiresAt < new Date()) {
    throw new InvitationError('This invitation has expired')
  }

  // 2. Identity binding verification (F01-FIND-02 Remediation)
  const user = await platformPrisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true },
  })

  if (!user) {
    throw new InvitationError('Authenticated user not found')
  }

  const normalizedSessionEmail = (sessionEmail || user.email || '').trim().toLowerCase()
  const normalizedInvitationEmail = invitation.email.trim().toLowerCase()

  if (!normalizedSessionEmail || normalizedSessionEmail !== normalizedInvitationEmail) {
    throw new InvitationError(
      `Identity mismatch: this invitation was issued to ${invitation.email}, but your current session is authenticated as ${normalizedSessionEmail || 'unidentified'}`
    )
  }

  // 3. Idempotent acceptance check: If user already holds membership in this organization
  // Claim and membership are one transaction. Concurrent acceptance of the
  // same token cannot create multiple memberships or publish twice.
  const membership = await withTenantContext(invitation.organizationId, async (tx) => {
    const claimed = await tx.invitation.updateMany({
      where: { id: invitation.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { acceptedAt: new Date(), acceptedBy: userId },
    })
    if (claimed.count !== 1) throw new InvitationError('This invitation is no longer pending')

    const memberRole = (normalizeStudioRole(invitation.role) || 'INSTRUCTOR') as Role
    return tx.membership.upsert({
      where: { userId_organizationId: { userId, organizationId: invitation.organizationId } },
      create: { userId, organizationId: invitation.organizationId, role: memberRole },
      update: {},
    })
  })

  // Invalidate permission cache
  invalidatePermissionCache(userId, invitation.organizationId)

  // Publish event
  await eventBus.publish({
    type: 'member.invitation_accepted',
    organizationId: invitation.organizationId,
    actorId: userId,
    timestamp: new Date(),
    payload: {
      invitationId: invitation.id,
      userId,
      role: invitation.role,
    },
  })

  return {
    membershipId: membership.id,
    organizationId: invitation.organizationId,
    role: invitation.role,
  }
}

// Team invitations issued before the canonical Invitation model remain valid
// until their own expiry. Keep this path narrow: a token must be pending,
// unexpired, and bound to both the session and persisted user email.
async function acceptLegacyTeamInvitation(
  token: string,
  userId: string,
  sessionEmail?: string,
): Promise<{ membershipId: string; organizationId: string; role: string }> {
  const invitation = await platformPrisma.teamInvitation.findUnique({ where: { token } })
  if (!invitation) throw new InvitationError('Invalid invitation token')
  if (invitation.status !== 'PENDING') {
    throw new InvitationError(`This invitation is ${invitation.status}`)
  }
  if (invitation.expiresAt <= new Date()) {
    await withTenantContext(invitation.organizationId, (tx) =>
      tx.teamInvitation.updateMany({
        where: { id: invitation.id, status: 'PENDING' },
        data: { status: 'EXPIRED' },
      }),
    )
    throw new InvitationError('This invitation has expired')
  }

  const user = await platformPrisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  })
  const invitedEmail = invitation.email.trim().toLowerCase()
  if (
    !user ||
    user.email.trim().toLowerCase() !== invitedEmail ||
    sessionEmail?.trim().toLowerCase() !== invitedEmail
  ) {
    throw new InvitationError('Identity mismatch: invitation recipient differs from authenticated user')
  }

  const role = normalizeStudioRole(invitation.role)
  if (!['ADMIN', 'OPERATOR', 'FRONT_DESK', 'INSTRUCTOR'].includes(role)) {
    throw new InvitationError('Invalid invitation role')
  }

  const membership = await withTenantContext(invitation.organizationId, async (tx) => {
    // Claim the token first so concurrent requests cannot both accept it.
    const claimed = await tx.teamInvitation.updateMany({
      where: { id: invitation.id, status: 'PENDING', expiresAt: { gt: new Date() } },
      data: { status: 'ACCEPTED', acceptedAt: new Date() },
    })
    if (claimed.count !== 1) throw new InvitationError('This invitation is no longer pending')

    return tx.membership.upsert({
      where: { userId_organizationId: { userId, organizationId: invitation.organizationId } },
      create: { userId, organizationId: invitation.organizationId, role: role as Role },
      update: {},
    })
  })

  invalidatePermissionCache(userId, invitation.organizationId)
  await eventBus.publish({
    type: 'member.invitation_accepted',
    organizationId: invitation.organizationId,
    actorId: userId,
    timestamp: new Date(),
    payload: { invitationId: invitation.id, userId, role: membership.role },
  })

  return {
    membershipId: membership.id,
    organizationId: invitation.organizationId,
    role: membership.role,
  }
}

// ----------------------------------------------------------------
// revokeInvitation
// ----------------------------------------------------------------
export async function revokeInvitation(
  invitationId: string,
  revokedBy: string,
): Promise<void> {
  const invitation = await platformPrisma.invitation.findUnique({
    where: { id: invitationId },
  })

  if (!invitation) {
    throw new InvitationError('Invitation not found')
  }
  if (invitation.acceptedAt) {
    throw new InvitationError('Cannot revoke an already accepted invitation')
  }

  await withTenantContext(invitation.organizationId, async (tx) => {
    await tx.invitation.update({
      where: { id: invitationId },
      data: { revokedAt: new Date(), revokedBy },
    })
  })
}
