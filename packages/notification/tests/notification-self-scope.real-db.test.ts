import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma, platformPrisma, withTenantContext } from '@stuvin/db'
import { NotificationRepository } from '../src/notification.repository.ts'
import type { TenantContext } from '../src/notification.types.ts'

const enabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin'
      && urls.every(url => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()

describe.skipIf(!enabled)('Notification self scope with actual app-role PostgreSQL RLS', () => {
  const suffix = randomUUID().replaceAll('-', '')
  const orgA = `notif_self_a_${suffix}`, orgB = `notif_self_b_${suffix}`
  const userA = `notif_self_user_a_${suffix}`, userB = `notif_self_user_b_${suffix}`
  const ctx: TenantContext = { organizationId: orgA, userId: userA, role: 'MEMBER', permissions: ['notification.read'] }
  const fixtures: Record<string, string> = {}

  beforeAll(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    await platformPrisma.organization.createMany({ data: [orgA, orgB].map(id => ({ id, slug: id, name: 'STUVIN notification self-scope test' })) })
    await platformPrisma.user.createMany({ data: [userA, userB].map(id => ({ id, name: 'STUVIN recipient', email: `${id}@example.invalid` })) })
    const profile = await platformPrisma.customerProfile.create({ data: { organizationId: orgA, fullName: 'STUVIN private profile', userId: userB } })
    for (const kind of ['own', 'other', 'profile', 'broadcast', 'deleted', 'other-studio']) {
      const row = await platformPrisma.notification.create({ data: {
        organizationId: kind === 'other-studio' ? orgB : orgA,
        type: 'CUSTOMER_MESSAGE', title: 'STUVIN private notification', body: 'Scoped recipient content',
        recipientUserId: ['own', 'deleted', 'other-studio'].includes(kind) ? userA : kind === 'other' ? userB : null,
        recipientCustomerProfileId: kind === 'profile' ? profile.id : null,
        ...(kind === 'deleted' ? { deletedAt: new Date() } : {}),
      } })
      fixtures[kind] = row.id
    }
  })

  afterAll(async () => {
    const where = { organizationId: { in: [orgA, orgB] } }
    await platformPrisma.notification.deleteMany({ where })
    await platformPrisma.customerProfile.deleteMany({ where })
    await platformPrisma.user.deleteMany({ where: { id: { in: [userA, userB] } } })
    await platformPrisma.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
  })

  it('returns only the requested user recipient, excluding null recipients and deleted records', async () => {
    const rows = await withTenantContext(orgA, tx => new NotificationRepository(tx).findUserNotifications(ctx, userA))
    expect(rows.map(row => row.id)).toEqual([fixtures.own])
  })

  it.each(['other', 'profile', 'broadcast', 'deleted', 'other-studio'])('does not mark a %s notification as read by guessed ID', async kind => {
    await expect(withTenantContext(orgA, tx => new NotificationRepository(tx).markNotificationAsRead(ctx, fixtures[kind]!))).rejects.toThrow(/not found or not owned/)
    expect((await platformPrisma.notification.findUniqueOrThrow({ where: { id: fixtures[kind]! } })).readAt).toBeNull()
  })

  it('preserves the first read timestamp across concurrent requests and later retries', async () => {
    const [first, second] = await Promise.all([0, 1].map(() => withTenantContext(orgA, tx =>
      new NotificationRepository(tx).markNotificationAsRead(ctx, fixtures.own!),
    )))
    expect(first?.readAt).toBeInstanceOf(Date)
    expect(second?.readAt).toEqual(first?.readAt)
    const retried = await withTenantContext(orgA, tx => new NotificationRepository(tx).markNotificationAsRead(ctx, fixtures.own!))
    expect(retried.readAt).toEqual(first?.readAt)
  })

  it('requires a nonempty authenticated recipient for a read mutation', async () => {
    await expect(withTenantContext(orgA, tx => new NotificationRepository(tx).markNotificationAsRead({ ...ctx, userId: '' }, fixtures.own!))).rejects.toThrow(/authenticated/)
  })

  it('does not leak transaction tenant state back into ordinary app-role queries', async () => {
    await withTenantContext(orgA, tx => new NotificationRepository(tx).findUserNotifications(ctx, userA))
    expect(await prisma.notification.findMany({ where: { id: { in: Object.values(fixtures) } } })).toEqual([])
  })
})
