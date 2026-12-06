import { Prisma, withTenantContext, type PrismaClient } from '@stuvin/db'
import { createInvitation, getEffectiveQuotaLimit, getUserPermissions, invalidatePermissionCache, normalizeStudioRole, requirePermission } from '@stuvin/auth'
import { getRoleDisplay } from './config/roles'

const staffRoles = ['ADMIN', 'OPERATOR', 'FRONT_DESK', 'INSTRUCTOR'] as const
const resources = ['instructors', 'staff_accounts'] as const
type StaffRole = (typeof staffRoles)[number]
type Resource = (typeof resources)[number]
type CustomRole = { id: string; key?: string; label?: string }
export type StaffAccountAuthority = { organizationId: string; userId: string; sessionId: string }
export type StaffAccountCreateInput = {
  email: string; fullName: string; role: string
  hourlyRate?: number | null | undefined; prefilteredLocations?: string[] | null | undefined
}
export class StaffAccountCreateError extends Error {
  constructor(readonly code: string, readonly status: number, message: string) { super(message); this.name = 'StaffAccountCreateError' }
}
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const forbidden = () => new StaffAccountCreateError('STAFF_CREATE_PERMISSION_REQUIRED', 403, 'Forbidden')

async function liveSession(tx: Prisma.TransactionClient, actor: StaffAccountAuthority) {
  const users = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.users WHERE id=${actor.userId} AND "disabledAt" IS NULL FOR SHARE NOWAIT`
  const sessions = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.sessions WHERE id=${actor.sessionId} AND "userId"=${actor.userId} AND "expiresAt">clock_timestamp() FOR SHARE NOWAIT`
  if (users.length !== 1 || sessions.length !== 1) throw new StaffAccountCreateError('STAFF_CREATE_SESSION_UNAVAILABLE', 401, 'Unauthorized')
}

async function authority(tx: Prisma.TransactionClient, actor: StaffAccountAuthority) {
  const [identity] = await tx.$queryRaw<Array<{ role: string; safe: boolean; organizationId: string | null }>>`SELECT current_user AS role,NOT rolsuper AND NOT rolbypassrls AS safe,current_setting('app.current_organization_id',true) AS "organizationId" FROM pg_catalog.pg_roles WHERE rolname=current_user`
  if (!identity || identity.role !== 'stuvin_app' || !identity.safe || identity.organizationId !== actor.organizationId) throw forbidden()
  // Teacher CREATE uses this same mutex. No admission decision precedes its lock.
  const organizations = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.organizations WHERE id=${actor.organizationId} AND "deletedAt" IS NULL FOR UPDATE`
  if (organizations.length !== 1) throw new StaffAccountCreateError('STAFF_CREATE_ORGANIZATION_NOT_FOUND', 404, 'Organization not found')
  await tx.$queryRaw`SELECT id FROM public.platform_subscriptions WHERE "organizationId"=${actor.organizationId} FOR SHARE NOWAIT`
  await liveSession(tx, actor)
  const [membership] = await tx.$queryRaw<Array<{ role: string }>>`SELECT role::text AS role FROM public.memberships WHERE "organizationId"=${actor.organizationId} AND "userId"=${actor.userId} AND "deletedAt" IS NULL FOR SHARE NOWAIT`
  if (!membership) throw forbidden()
  await tx.$queryRaw`SELECT id FROM public.role_permissions WHERE role::text=${membership.role} ORDER BY id FOR SHARE NOWAIT`
  await requirePermission(actor.userId, actor.organizationId, 'org.members.manage', tx)
}

async function lockQuotaMetadata(tx: Prisma.TransactionClient, organizationId: string) {
  await tx.$queryRaw`SELECT id FROM public.tenant_quota_overrides WHERE "organizationId"=${organizationId} AND "resourceKey" IN ('instructors','staff_accounts') ORDER BY id FOR SHARE NOWAIT`
  await tx.$queryRaw`SELECT id FROM public.tenant_purchased_addons WHERE "organizationId"=${organizationId} AND "resourceKey" IN ('instructors','staff_accounts') ORDER BY id FOR SHARE NOWAIT`
  await tx.$queryRaw`SELECT id FROM public.usage_counters WHERE "organizationId"=${organizationId} AND "resourceKey" IN ('instructors','staff_accounts') ORDER BY "resourceKey" FOR UPDATE NOWAIT`
}
async function counts(tx: Prisma.TransactionClient, organizationId: string): Promise<Record<Resource, number>> {
  const [instructors, staff] = await Promise.all([
    tx.instructorProfile.count({ where: { organizationId, deletedAt: null } }),
    tx.staffProfile.count({ where: { organizationId, deletedAt: null } }),
  ])
  return { instructors, staff_accounts: staff }
}
async function admit(tx: Prisma.TransactionClient, organizationId: string, current: Record<Resource, number>, delta: Record<Resource, number>) {
  for (const resource of resources) {
    if (delta[resource] === 0) continue
    const limit = await getEffectiveQuotaLimit(organizationId, resource, tx)
    if (!Number.isSafeInteger(limit) || limit < -1) throw new StaffAccountCreateError('STAFF_CREATE_QUOTA_INVALID', 409, 'Studio quota requires review')
    if (limit !== -1 && current[resource] + delta[resource] > limit)
      throw new StaffAccountCreateError('STAFF_CREATE_QUOTA_EXCEEDED', 409, `Quota exceeded for "${resource}": limit is ${limit}`)
  }
}

/** Real app-role atomic provision. Invitation creation is DB-only and shares this transaction. */
export async function createStaffAccount(actor: StaffAccountAuthority, input: StaffAccountCreateInput, db?: PrismaClient) {
  const email = input.email.trim().toLowerCase(), fullName = input.fullName.trim() || email.split('@')[0]!
  try {
    const result = await withTenantContext(actor.organizationId, async tx => {
      await authority(tx, actor)
      const organizationId = actor.organizationId
      const org = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { settings: true } })
      const settings = record(org.settings)
      const customRoles = (Array.isArray(settings.customRoles) ? settings.customRoles : []).filter((item): item is CustomRole => {
        const value = record(item)
        return typeof value.id === 'string' && (value.key === undefined || typeof value.key === 'string') && (value.label === undefined || typeof value.label === 'string')
      })
      const normalizedRole = normalizeStudioRole(input.role)
      const builtIn = staffRoles.includes(normalizedRole as StaffRole)
      const customRole = builtIn ? undefined : customRoles.find(item => item.id === input.role || item.key === input.role)
      if (!builtIn && !customRole) throw new StaffAccountCreateError('STAFF_CREATE_ROLE_INVALID', 400, 'Custom role not found in this organization')
      const role = (builtIn ? normalizedRole : 'OPERATOR') as StaffRole
      const roleSettings = record(customRole)
      const grantsAdmin = role === 'ADMIN'
        || (Array.isArray(roleSettings.permissions) && roleSettings.permissions.some(value => value === '*' || value === 'org.admin'))
        || (Array.isArray(roleSettings.grantedGroups) && roleSettings.grantedGroups.some(value => value === 'org' || value === 'org.admin'))
      if (grantsAdmin) {
        const permissions = await getUserPermissions(actor.userId, organizationId, tx)
        if (!permissions.includes('*') && !permissions.includes('org.admin'))
          throw new StaffAccountCreateError('PRIVILEGE_ESCALATION_DENIED', 403, 'Only organization administrators can create other administrators')
      }
      let user = await tx.user.findUnique({ where: { email } })
      if (user) {
        const targetId = user.id
        const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.users WHERE id=${targetId} FOR UPDATE NOWAIT`
        // READ COMMITTED permits changes between discovery and lock acquisition.
        // Only the exact identity read again under the held lock is authoritative.
        const current = locked.length === 1 ? await tx.user.findUnique({ where: { id: targetId } }) : null
        if (!current || current.email !== email)
          throw new StaffAccountCreateError('STAFF_CREATE_TARGET_CHANGED', 409, 'The selected account changed; reload before trying again')
        if (current.disabledAt) throw new StaffAccountCreateError('STAFF_CREATE_TARGET_DISABLED', 409, 'The selected account is disabled')
        user = current
      }
      let existing = user ? await tx.membership.findUnique({ where: { userId_organizationId: { organizationId, userId: user.id } } }) : null
      if (existing) {
        const membershipId = existing.id
        await tx.$queryRaw`SELECT id FROM public.memberships WHERE id=${membershipId} AND "organizationId"=${organizationId} FOR UPDATE NOWAIT`
        existing = await tx.membership.findUnique({ where: { id: membershipId } })
        if (!existing || existing.userId !== user?.id || existing.organizationId !== organizationId)
          throw new StaffAccountCreateError('STAFF_CREATE_IDENTITY_CONFLICT', 409, 'The existing membership requires identity review')
      }
      if (existing?.deletedAt === null) throw new StaffAccountCreateError('STAFF_CREATE_MEMBER_EXISTS', 400, 'This user is already an active member of this studio.')
      const staffId = existing ? 'staff_' + existing.id : null
      if (staffId) {
        await tx.$queryRaw`SELECT id FROM public.staff_profiles WHERE id=${staffId} AND "organizationId"=${organizationId} FOR UPDATE NOWAIT`
        await tx.$queryRaw`SELECT id FROM public.instructor_profiles WHERE "staffProfileId"=${staffId} AND "organizationId"=${organizationId} ORDER BY id FOR UPDATE NOWAIT`
      }
      const existingStaff = staffId ? await tx.staffProfile.findFirst({ where: { id: staffId, organizationId }, include: { instructorProfile: true } }) : null
      if (existingStaff && existingStaff.userId !== user?.id)
        throw new StaffAccountCreateError('STAFF_CREATE_IDENTITY_CONFLICT', 409, 'The existing staff profile requires identity review')
      if (existingStaff?.instructorProfile && existingStaff.instructorProfile.organizationId !== organizationId)
        throw new StaffAccountCreateError('STAFF_CREATE_IDENTITY_CONFLICT', 409, 'The existing instructor tenant requires identity review')
      if (existingStaff?.instructorProfile && existingStaff.instructorProfile.userId !== null && existingStaff.instructorProfile.userId !== user?.id)
        throw new StaffAccountCreateError('STAFF_CREATE_IDENTITY_CONFLICT', 409, 'The existing instructor profile requires identity review')
      const delta = { staff_accounts: existingStaff && existingStaff.deletedAt === null ? 0 : 1,
        instructors: role !== 'INSTRUCTOR' || (existingStaff?.instructorProfile && existingStaff.instructorProfile.deletedAt === null) ? 0 : 1 }
      await lockQuotaMetadata(tx, organizationId)
      const before = await counts(tx, organizationId)
      await admit(tx, organizationId, before, delta)
      if (!user) user = await tx.user.create({ data: { name: fullName, email, emailVerified: false } })
      else if (!user.name || user.name === email) user = await tx.user.update({ where: { id: user.id }, data: { name: fullName } })

      // Canonical invitation validation happens before the membership is inserted.
      // A same-role pending invitation is reused; infrastructure failures roll back all writes.
      const pending = await tx.invitation.findFirst({ where: { organizationId, email, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, select: { role: true } })
      if (pending && pending.role !== role) throw new StaffAccountCreateError('STAFF_CREATE_INVITATION_CONFLICT', 409, 'A pending invitation uses a different role')
      if (!pending) await createInvitation({ organizationId, email, role, invitedBy: actor.userId }, tx)
      const membership = existing
        ? await tx.membership.update({ where: { id: existing.id }, data: { role, customRoleId: customRole?.id ?? null, deletedAt: null, deletedBy: null } })
        : await tx.membership.create({ data: { organizationId, userId: user.id, role, customRoleId: customRole?.id ?? null } })
      // An absent identity is created, never blindly upserted over a concurrent binding.
      const staff = existingStaff
        ? await tx.staffProfile.update({ where: { id: existingStaff.id }, data: { fullName: user.name, email: user.email, deletedAt: null, deletedBy: null } })
        : await tx.staffProfile.create({ data: { id: 'staff_' + membership.id, organizationId, userId: user.id, fullName: user.name, email: user.email } })
      if (role === 'INSTRUCTOR') {
        if (existingStaff?.instructorProfile) await tx.instructorProfile.update({ where: { id: existingStaff.instructorProfile.id },
          data: { fullName: user.name, userId: user.id, deletedAt: null, deletedBy: null } })
        else await tx.instructorProfile.create({ data: { organizationId, userId: user.id, staffProfileId: staff.id, fullName: user.name } })
      }
      if (input.hourlyRate && input.hourlyRate > 0) {
        const instructor = await tx.instructorProfile.findFirst({ where: { organizationId, userId: user.id, deletedAt: null } })
        if (instructor) await tx.payRate.create({ data: { organizationId, instructorProfileId: instructor.id, type: 'HOURLY', amount: Math.round(input.hourlyRate), effectiveFrom: new Date() } })
      }
      await tx.organization.update({ where: { id: organizationId }, data: { settings: { ...settings, staffSettings: {
        ...record(settings.staffSettings), [membership.id]: { hourlyRate: input.hourlyRate ?? null, prefilteredLocations: input.prefilteredLocations ?? null },
      } } as Prisma.InputJsonValue } })
      const after = await counts(tx, organizationId)
      await admit(tx, organizationId, before, { instructors: after.instructors - before.instructors, staff_accounts: after.staff_accounts - before.staff_accounts })
      for (const resourceKey of resources) await tx.usageCounter.upsert({
        where: { organizationId_resourceKey: { organizationId, resourceKey } },
        create: { organizationId, resourceKey, used: after[resourceKey] }, update: { used: after[resourceKey] },
      })
      const result = { id: membership.id, userId: user.id, name: user.name, email: user.email, role: membership.role,
        roles: [customRole?.label ?? getRoleDisplay(role).label], hourlyRate: input.hourlyRate ?? null,
        prefilteredLocations: input.prefilteredLocations ?? null, joinedAt: membership.createdAt }
      await tx.auditLogBusiness.create({ data: { organizationId, actorId: actor.userId, entity: 'Membership', entityId: membership.id,
        action: existing ? 'staff.account_restored' : 'staff.account_created', after: { ...result, joinedAt: result.joinedAt.toISOString() }, metadata: { staffProfileId: staff.id } } })
      await liveSession(tx, actor)
      await requirePermission(actor.userId, organizationId, 'org.members.manage', tx)
      return result
    }, db, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })
    invalidatePermissionCache(result.userId, actor.organizationId)
    return result
  } catch (error) {
    if (error instanceof StaffAccountCreateError) throw error
    if (error instanceof Error && error.name === 'ForbiddenError') throw forbidden()
    const candidate = error as { code?: string; meta?: { code?: string } }
    if ((candidate.code === 'P2010' && candidate.meta?.code === '55P03') || candidate.code === 'P2028' || candidate.code === 'P2034')
      throw new StaffAccountCreateError('STAFF_CREATE_CONTEXT_BUSY', 503, 'Studio information is being updated; retry the request')
    throw error
  }
}
