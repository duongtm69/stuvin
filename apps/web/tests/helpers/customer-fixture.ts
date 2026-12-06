import { randomUUID, createHash, createHmac } from 'node:crypto'
import { Prisma, platformPrisma as db } from '@stuvin/db'

export const isolatedCustomerFixtureEnabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin'
      && urls.every(url => ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()

/** Explicit PostgreSQL fixtures only. Never used by application runtime or shared source DB. */
export function customerFixture() {
  const suffix = randomUUID().replaceAll('-', ''), organizationId = `customer_fixture_${suffix}`
  const userId = `customer_member_${suffix}`, outsiderId = `customer_outsider_${suffix}`, staffId = `customer_staff_${suffix}`
  const email = `${userId}@example.invalid`, outsiderEmail = `${outsiderId}@example.invalid`, users = [userId, outsiderId, staffId]
  const scope = { organizationId }
  const state = { organizationId, userId, outsiderId, staffId, email, outsiderEmail, customerId: '', instructorId: '', sessionId: '', scheduleId: '', cookie: '', postIds: [] as string[], db }
  let pendingSetup: Promise<void> | undefined
  async function cleanup() {
    if (!isolatedCustomerFixtureEnabled) throw new Error('Customer cleanup requires isolated local PostgreSQL roles')
    // Vitest timeout does not cancel an in-flight Prisma query. Drain setup
    // before deleting parents so a late child INSERT cannot race teardown.
    await pendingSetup?.catch(() => {})
    await db.appActivation.deleteMany({ where: scope })
    await db.auditLogBusiness.deleteMany({ where: scope })
    await db.communityRateLimitHit.deleteMany({ where: scope })
    await db.communityReaction.deleteMany({ where: scope }); await db.communityComment.deleteMany({ where: scope }); await db.communityPostAudience.deleteMany({ where: scope }); await db.communityPostRevision.deleteMany({ where: scope }); await db.communityPost.deleteMany({ where: scope })
    await db.onlineCheckoutSession.deleteMany({ where: scope }); await db.enrollment.deleteMany({ where: scope }); await db.classSession.deleteMany({ where: scope }); await db.classSchedule.deleteMany({ where: scope })
    await db.customerPortalAccess.deleteMany({ where: scope }); await db.customerProfile.deleteMany({ where: scope }); await db.instructorProfile.deleteMany({ where: scope }); await db.staffProfile.deleteMany({ where: scope })
    await db.room.deleteMany({ where: scope }); await db.location.deleteMany({ where: scope }); await db.membership.deleteMany({ where: scope })
    await db.organization.deleteMany({ where: { id: organizationId } }); await db.user.deleteMany({ where: { id: { in: users } } })
  }
  async function buildFixture() {
    if (!isolatedCustomerFixtureEnabled) throw new Error('Customer fixtures require isolated local PostgreSQL roles')
    // Keep every fixture row atomic so setup failure cannot leave a partial studio.
    await db.$transaction(async (tx) => {
      await tx.organization.create({ data: { id: organizationId, slug: organizationId, name: 'STUVIN Fixture Studio', timezone: 'Asia/Ho_Chi_Minh' } })
      await tx.user.createMany({ data: users.map(id => ({ id, name: `STUVIN ${id}`, email: `${id}@example.invalid` })) })
      const token = randomUUID(), secret = process.env.BETTER_AUTH_SECRET || 'dev_secret_replace_in_production'
      await tx.session.create({ data: { userId, token, expiresAt: new Date(Date.now() + 3600000) } })
      state.cookie = `better-auth.session_token=${token}.${encodeURIComponent(createHmac('sha256', secret).update(token).digest('base64'))}`
      state.customerId = (await tx.customerProfile.create({ data: { organizationId, userId, email, fullName: 'STUVIN Fixture Member' } })).id
      await tx.customerPortalAccess.create({ data: { organizationId, userId, customerProfileId: state.customerId } })
      const staff = await tx.staffProfile.create({ data: { organizationId, userId: staffId, fullName: 'STUVIN Fixture Coach' } })
      state.instructorId = (await tx.instructorProfile.create({ data: { organizationId, staffProfileId: staff.id, fullName: 'STUVIN Fixture Coach' } })).id
      const location = await tx.location.create({ data: { organizationId, name: 'STUVIN Stored Location', address: 'Fixture address' } })
      const room = await tx.room.create({ data: { organizationId, locationId: location.id, name: 'STUVIN Stored Room', capacity: 6 } })
      const startAt = new Date(Date.now() + 48 * 3600000), endAt = new Date(startAt.getTime() + 3600000)
      state.scheduleId = (await tx.classSchedule.create({ data: { organizationId, name: 'STUVIN Stored Class', instructorProfileId: state.instructorId, locationId: location.id, roomId: room.id, startAt, endAt, maxCapacity: 6, enrollmentFeeAmount: 125000, enrollmentFeeCurrency: 'VND' } })).id
      state.sessionId = (await tx.classSession.create({ data: { organizationId, classScheduleId: state.scheduleId, startsAt: startAt, endsAt: endAt } })).id
      await tx.enrollment.create({ data: { organizationId, customerProfileId: state.customerId, classScheduleId: state.scheduleId, classSessionId: state.sessionId, status: 'BOOKED' } })
      // Keep the same five published posts and constraints while avoiding twenty
      // separate network round trips inside the original transaction deadline.
      const publishedAt = Array.from({ length: 5 }, (_, index) => new Date(Date.now() - index * 60000))
      const indices = new Map(publishedAt.map((date, index) => [date.getTime(), index]))
      const posts = await tx.communityPost.createManyAndReturn({
        data: publishedAt.map(date => ({ organizationId, authorStaffProfileId: staff.id, status: 'PUBLISHED' as const, publishedAt: date })),
        select: { id: true, publishedAt: true },
      })
      const indexOf = (post: typeof posts[number]) => {
        const index = post.publishedAt === null ? undefined : indices.get(post.publishedAt.getTime())
        if (index === undefined) throw new Error('Fixture publication timestamp was not returned faithfully')
        return index
      }
      // INSERT RETURNING order is not an authority for fixture ordering.
      posts.sort((left, right) => indexOf(left) - indexOf(right))
      const revisions = await tx.communityPostRevision.createManyAndReturn({
        data: posts.map(post => {
          const index = indexOf(post)
          return { organizationId, postId: post.id, revisionNumber: 1, title: `STUVIN Stored Post ${index}`, body: `STUVIN stored content ${index}`, checksum: createHash('sha256').update(`${organizationId}:${index}`).digest('hex'), createdByStaffProfileId: staff.id }
        }),
        select: { id: true, postId: true },
      })
      const linked = await tx.$executeRaw(Prisma.sql`
        UPDATE community_posts AS post SET "currentRevisionId"=assigned.revision_id
        FROM (VALUES ${Prisma.join(revisions.map(revision => Prisma.sql`(${revision.postId}::text,${revision.id}::text)`))}) AS assigned(post_id,revision_id)
        WHERE post.id=assigned.post_id AND post."organizationId"=${organizationId}
      `)
      if (posts.length !== 5 || revisions.length !== 5 || linked !== 5) throw new Error('Incomplete community fixture graph')
      await tx.communityPostAudience.createMany({ data: posts.map(post => ({ organizationId, postId: post.id, audienceType: 'ALL_ACTIVE_CUSTOMERS' as const })) })
      state.postIds = posts.map(post => post.id)
    })
  }
  function setup() {
    pendingSetup ??= buildFixture()
    return pendingSetup
  }
  return { state, setup, cleanup }
}
