import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { platformPrisma as db, prisma } from '@stuvin/db'

let userId = '', organizationId = ''
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@/lib/tenant', () => ({ requireTenant: async () => ({ organizationId }) }))
vi.mock('@stuvin/auth', async importOriginal => {
  const actual = await importOriginal<typeof import('@stuvin/auth')>()
  return { ...actual, auth: { api: { getSession: async () => userId ? { user: { id: userId } } : null } } }
})

import { GET as list } from '../app/api/me/notifications/route'
import { PATCH as read } from '../app/api/me/notifications/[id]/read/route'
import { POST as readAll } from '../app/api/me/notifications/read-all/route'
import { GET as preferences, PUT as updatePreferences } from '../app/api/me/notification-preferences/route'

const enabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin'
      && urls.every(url => ['127.0.0.1', 'localhost'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()

// Only the session adapter and tenant selection are controlled; authorization, DB and RLS are real.
describe.skipIf(!enabled)('Personal notification routes with real PostgreSQL, RBAC and tenant RLS', () => {
  const suffix = randomUUID().replaceAll('-', '')
  const orgA = `me_notify_a_${suffix}`, orgB = `me_notify_b_${suffix}`
  const actor = `me_notify_actor_${suffix}`, otherUser = `me_notify_other_${suffix}`
  const ids: Record<string, string> = {}
  let membershipId = ''
  const request = () => new NextRequest('http://localhost:4000/api/me/notifications')
  const mark = (id: string) => read(request(), { params: Promise.resolve({ id }) })
  const update = (body: unknown) => updatePreferences(new NextRequest('http://localhost:4000/api/me/notification-preferences', {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))

  beforeAll(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    await db.organization.createMany({ data: [orgA, orgB].map(id => ({ id, slug: id, name: 'STUVIN notification API certification' })) })
    await db.user.createMany({ data: [actor, otherUser].map(id => ({ id, name: 'STUVIN recipient', email: `${id}@example.invalid` })) })
    membershipId = (await db.membership.create({ data: { organizationId: orgA, userId: actor, role: 'ADMIN' } })).id
    const profile = await db.customerProfile.create({ data: { organizationId: orgA, fullName: 'STUVIN private profile', userId: otherUser } })
    for (const kind of ['own', 'other', 'profile', 'deleted', 'other-studio']) {
      ids[kind] = (await db.notification.create({ data: {
        organizationId: kind === 'other-studio' ? orgB : orgA,
        recipientUserId: kind === 'profile' ? null : kind === 'other' ? otherUser : actor,
        recipientCustomerProfileId: kind === 'profile' ? profile.id : null,
        title: 'STUVIN private notification', body: 'API recipient scope', type: 'CUSTOMER_MESSAGE',
        ...(kind === 'deleted' ? { deletedAt: new Date() } : {}),
      } })).id
    }
  })
  beforeEach(async () => {
    userId = actor
    organizationId = orgA
    await db.membership.update({ where: { id: membershipId }, data: { deletedAt: null } })
    await db.notification.updateMany({ where: { id: { in: Object.values(ids) } }, data: { readAt: null } })
    await db.userNotificationPreference.deleteMany({ where: { organizationId: orgA, userId: actor } })
  })
  afterAll(async () => {
    const where = { organizationId: { in: [orgA, orgB] } }
    await db.notification.deleteMany({ where })
    await db.userNotificationPreference.deleteMany({ where })
    await db.customerProfile.deleteMany({ where })
    await db.membership.deleteMany({ where })
    await db.user.deleteMany({ where: { id: { in: [actor, otherUser] } } })
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
  })

  it('lists only the current recipient and returns real persisted content through the factory', async () => {
    const response = await list(request())
    expect(response.status).toBe(200)
    expect((await response.json()).data.map((row: { id: string }) => row.id)).toEqual([ids.own])
  })
  it.each(['other', 'profile', 'deleted', 'other-studio'])('rejects marking a guessed %s ID as read', async kind => {
    expect((await mark(ids[kind]!)).status).toBe(404)
    expect((await db.notification.findUniqueOrThrow({ where: { id: ids[kind]! } })).readAt).toBeNull()
  })
  it('marks an owned notification and preserves the original read time on retry', async () => {
    expect((await mark(ids.own!)).status).toBe(200)
    const original = (await db.notification.findUniqueOrThrow({ where: { id: ids.own! } })).readAt
    expect((await mark(ids.own!)).status).toBe(200)
    expect((await db.notification.findUniqueOrThrow({ where: { id: ids.own! } })).readAt).toEqual(original)
  })
  it('marks all owned unread rows without changing private profile or deleted notifications', async () => {
    expect((await readAll(request())).status).toBe(200)
    const rows = await db.notification.findMany({ where: { id: { in: Object.values(ids) } } })
    expect(rows.filter(row => row.readAt !== null).map(row => row.id)).toEqual([ids.own])
  })
  const invoke = (action: string) => action === 'list' ? list(request()) : action === 'read' ? mark(ids.own!)
    : action === 'read-all' ? readAll(request()) : action === 'preferences' ? preferences(request())
      : update({ notificationType: 'CLASS_REMINDER', channel: 'EMAIL', enabled: false })

  it.each(['list', 'read', 'read-all', 'preferences', 'update-preferences'])('requires a session for %s', async action => {
    userId = ''
    const response = await invoke(action)
    expect(response.status).toBe(401)
  })
  it.each(['list', 'read', 'read-all', 'preferences', 'update-preferences'])('honors real membership revocation for %s', async action => {
    await db.membership.update({ where: { id: membershipId }, data: { deletedAt: new Date() } })
    const response = await invoke(action)
    expect(response.status).toBe(403)
    expect((await db.notification.findUniqueOrThrow({ where: { id: ids.own! } })).readAt).toBeNull()
  })
  it('does not accept another studio as the selected tenant without membership', async () => {
    organizationId = orgB
    expect((await list(request())).status).toBe(403)
    expect((await mark(ids['other-studio']!)).status).toBe(403)
    expect((await preferences(request())).status).toBe(403)
    expect((await update({ notificationType: 'CLASS_REMINDER', channel: 'PUSH', enabled: false })).status).toBe(403)
  })

  it('persists an actual self PUSH preference and returns it on reload', async () => {
    expect((await update({ notificationType: 'CLASS_REMINDER', channel: 'PUSH', enabled: false })).status).toBe(200)
    const response = await preferences(request())
    expect(response.status).toBe(200)
    expect((await response.json()).data.CLASS_REMINDER.push).toBe(false)
    expect(await db.userNotificationPreference.findFirst({ where: { organizationId: orgA, userId: actor } })).toMatchObject({
      channel: 'PUSH', enabled: false, notificationType: 'CLASS_REMINDER',
    })
  })

  it('commits a validated preference map to all four supported personal channels', async () => {
    expect((await update({ CLASS_REMINDER: { inApp: false, email: false, zalo: true, push: false } })).status).toBe(200)
    const rows = await db.userNotificationPreference.findMany({ where: { organizationId: orgA, userId: actor } })
    expect(rows).toHaveLength(4)
    expect(rows.map(row => row.channel).sort()).toEqual(['EMAIL', 'IN_APP', 'PUSH', 'ZALO'])
  })

  it('rejects a partially invalid preference map before storing any valid prefix', async () => {
    expect((await update({ CLASS_REMINDER: { email: false }, ENROLLMENT: { inApp: 'invalid' } })).status).toBe(400)
    expect(await db.userNotificationPreference.count({ where: { organizationId: orgA, userId: actor } })).toBe(0)
  })

  it('rejects a body that attempts to supply a different recipient identity', async () => {
    expect((await update({ notificationType: 'CLASS_REMINDER', channel: 'EMAIL', enabled: false, userId: otherUser })).status).toBe(400)
    expect(await db.userNotificationPreference.count({ where: { organizationId: orgA, userId: otherUser } })).toBe(0)
  })

  it('does not mutate Object.prototype when a notification type matches a prototype property', async () => {
    const before = Object.getOwnPropertyDescriptor(Object.prototype, 'push')
    expect((await update({ notificationType: '__proto__', channel: 'PUSH', enabled: false })).status).toBe(200)
    const response = await preferences(request())
    const payload = await response.json()
    expect(Object.hasOwn(payload.data, '__proto__')).toBe(true)
    expect(Object.getOwnPropertyDescriptor(payload.data, '__proto__')?.value).toMatchObject({ push: false })
    expect(Object.getOwnPropertyDescriptor(Object.prototype, 'push')).toEqual(before)
  })
})
