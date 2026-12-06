import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma, platformPrisma as db, PrismaClient } from '@stuvin/db'
import { PasswordResetIssuer, resetSourceRateKey, resetSubjectRateKey, type ResetSubject } from '../lib/password-reset-issuer'
import { requestPermissionStore } from '@stuvin/auth'
import { emailDeliveryFixture } from './helpers/email-delivery-fixture'
import { isolatedCustomerFixtureEnabled } from './helpers/customer-fixture'

// Service integration with actual PostgreSQL and a declared loopback HTTP provider.
// Session rows here are explicit service-authority fixtures, not password-login/browser proof.
describe.skipIf(!isolatedCustomerFixtureEnabled)('STUVIN Teacher reset issuance authority and linked account', () => {
  const f = emailDeliveryFixture('teacher_reset'), suffix = randomUUID().replaceAll('-', '')
  const actorId = 'teacher_reset_actor_' + suffix, teacherId = 'teacher_reset_teacher_' + suffix
  const staffId = 'teacher_reset_staff_' + suffix, foreignTeacherId = 'teacher_reset_foreign_' + suffix
  const source = 'teacher-reset-fixture:' + suffix, identifier = 'reset_pwd_' + f.recipient
  const contactEmail = 'contact_' + suffix + '@example.invalid', subjectRate = resetSubjectRateKey(f.recipient)
  const owner = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } })
  const issuer = new PasswordResetIssuer('https://auth.example.invalid', f.runtime)
  let actorMembershipId = '', targetMembershipId = '', sessionId = ''
  const subject = (): Extract<ResetSubject, { kind: 'TEACHER' }> => ({ kind: 'TEACHER', actorId, sessionId, organizationId: f.org, teacherId })
  const noCredential = async () => {
    expect(await db.verification.count({ where: { identifier: { in: [identifier, 'reset_pwd_' + contactEmail] } } })).toBe(0)
    expect(await db.emailDispatch.count({ where: { userId: f.user } })).toBe(0)
    expect(f.wire).toHaveLength(0)
    expect(await db.auditLogBusiness.count({ where: { organizationId: { in: [f.org, f.enOrg] }, entity: 'TeacherPasswordReset', entityId: { in: [teacherId, foreignTeacherId] } } })).toBe(0)
  }

  beforeAll(async () => {
    await f.setup()
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    await db.user.create({ data: { id: actorId, email: actorId + '@example.invalid', name: 'STUVIN Teacher reset administrator' } })
    actorMembershipId = (await db.membership.create({ data: { organizationId: f.org, userId: actorId, role: 'ADMIN' } })).id
    targetMembershipId = (await db.membership.create({ data: { organizationId: f.org, userId: f.user, role: 'INSTRUCTOR' } })).id
    sessionId = (await db.session.create({ data: { userId: actorId, token: randomUUID(), expiresAt: new Date(Date.now() + 3600_000) } })).id
    await db.staffProfile.create({ data: { id: staffId, organizationId: f.org, userId: f.user, fullName: 'STUVIN Linked Teacher', email: contactEmail } })
    await db.instructorProfile.create({ data: { id: teacherId, organizationId: f.org, staffProfileId: staffId, fullName: 'STUVIN Linked Teacher' } })
    await db.instructorProfile.create({ data: { id: foreignTeacherId, organizationId: f.enOrg, userId: f.user, fullName: 'STUVIN Foreign Teacher' } })
  })
  beforeEach(async () => {
    await db.auditLogBusiness.deleteMany({ where: { organizationId: { in: [f.org, f.enOrg] }, entity: 'TeacherPasswordReset', entityId: { in: [teacherId, foreignTeacherId] } } })
    await db.emailDispatch.deleteMany({ where: { userId: f.user } })
    await db.verification.deleteMany({ where: { identifier: { in: [identifier, 'reset_pwd_' + contactEmail] } } })
    await db.authRateLimit.deleteMany({ where: { key: { in: [resetSourceRateKey(source), subjectRate + ':cooldown', subjectRate + ':hour'] } } })
    await db.user.update({ where: { id: actorId }, data: { disabledAt: null } })
    await db.user.update({ where: { id: f.user }, data: { disabledAt: null } })
    await db.session.update({ where: { id: sessionId }, data: { expiresAt: new Date(Date.now() + 3600_000) } })
    await db.membership.update({ where: { id: actorMembershipId }, data: { role: 'ADMIN', deletedAt: null } })
    await db.membership.update({ where: { id: targetMembershipId }, data: { deletedAt: null } })
    await db.staffProfile.update({ where: { id: staffId }, data: { userId: f.user, email: contactEmail, deletedAt: null } })
    await db.instructorProfile.update({ where: { id: teacherId }, data: { userId: null, deletedAt: null } })
    f.wire.length = 0
    f.setMode('accept')
  })
  afterAll(async () => {
    await db.auditLogBusiness.deleteMany({ where: { organizationId: { in: [f.org, f.enOrg] }, entity: 'TeacherPasswordReset', entityId: { in: [teacherId, foreignTeacherId] } } })
    await db.instructorProfile.deleteMany({ where: { id: { in: [teacherId, foreignTeacherId] } } })
    await db.staffProfile.deleteMany({ where: { id: staffId } })
    await db.authRateLimit.deleteMany({ where: { key: { in: [resetSourceRateKey(source), subjectRate + ':cooldown', subjectRate + ':hour'] } } })
    await db.user.deleteMany({ where: { id: actorId } })
    await f.cleanup()
    await owner.$disconnect()
  })

  it('uses the linked login account instead of a different contact email and commits before provider HTTP', async () => {
    const result = await issuer.request(subject(), source)
    expect(result.outcome).toBe('QUEUED')
    expect(f.wire).toHaveLength(1)
    expect(f.wire[0]!.body.to).toEqual([f.recipient])
    expect(f.wire[0]!.committed).toBe(true)
    expect(await db.auditLogBusiness.findMany({ where: { organizationId: { in: [f.org, f.enOrg] }, entity: 'TeacherPasswordReset', entityId: { in: [teacherId, foreignTeacherId] } } })).toMatchObject([{ actorId, action: 'requested', metadata: { subjectUserId: f.user } }])
    expect(await db.verification.count({ where: { identifier } })).toBe(1)
    expect(await db.verification.count({ where: { identifier: 'reset_pwd_' + contactEmail } })).toBe(0)
    expect(await db.emailDispatch.findFirst({ where: { userId: f.user } })).toMatchObject({ scope: 'ACCOUNT', organizationId: null, state: 'SENT', deliveredAt: null })
  })
  it('does not choose an account when Instructor and Staff links conflict', async () => {
    await db.instructorProfile.update({ where: { id: teacherId }, data: { userId: actorId } })
    expect(await issuer.request(subject(), source)).toEqual({ outcome: 'NOT_FOUND' })
    await noCredential()
  })
  it('does not infer a login from a matching contact email when there is no account link', async () => {
    await db.staffProfile.update({ where: { id: staffId }, data: { userId: null, email: f.recipient } })
    expect(await issuer.request(subject(), source)).toEqual({ outcome: 'NOT_FOUND' })
    await noCredential()
  })
  it.each(['foreign', 'deleted-teacher', 'deleted-staff', 'revoked-target-membership', 'disabled-target'] as const)('does not issue for %s', async kind => {
    if (kind === 'deleted-teacher') await db.instructorProfile.update({ where: { id: teacherId }, data: { deletedAt: new Date() } })
    if (kind === 'deleted-staff') await db.staffProfile.update({ where: { id: staffId }, data: { deletedAt: new Date() } })
    if (kind === 'revoked-target-membership') await db.membership.update({ where: { id: targetMembershipId }, data: { deletedAt: new Date() } })
    if (kind === 'disabled-target') await db.user.update({ where: { id: f.user }, data: { disabledAt: new Date() } })
    expect(await issuer.request({ ...subject(), teacherId: kind === 'foreign' ? foreignTeacherId : teacherId }, source)).toEqual({ outcome: 'NOT_FOUND' })
    await noCredential()
  })
  it.each(['expired-session', 'disabled-actor', 'wrong-session-user'] as const)('rejects %s before creating a credential', async kind => {
    if (kind === 'expired-session') await db.session.update({ where: { id: sessionId }, data: { expiresAt: new Date(Date.now() - 1000) } })
    if (kind === 'disabled-actor') await db.user.update({ where: { id: actorId }, data: { disabledAt: new Date() } })
    if (kind === 'wrong-session-user') await db.session.update({ where: { id: sessionId }, data: { userId: f.user } })
    try { await expect(issuer.request(subject(), source)).rejects.toMatchObject({ code: 'RESET_SESSION_UNAVAILABLE' }); await noCredential() }
    finally { if (kind === 'wrong-session-user') await db.session.update({ where: { id: sessionId }, data: { userId: actorId } }) }
  })
  it('rechecks revoked permission even when the initial request cache still grants ADMIN', async () => {
    const previous = requestPermissionStore.getStore()
    requestPermissionStore.enterWith(new Map([[actorId + ':' + f.org, ['*']]]))
    try {
      await db.membership.update({ where: { id: actorMembershipId }, data: { role: 'INSTRUCTOR' } })
      await expect(issuer.request(subject(), source)).rejects.toMatchObject({ name: 'ForbiddenError' })
      await noCredential()
    } finally { requestPermissionStore.enterWith(previous ?? new Map()) }
  })
  it('serializes concurrent Teacher requests into one token and one provider request', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => issuer.request(subject(), source)))
    expect(results.filter(row => row.outcome === 'QUEUED')).toHaveLength(1)
    expect(results.filter(row => row.outcome === 'SUPPRESSED')).toHaveLength(7)
    expect(await db.auditLogBusiness.count({ where: { organizationId: { in: [f.org, f.enOrg] }, entity: 'TeacherPasswordReset', entityId: { in: [teacherId, foreignTeacherId] } } })).toBe(1)
    expect(await db.verification.count({ where: { identifier } })).toBe(1)
    expect(await db.emailDispatch.count({ where: { userId: f.user } })).toBe(1)
    expect(f.wire).toHaveLength(1)
  })
  it('rechecks session expiry after an observed membership lock wait', async () => {
    const expiresAt = Date.now() + 1500
    await db.session.update({ where: { id: sessionId }, data: { expiresAt: new Date(expiresAt) } })
    let release!: () => void, held!: () => void, blockerPid = 0
    const ready = new Promise<void>(resolve => { held = resolve }), hold = new Promise<void>(resolve => { release = resolve })
    const locker = owner.$transaction(async tx => {
      blockerPid = (await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() pid`)[0]!.pid
      await tx.$queryRaw`SELECT id FROM memberships WHERE id=${targetMembershipId} FOR UPDATE`
      held()
      await hold
    }, { timeout: 5000 })
    let settled: PromiseSettledResult<unknown>[] = []
    let pending: Promise<{ error: unknown } | { result: unknown }> | undefined
    try {
      await Promise.race([ready, locker.then(() => { throw new Error('Membership lock ended before ready') })])
      pending = issuer.request(subject(), source).then(result => ({ result }), error => ({ error }))
      const observeDeadline = Date.now() + 1000
      while (true) {
        const blocked = await db.$queryRaw<Array<{ pid: number }>>`SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND ${blockerPid}=ANY(pg_blocking_pids(pid))`
        if (blocked.length) break
        if (Date.now() >= observeDeadline) throw new Error('Did not observe the actual issuance wait')
        await new Promise(resolve => setTimeout(resolve, 20))
      }
      // This is the expiry being tested, after proving the issuer already reached its locked mutation.
      while (Date.now() <= expiresAt) await new Promise(resolve => setTimeout(resolve, 20))
    } finally {
      release()
      settled = await Promise.allSettled([locker, ...(pending ? [pending] : [])])
    }
    for (const result of settled) if (result.status === 'rejected') throw result.reason
    const outcome = await pending
    expect(outcome).toMatchObject({ error: { code: 'RESET_SESSION_UNAVAILABLE' } })
    await noCredential()
  })
  it('fails closed if the Teacher profile is being edited, then succeeds after the owned transaction drains', async () => {
    let release!: () => void, held!: () => void
    const ready = new Promise<void>(resolve => { held = resolve }), hold = new Promise<void>(resolve => { release = resolve })
    const locker = owner.$transaction(async tx => { await tx.$queryRaw`SELECT id FROM instructor_profiles WHERE id=${teacherId} FOR UPDATE`; held(); await hold }, { timeout: 5000 })
    try {
      await Promise.race([ready, locker.then(() => { throw new Error('Profile lock ended before ready') })])
      await expect(issuer.request(subject(), source)).rejects.toMatchObject({ code: 'RESET_IDENTITY_BUSY', status: 409 })
      await noCredential()
    } finally { release(); await locker }
    expect((await issuer.request(subject(), source)).outcome).toBe('QUEUED')
    expect(f.wire).toHaveLength(1)
  })
  it('rejects a Teacher request when delivery has no configured transport, before creating a credential', async () => {
    const unconfigured = new PasswordResetIssuer(issuer.origin, { ...f.runtime, transport: null })
    await expect(unconfigured.request(subject(), source)).rejects.toMatchObject({ code: 'RESET_PROVIDER_NOT_CONFIGURED', status: 503 })
    await noCredential()
    expect(await db.authRateLimit.count({ where: { key: { in: [subjectRate + ':cooldown', subjectRate + ':hour'] } } })).toBe(0)
  })
  it('fails promptly on a locked organization instead of waiting in the inverse staff-writer order', async () => {
    let release!: () => void, held!: () => void
    const ready = new Promise<void>(resolve => { held = resolve }), hold = new Promise<void>(resolve => { release = resolve })
    const locker = owner.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM organizations WHERE id=${f.org} FOR UPDATE`
      held()
      await hold
    }, { timeout: 5000 })
    let settled: PromiseSettledResult<unknown>[] = []
    let pending: Promise<{ result: unknown } | { error: unknown }> | undefined
    try {
      await Promise.race([ready, locker.then(() => { throw new Error('Organization lock ended before ready') })])
      pending = issuer.request(subject(), source).then(result => ({ result }), error => ({ error }))
      expect(await pending).toMatchObject({ error: { code: 'RESET_IDENTITY_BUSY', status: 409 } })
      await noCredential()
    } finally {
      release()
      settled = await Promise.allSettled([locker, ...(pending ? [pending] : [])])
    }
    for (const result of settled) if (result.status === 'rejected') throw result.reason
    expect((await issuer.request(subject(), source)).outcome).toBe('QUEUED')
    expect(f.wire).toHaveLength(1)
  })
  it('rolls back a real token and journal when the actor session expires after actual enqueue', async () => {
    const gate = 'teacher-reset-after-enqueue:' + suffix
    let release!: () => void, held!: () => void, blockerPid = 0
    const ready = new Promise<void>(resolve => { held = resolve }), hold = new Promise<void>(resolve => { release = resolve })
    const locker = owner.$transaction(async tx => {
      blockerPid = (await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() pid`)[0]!.pid
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${gate}))::text`
      held()
      await hold
    }, { timeout: 5000 })
    // Phase instrumentation only: every token, journal, authorization and provider method
    // remains the actual implementation. The owned advisory wait follows real enqueue.
    const instrumentedJournal = new Proxy(f.runtime.journal, { get(target, property) {
      if (property === 'enqueueInTransaction') return async (...args: Parameters<typeof target.enqueueInTransaction>) => {
        const queued = await target.enqueueInTransaction(...args)
        await args[0].$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${gate}))::text`
        return queued
      }
      const value: unknown = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    } })
    const instrumented = new PasswordResetIssuer(issuer.origin, { ...f.runtime, journal: instrumentedJournal })
    let settled: PromiseSettledResult<unknown>[] = []
    let pending: Promise<{ result: unknown } | { error: unknown }> | undefined
    try {
      await Promise.race([ready, locker.then(() => { throw new Error('Post-enqueue gate ended before ready') })])
      const expiresAt = Date.now() + 1500
      await db.session.update({ where: { id: sessionId }, data: { expiresAt: new Date(expiresAt) } })
      pending = instrumented.request(subject(), source).then(result => ({ result }), error => ({ error }))
      const observeDeadline = Date.now() + 1000
      while (true) {
        const blocked = await db.$queryRaw<Array<{ pid: number }>>`SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND ${blockerPid}=ANY(pg_blocking_pids(pid))`
        if (blocked.length) break
        if (Date.now() >= observeDeadline) throw new Error('Did not observe the actual post-enqueue advisory wait')
        await new Promise(resolve => setTimeout(resolve, 20))
      }
      while (Date.now() <= expiresAt) await new Promise(resolve => setTimeout(resolve, 20))
    } finally {
      release()
      settled = await Promise.allSettled([locker, ...(pending ? [pending] : [])])
    }
    for (const result of settled) if (result.status === 'rejected') throw result.reason
    expect(await pending).toMatchObject({ error: { code: 'RESET_SESSION_UNAVAILABLE', status: 401 } })
    await noCredential()
    expect(await db.authRateLimit.count({ where: { key: { in: [subjectRate + ':cooldown', subjectRate + ':hour'] } } })).toBe(0)
  })

})
