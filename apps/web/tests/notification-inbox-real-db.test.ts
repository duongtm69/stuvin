import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { platformPrisma as db, prisma, PrismaClient, withTenantContext } from '@stuvin/db'

let userId = '', sessionEmail = ''
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@stuvin/auth', async importOriginal => {
  const actual = await importOriginal<typeof import('@stuvin/auth')>()
  return { ...actual, auth: { api: { getSession: async () => userId ? { user: { id: userId, email: sessionEmail } } : null } } }
})
import { GET as list, POST as create } from '../app/api/notifications/route'
import { POST as read } from '../app/api/notifications/read/route'
import { GET as customerList, POST as customerRead } from '../app/api/customer/notifications/route'
import { discoverNotificationScope, listPersonalNotifications, markPersonalNotificationsRead } from '../lib/notification-inbox'

const enabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[0]?.username === 'stuvin' && urls[1]?.username === 'stuvin_app'
      && urls[2]?.username === 'stuvin_platform_admin' && urls.every(url => ['localhost', '127.0.0.1'].includes(url.hostname)
        && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()

// Session is controlled. PostgreSQL, RBAC, RLS and transaction semantics are real.
describe.skipIf(!enabled)('Shared/customer notification API with PostgreSQL and recipient authorization', () => {
  const suffix = randomUUID().replaceAll('-', '')
  const orgA = `notify_api_a_${suffix}`, orgB = `notify_api_b_${suffix}`, orgC = `notify_api_c_${suffix}`
  const actor = `notify_api_user_${suffix}`, other = `notify_api_other_${suffix}`, staff = `notify_api_staff_${suffix}`
  const profileIds: Record<string, string> = {}, ids: Record<string, string> = {}
  let staffMembership = '', actorMembership = ''
  const owner = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const guard = `notify_api_role_${suffix}`, fault = `notify_api_fault_${suffix}`
  const request = (path = '/api/notifications', body?: unknown, headers: Record<string, string> = {}) => new NextRequest(`http://localhost:4000${path}`, {
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }), headers: { 'content-type': 'application/json', ...headers },
  })
  const readId = (id: string, customer = false) => (customer ? customerRead : read)(request('/api/notifications/read', { notificationId: id }))
  const createBody = () => ({ organizationId: orgA, recipientCustomerProfileId: profileIds.a!, type: 'CLASS_REMINDER', title: 'STUVIN Private Class', body: 'Recorded class reminder' })
  const send = (body: unknown = createBody(), key = randomUUID(), headers: Record<string, string> = {}) => create(request('/api/notifications', body, { 'idempotency-key': key, ...headers }))

  beforeAll(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    await db.organization.createMany({ data: [orgA, orgB, orgC].map(id => ({ id, slug: id, name: 'STUVIN notification boundary certification' })) })
    await db.user.createMany({ data: [actor, other, staff].map(id => ({ id, name: 'STUVIN notification recipient', email: `${id}@example.invalid` })) })
    for (const [key, organizationId, linkedUser] of [['a', orgA, actor], ['b', orgB, actor], ['other', orgA, other], ['email-only', orgC, null]] as const) {
      profileIds[key] = (await db.customerProfile.create({ data: { organizationId, fullName: 'STUVIN profile', userId: linkedUser, email: `${actor}@example.invalid` } })).id
    }
    staffMembership = (await db.membership.create({ data: { organizationId: orgC, userId: staff, role: 'ADMIN' } })).id
    actorMembership = (await db.membership.create({ data: { organizationId: orgA, userId: actor, role: 'INSTRUCTOR' } })).id
    for (const [key, organizationId, recipientUserId, profileId] of [
      ['own-a', orgA, actor, null], ['profile-a', orgA, null, profileIds.a!], ['profile-b', orgB, null, profileIds.b!],
      ['private', orgA, other, profileIds.other!], ['dual-conflict', orgA, other, profileIds.a!],
      ['broadcast', orgA, null, null], ['foreign', orgC, actor, null], ['deleted', orgA, actor, null], ['staff', orgC, staff, null],
    ] as const) {
      ids[key] = (await db.notification.create({ data: {
        organizationId, recipientUserId, recipientCustomerProfileId: profileId,
        title: 'STUVIN private notification', type: 'CLASS_REMINDER', body: key,
        ...(key === 'deleted' ? { deletedAt: new Date() } : {}),
      } })).id
    }
    await owner.$executeRawUnsafe(`CREATE FUNCTION ${guard}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId" IN ('${orgA}','${orgB}','${orgC}') AND current_user <> 'stuvin_app' AND (TG_OP = 'INSERT' OR NEW."readAt" IS DISTINCT FROM OLD."readAt") THEN RAISE EXCEPTION 'STUVIN notification content requires app role'; END IF; RETURN NEW; END $$`)
    await owner.$executeRawUnsafe(`CREATE TRIGGER ${guard} BEFORE INSERT OR UPDATE ON notifications FOR EACH ROW EXECUTE FUNCTION ${guard}()`)
  })
  beforeEach(async () => {
    userId = actor; sessionEmail = `${actor}@example.invalid`
    await owner.$executeRawUnsafe(`ALTER TABLE notifications DISABLE TRIGGER ${guard}`)
    try { await db.notification.updateMany({ where: { id: { in: Object.values(ids) } }, data: { readAt: null } }) }
    finally { await owner.$executeRawUnsafe(`ALTER TABLE notifications ENABLE TRIGGER ${guard}`) }
    await db.customerProfile.updateMany({ where: { id: { in: Object.values(profileIds) } }, data: { status: 'ACTIVE', deletedAt: null } })
    await db.membership.updateMany({ where: { id: { in: [staffMembership, actorMembership] } }, data: { deletedAt: null } })
  })
  afterAll(async () => {
    await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${guard} ON notifications`)
    await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${guard}()`)
    const where = { organizationId: { in: [orgA, orgB, orgC] } }
    await db.notificationDelivery.deleteMany({ where }); await db.notification.deleteMany({ where })
    await db.auditLogBusiness.deleteMany({ where }); await db.customerProfile.deleteMany({ where })
    await db.membership.deleteMany({ where }); await db.organization.deleteMany({ where: { id: { in: [orgA, orgB, orgC] } } })
    await db.user.deleteMany({ where: { id: { in: [actor, other, staff] } } }); await owner.$disconnect()
  })

  it.each([false, true])('lists only owned personal records at all linked studios (customer=%s)', async customer => {
    const response = await (customer ? customerList : list)(request())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.notifications.map((row: { id: string }) => row.id).sort()).toEqual([ids['own-a'], ids['profile-a'], ids['profile-b']].sort())
    expect(body.unreadCount).toBe(3)
  })
  it('does not associate a matching email with a profile that has no authenticated user link', async () => {
    expect((await list(request(`/?organizationId=${orgC}`))).status).toBe(403)
    expect((await customerList(request(`/?organizationId=${orgC}`))).status).toBe(403)
  })
  it('accepts studio selection only when all supplied selectors agree', async () => {
    const selected = await list(request(`/?organizationId=${orgB}`))
    expect((await selected.json()).notifications.map((row: { id: string }) => row.id)).toEqual([ids['profile-b']])
    expect((await list(request(`/?organizationId=${orgB}`, undefined, { 'x-tenant-id': orgA }))).status).toBe(400)
  })
  it('counts all unread notifications while returning only the globally newest thirty', async () => {
    const batch = Array.from({ length: 35 }, (_, index) => ({
      id: `notify_api_batch_${suffix}_${index}`, organizationId: index % 2 ? orgA : orgB, recipientUserId: actor,
      type: 'CLASS_REMINDER', title: 'STUVIN unread-count fixture', body: 'Count beyond page size',
      createdAt: new Date(Date.UTC(2034, 0, 1, 0, index)),
    }))
    try {
      for (const org of [orgA, orgB]) await withTenantContext(org, tx => tx.notification.createMany({ data: batch.filter(row => row.organizationId === org) }))
      const response = await list(request())
      const data = await response.json()
      expect(data.notifications).toHaveLength(30)
      expect(data.unreadCount).toBe(38)
      expect(data.notifications.map((row: { id: string }) => row.id)).toEqual(batch.slice().reverse().slice(0, 30).map(row => row.id))
    } finally { await db.notification.deleteMany({ where: { id: { in: batch.map(row => row.id) } } }) }
  })
  it('supports an actual staff membership without granting customer-only access', async () => {
    userId = staff
    expect((await (await list(request())).json()).notifications.map((row: { id: string }) => row.id)).toEqual([ids.staff])
    expect((await (await customerList(request())).json()).notifications).toEqual([])
    await db.membership.update({ where: { id: staffMembership }, data: { deletedAt: new Date() } })
    expect((await (await list(request())).json()).notifications).toEqual([])
  })
  it.each(['private', 'dual-conflict', 'broadcast', 'foreign', 'deleted', 'does-not-exist'])('rejects a guessed %s notification without mutating it', async kind => {
    const id = ids[kind] ?? 'missing-notification'
    expect((await readId(id)).status).toBe(404)
    expect((await readId(id, true)).status).toBe(404)
    if (ids[kind]) expect((await db.notification.findUniqueOrThrow({ where: { id } })).readAt).toBeNull()
  })
  it('marks owned records with app-role RLS and preserves the first read timestamp under concurrency', async () => {
    const responses = await Promise.all([readId(ids['profile-b']!), readId(ids['profile-b']!, true)])
    expect(responses.map(response => response.status)).toEqual([200, 200])
    const first = (await db.notification.findUniqueOrThrow({ where: { id: ids['profile-b']! } })).readAt
    expect(first).toBeInstanceOf(Date)
    expect((await readId(ids['profile-b']!)).status).toBe(200)
    expect((await db.notification.findUniqueOrThrow({ where: { id: ids['profile-b']! } })).readAt).toEqual(first)
  })
  it('marks all only in the selected studio and leaves private/deleted/broadcast rows unchanged', async () => {
    expect((await read(request(`/?organizationId=${orgA}`, {}))).status).toBe(200)
    const rows = await db.notification.findMany({ where: { id: { in: Object.values(ids) }, readAt: { not: null } } })
    expect(rows.map(row => row.id).sort()).toEqual([ids['own-a'], ids['profile-a']].sort())
  })
  it('revalidates a profile revoked after cross-studio discovery', async () => {
    const scope = await discoverNotificationScope(actor, request(), true)
    await db.customerProfile.update({ where: { id: profileIds.b! }, data: { userId: other } })
    try {
      expect((await listPersonalNotifications(scope, 100)).notifications.map(row => row.id)).not.toContain(ids['profile-b'])
      await expect(markPersonalNotificationsRead(scope, ids['profile-b']!)).rejects.toMatchObject({ status: 404 })
    } finally { await db.customerProfile.update({ where: { id: profileIds.b! }, data: { userId: actor } }) }
  })
  it('does not continue customer access after profile archive', async () => {
    await db.customerProfile.update({ where: { id: profileIds.b! }, data: { status: 'ARCHIVED' } })
    expect((await customerList(request(`/?organizationId=${orgB}`))).status).toBe(403)
    expect((await readId(ids['profile-b']!)).status).toBe(404)
  })
  it('keeps personal history available to an inactive customer whose user/profile association is still valid', async () => {
    await db.customerProfile.update({ where: { id: profileIds.b! }, data: { status: 'INACTIVE' } })
    const response = await customerList(request(`/?organizationId=${orgB}`))
    expect(response.status).toBe(200)
    expect((await response.json()).notifications.map((row: { id: string }) => row.id)).toEqual([ids['profile-b']])
  })
  it.each([null, [], { notificationId: '' }, { notificationId: 'fixture-id', markAll: true }, { markAll: false }])('rejects malformed read input %#', async body => {
    expect((await read(request('/', body))).status).toBe(400)
    expect((await customerRead(request('/', body))).status).toBe(400)
  })
  it.each(['list', 'customer-list', 'read', 'customer-read', 'create'])('requires an authenticated session for %s', async action => {
    userId = ''
    const response = action === 'list' ? await list(request()) : action === 'customer-list' ? await customerList(request())
      : action === 'read' ? await readId(ids['own-a']!) : action === 'customer-read' ? await readId(ids['own-a']!, true) : await send()
    expect(response.status).toBe(401)
  })
  it('denies a customer or instructor creating studio notifications without notification.write', async () => {
    expect((await send()).status).toBe(403)
  })
  it('permits an OPERATOR only after the explicit persisted notification.write grant exists', async () => {
    const grant = await db.rolePermission.findUnique({ where: { role_permissionKey: { role: 'OPERATOR', permissionKey: 'notification.write' } } })
    expect(grant).not.toBeNull()
    await db.membership.update({ where: { id: actorMembership }, data: { role: 'OPERATOR' } })
    try {
      const response = await send()
      expect(response.status).toBe(201)
    } finally { await db.membership.update({ where: { id: actorMembership }, data: { role: 'INSTRUCTOR' } }) }
  })
  it('creates notification, durable IN_APP delivery and audit atomically with a real authorized staff actor', async () => {
    userId = staff
    const response = await send({ ...createBody(), organizationId: orgC, recipientCustomerProfileId: profileIds['email-only']! })
    expect(response.status).toBe(201)
    const row = (await response.json()).notification
    expect(await db.notificationDelivery.findFirst({ where: { organizationId: orgC, notificationId: row.id } })).toMatchObject({ channel: 'IN_APP', provider: 'INTERNAL', status: 'PENDING' })
    expect(await db.auditLogBusiness.count({ where: { entityId: row.id, action: 'NOTIFICATION_CREATED' } })).toBe(1)
  })
  it('deduplicates concurrent creation and rejects reuse with another payload', async () => {
    userId = staff
    const key = randomUUID(), body = { ...createBody(), organizationId: orgC, recipientCustomerProfileId: profileIds['email-only']! }
    const responses = await Promise.all([send(body, key), send(body, key)])
    expect(responses.map(response => response.status).sort()).toEqual([200, 201])
    const ids = await Promise.all(responses.map(async response => (await response.json()).notification.id))
    expect(new Set(ids).size).toBe(1)
    expect(await db.notificationDelivery.count({ where: { notificationId: ids[0] } })).toBe(1)
    expect((await send({ ...body, body: 'Different content' }, key)).status).toBe(409)
  })
  it('requires an explicit recipient and idempotency key, rejecting cross-studio recipients', async () => {
    userId = staff
    expect((await send({ ...createBody(), organizationId: orgC })).status).toBe(404)
    expect((await send({ organizationId: orgC, type: 'GENERAL', title: 'STUVIN', body: 'Body' })).status).toBe(400)
    expect((await create(request('/', createBody()))).status).toBe(400)
    expect((await send({ ...createBody(), organizationId: orgC }, randomUUID(), { 'x-tenant-id': orgA })).status).toBe(400)
  })
  it('rolls back notification and delivery when the required audit cannot be persisted', async () => {
    userId = staff
    const title = `STUVIN audit rollback ${suffix}`
    try {
      await owner.$executeRawUnsafe(`CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId" = '${orgC}' AND NEW.action = 'NOTIFICATION_CREATED' THEN RAISE EXCEPTION 'STUVIN isolated notification audit fault'; END IF; RETURN NEW; END $$`)
      await owner.$executeRawUnsafe(`CREATE TRIGGER ${fault} BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION ${fault}()`)
      expect((await send({ ...createBody(), organizationId: orgC, recipientCustomerProfileId: profileIds['email-only']!, title })).status).toBe(500)
      expect(await db.notification.count({ where: { organizationId: orgC, title } })).toBe(0)
    } finally {
      await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${fault} ON audit_logs_business`)
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`)
    }
  })
})
