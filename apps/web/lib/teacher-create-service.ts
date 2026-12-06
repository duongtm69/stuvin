import { createHash, randomUUID } from 'node:crypto'
import { Prisma, withTenantContext, type PrismaClient } from '@stuvin/db'
import { getEffectiveQuotaLimit, requirePermission } from '@stuvin/auth'
import { TeacherCreateError, parseTeacherCreateInput, parseTeacherCreateCommandKey, teacherCreateCanonicalJson, readTeacherCreateResult, type TeacherCreateAuthority, type TeacherCreateResult } from './teacher-create-contract'

const resources = ['instructors', 'staff_accounts'] as const
const denied = () => new TeacherCreateError('TEACHER_CREATE_PERMISSION_REQUIRED', 403, 'Quyền tạo giáo viên trong studio không còn hợp lệ.')
async function liveSession(tx: Prisma.TransactionClient, actor: TeacherCreateAuthority) {
  const users = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.users WHERE id=${actor.userId} AND "disabledAt" IS NULL FOR SHARE NOWAIT`
  const sessions = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.sessions WHERE id=${actor.sessionId} AND "userId"=${actor.userId} AND "expiresAt">clock_timestamp() FOR SHARE NOWAIT`
  if (users.length !== 1 || sessions.length !== 1) throw new TeacherCreateError('TEACHER_CREATE_SESSION_UNAVAILABLE', 401, 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.')
}
async function authority(tx: Prisma.TransactionClient, actor: TeacherCreateAuthority) {
  const [role] = await tx.$queryRaw<Array<{ name: string; safe: boolean; organizationId: string | null }>>`SELECT current_user AS name,NOT rolsuper AND NOT rolbypassrls AS safe,current_setting('app.current_organization_id',true) AS "organizationId" FROM pg_catalog.pg_roles WHERE rolname=current_user`
  if (!role || role.name !== 'stuvin_app' || !role.safe || role.organizationId !== actor.organizationId) throw denied()
  // Acquire the common metadata mutex before any identity lock. Competing CREATE
  // requests serialize here; opposite-order legacy writers are handled by NOWAIT below.
  const organizations = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.organizations WHERE id=${actor.organizationId} AND "deletedAt" IS NULL FOR UPDATE`
  if (organizations.length !== 1) throw denied()
  await tx.$queryRaw`SELECT id FROM public.platform_subscriptions WHERE "organizationId"=${actor.organizationId} FOR SHARE NOWAIT`
  await liveSession(tx, actor)
  const [membership] = await tx.$queryRaw<Array<{ role: string }>>`SELECT role::text AS role FROM public.memberships WHERE "organizationId"=${actor.organizationId} AND "userId"=${actor.userId} AND "deletedAt" IS NULL FOR SHARE NOWAIT`
  if (!membership) throw denied()
  await tx.$queryRaw`SELECT id FROM public.role_permissions WHERE role::text=${membership.role} ORDER BY id FOR SHARE NOWAIT`
  try { await requirePermission(actor.userId, actor.organizationId, 'team.write', tx) }
  catch (error) { if (error instanceof Error && error.name === 'ForbiddenError') throw denied(); throw error }
  await tx.$executeRaw`SELECT set_config('app.current_user_id',${actor.userId},true),set_config('app.current_session_id',${actor.sessionId},true)`
}
async function lockQuotaMetadata(tx: Prisma.TransactionClient, organizationId: string) {
  await tx.$queryRaw`SELECT id FROM public.tenant_quota_overrides WHERE "organizationId"=${organizationId} AND "resourceKey" IN ('instructors','staff_accounts') ORDER BY id FOR SHARE NOWAIT`
  await tx.$queryRaw`SELECT id FROM public.tenant_purchased_addons WHERE "organizationId"=${organizationId} AND "resourceKey" IN ('instructors','staff_accounts') ORDER BY id FOR SHARE NOWAIT`
  await tx.$queryRaw`SELECT id FROM public.usage_counters WHERE "organizationId"=${organizationId} AND "resourceKey" IN ('instructors','staff_accounts') ORDER BY "resourceKey" FOR UPDATE NOWAIT`
}
async function limits(tx: Prisma.TransactionClient, organizationId: string, counts: Record<(typeof resources)[number], number>, afterCreate = false) {
  for (const resourceKey of resources) {
    const limit = await getEffectiveQuotaLimit(organizationId, resourceKey, tx)
    if (!Number.isSafeInteger(limit) || limit < -1) throw new TeacherCreateError('TEACHER_CREATE_QUOTA_INVALID', 409, 'Hạn mức studio cần được đối chiếu.')
    if (limit !== -1 && (afterCreate ? counts[resourceKey] > limit : counts[resourceKey] >= limit))
      throw new TeacherCreateError('TEACHER_CREATE_QUOTA_EXCEEDED', 409, 'Studio đã đạt hạn mức hồ sơ giáo viên hoặc nhân sự.', { resourceKey, limit })
  }
}

/** Real app-role transaction only. A contact profile never creates User, Account or Membership. */
export async function createTeacher(actor: TeacherCreateAuthority, key: string, raw: unknown, db?: PrismaClient): Promise<{ data: TeacherCreateResult; replayed: boolean }> {
  const input = parseTeacherCreateInput(raw), commandKey = parseTeacherCreateCommandKey(key)
  const canonicalPayload = teacherCreateCanonicalJson(input), payloadHash = createHash('sha256').update(canonicalPayload, 'utf8').digest('hex')
  try {
    return await withTenantContext(actor.organizationId, async tx => {
      // Same key waits before taking identity/metadata locks. No quota check can
      // replace a committed receipt, including after a later limit reduction.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'teacher-create:' + JSON.stringify([actor.organizationId, actor.userId, commandKey])},0))::text`
      await authority(tx, actor)
      const existing = await tx.$queryRaw<Array<{ payloadHash: string; canonicalPayload: string; result: unknown }>>`SELECT "payloadHash","canonicalPayload",result FROM public.teacher_create_commands WHERE "organizationId"=${actor.organizationId} AND "actorUserId"=${actor.userId} AND "commandKey"=${commandKey}::uuid`
      if (existing.length) {
        const receipt = existing[0]!
        if (receipt.payloadHash !== payloadHash || receipt.canonicalPayload !== canonicalPayload)
          throw new TeacherCreateError('TEACHER_CREATE_COMMAND_CONFLICT', 409, 'Mã yêu cầu đã được dùng với thông tin khác. Kiểm tra kết quả yêu cầu cũ.')
        const data = readTeacherCreateResult(receipt.result, actor.organizationId)
        await liveSession(tx, actor)
        await requirePermission(actor.userId, actor.organizationId, 'team.write', tx)
        return { data, replayed: true }
      }
      await lockQuotaMetadata(tx, actor.organizationId)
      const [instructors, staffAccounts] = await Promise.all([
        tx.instructorProfile.count({ where: { organizationId: actor.organizationId, deletedAt: null } }),
        tx.staffProfile.count({ where: { organizationId: actor.organizationId, deletedAt: null } }),
      ])
      const before = { instructors, staff_accounts: staffAccounts }
      await limits(tx, actor.organizationId, before)
      const staff = await tx.staffProfile.create({ data: { organizationId: actor.organizationId, fullName: input.fullName, email: input.email, phone: input.phone, notes: input.notes, status: 'ACTIVE' } })
      const teacher = await tx.instructorProfile.create({ data: { organizationId: actor.organizationId, staffProfileId: staff.id, fullName: input.fullName, bio: input.notes, specialties: input.specialties, status: 'ACTIVE' } })
      const after = { instructors: instructors + 1, staff_accounts: staffAccounts + 1 }
      for (const resourceKey of resources) await tx.usageCounter.upsert({
        where: { organizationId_resourceKey: { organizationId: actor.organizationId, resourceKey } },
        create: { organizationId: actor.organizationId, resourceKey, used: after[resourceKey] }, update: { used: after[resourceKey] },
      })
      const data: TeacherCreateResult = { id: teacher.id, organizationId: actor.organizationId, fullName: staff.fullName, email: staff.email, phone: staff.phone,
        status: 'ACTIVE', bio: teacher.bio, specialties: teacher.specialties, notes: staff.notes, staffProfileId: staff.id,
        defaultPayRate: '-', appointmentPriceLevel: '-', classCount: 0, appointmentCount: 0, createdAt: teacher.createdAt.toISOString(), updatedAt: teacher.updatedAt.toISOString() }
      const id = randomUUID(), auditLogId = randomUUID()
      await tx.auditLogBusiness.create({ data: { id: auditLogId, organizationId: actor.organizationId, actorId: actor.userId, entity: 'InstructorProfile', entityId: teacher.id,
        action: 'teacher.created', after: { ...data }, metadata: { teacherCreateCommandId: id, staffProfileId: staff.id } } })
      await tx.$executeRaw`INSERT INTO public.teacher_create_commands
        (id,"organizationId","actorUserId","actorSessionId","commandKey","payloadHash","canonicalPayload","instructorProfileId","staffProfileId","auditLogId",result)
        VALUES (${id},${actor.organizationId},${actor.userId},${actor.sessionId},${commandKey}::uuid,${payloadHash},${canonicalPayload},${teacher.id},${staff.id},${auditLogId},${JSON.stringify(data)}::jsonb)`
      // Existing rows are held; expiry can still pass naturally while the transaction runs.
      await limits(tx, actor.organizationId, after, true)
      await liveSession(tx, actor)
      await requirePermission(actor.userId, actor.organizationId, 'team.write', tx)
      return { data, replayed: false }
    }, db, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })
  } catch (error) {
    if (error instanceof TeacherCreateError) throw error
    if (error instanceof Error && error.name === 'ForbiddenError') throw denied()
    const candidate = error as { code?: unknown; meta?: { code?: unknown; message?: unknown; database_error?: unknown } }
    if ((candidate?.code === 'P2010' && candidate.meta?.code === '55P03') || candidate?.code === 'P2028' || candidate?.code === 'P2034')
      throw new TeacherCreateError('TEACHER_CREATE_CONTEXT_BUSY', 503, 'Thông tin studio đang được cập nhật. Gửi lại đúng yêu cầu sau khi thử lại kết nối.')
    const sqlMessage = [candidate?.meta?.message, candidate?.meta?.database_error].filter((value): value is string => typeof value === 'string').join('\n')
    if (/\bTEACHER_CREATE_SESSION_UNAVAILABLE\b/u.test(sqlMessage)) throw new TeacherCreateError('TEACHER_CREATE_SESSION_UNAVAILABLE', 401, 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.')
    if (/\bTEACHER_CREATE_PERMISSION_REQUIRED\b/u.test(sqlMessage)) throw denied()
    if (/\b(?:TEACHER_CREATE_COMMAND_INVALID|IMMUTABLE_TEACHER_CREATE_COMMAND)\b/u.test(sqlMessage))
      throw new TeacherCreateError('TEACHER_CREATE_RESULT_INVALID', 409, 'Kết quả tạo giáo viên cần được đối chiếu.')
    throw error
  }
}
