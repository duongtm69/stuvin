import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'

const isolated = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? ''),
      app = new URL(process.env.APP_DATABASE_URL ?? '')
    return (
      process.env.TEST_USE_APP_ROLE === 'true' &&
      [admin, app].every(
        (u) =>
          ['localhost', '127.0.0.1'].includes(u.hostname) &&
          /^\/stuvin_web_gate_[a-z0-9_]+$/.test(u.pathname),
      ) &&
      admin.pathname === app.pathname &&
      app.username === 'stuvin_app'
    )
  } catch {
    return false
  }
})()
let actor = '',
  tenantId = ''
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@/lib/tenant', () => ({
  requireTenant: async () => ({ organizationId: tenantId }),
}))
vi.mock('@stuvin/auth', async (original) => ({
  ...(await original<typeof import('@stuvin/auth')>()),
  auth: {
    api: { getSession: async () => (actor ? { user: { id: actor } } : null) },
  },
}))
import { GET } from '../app/api/billing/member-provider-events/route'
import { POST } from '../app/api/billing/member-provider-events/[id]/replay/route'

describe.skipIf(!isolated)(
  'Member provider event listing/replay with PostgreSQL app role and actual RBAC',
  () => {
    const db = new PrismaClient({
      datasources: { db: { url: process.env.DATABASE_URL ?? '' } },
    })
    const suffix = randomUUID().replaceAll('-', ''),
      org = `event_api_${suffix}`,
      orgB = `event_api_b_${suffix}`
    let owner = '',
      frontDesk = '',
      instructor = '',
      eventId = '',
      foreignId = '',
      outboxId = ''
    beforeAll(async () => {
      for (const id of [org, orgB])
        await db.organization.create({
          data: { id, slug: id, name: 'Event permission verification' },
        })
      for (const role of ['ADMIN', 'FRONT_DESK', 'INSTRUCTOR'] as const) {
        const user = await db.user.create({
          data: { name: role, email: `${role}_${suffix}@example.test` },
        })
        await db.membership.create({
          data: { userId: user.id, organizationId: org, role },
        })
        if (role === 'ADMIN') owner = user.id
        if (role === 'FRONT_DESK') frontDesk = user.id
        if (role === 'INSTRUCTOR') instructor = user.id
      }
      for (const id of [org, orgB]) {
        const saved = await db.memberProviderWebhookEvent.create({
          data: {
            organizationId: id,
            providerAccountId: 'acct_Api',
            providerEventId: `evt_${id}`,
            eventType: 'invoice.paid',
            livemode: false,
            apiVersion: '2025-02-24.acacia',
            providerCreatedAt: new Date(),
            providerObjectId: `in_${id}`,
            externalSubscriptionId: `sub_${id}`,
            payloadHash: '1'.repeat(64),
            processingStatus: 'DEAD_LETTER',
            lastErrorCode: 'PROVIDER_PAYMENT_REQUIRED',
          },
        })
        const outbox = await db.outboxEvent.create({
          data: {
            organizationId: id,
            eventType: 'member.stripe_webhook',
            aggregateType: 'MEMBER_PROVIDER_WEBHOOK_EVENT',
            aggregateId: saved.id,
            payload: { memberProviderWebhookEventId: saved.id },
            idempotencyKey: `member-stripe:${saved.id}`,
            status: 'DEAD_LETTER',
            attempts: 5,
            attemptCount: 5,
            lastError: 'Previous failure',
          },
        })
        if (id === org) {
          eventId = saved.id
          outboxId = outbox.id
        } else foreignId = saved.id
      }
      tenantId = org
      actor = owner
    }, 30_000)
    afterAll(async () => {
      const where = { organizationId: { in: [org, orgB] } }
      await db.auditLogBusiness.deleteMany({ where })
      await db.outboxEvent.deleteMany({ where })
      await db.memberProviderWebhookEvent.deleteMany({ where })
      await db.membership.deleteMany({ where })
      await db.organization.deleteMany({ where: { id: { in: [org, orgB] } } })
      await db.user.deleteMany({
        where: { id: { in: [owner, frontDesk, instructor] } },
      })
      await db.$disconnect()
    }, 30_000)
    const context = (id = eventId) => ({ params: Promise.resolve({ id }) })
    const request = (
      body: string | object = { reason: 'Provider payment reconciled' },
    ) =>
      new NextRequest(
        'http://localhost/api/billing/member-provider-events/x/replay',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-org-id': orgB },
          body: typeof body === 'string' ? body : JSON.stringify(body),
        },
      )

    it('lists only the authorized tenant, without payload/hash, despite a forged tenant header/query', async () => {
      const response = await GET(
        new NextRequest(
          `http://localhost/api/billing/member-provider-events?organizationId=${orgB}`,
          { headers: { 'x-org-id': orgB } },
        ),
      )
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('private, no-store')
      const json = await response.json()
      expect(json.events).toHaveLength(1)
      expect(json.events[0].id).toBe(eventId)
      expect(json.events[0]).not.toHaveProperty('payloadHash')
      expect(json.events[0]).not.toHaveProperty('providerObjectId')
    })
    it('denies an unauthenticated reader and an instructor through real permission checks', async () => {
      actor = ''
      expect(
        (
          await GET(
            new NextRequest(
              'http://localhost/api/billing/member-provider-events',
            ),
          )
        ).status,
      ).toBe(401)
      actor = instructor
      expect(
        (
          await GET(
            new NextRequest(
              'http://localhost/api/billing/member-provider-events',
            ),
          )
        ).status,
      ).toBe(403)
      expect((await POST(request(), context())).status).toBe(403)
      actor = owner
    })
    it('does not let front desk replay financial events using its normal operational permissions', async () => {
      actor = frontDesk
      expect((await POST(request(), context())).status).toBe(403)
      actor = owner
      expect(
        (await db.outboxEvent.findUniqueOrThrow({ where: { id: outboxId } }))
          .attemptCount,
      ).toBe(5)
    })
    it('rejects replay from another tenant and rejects forged JSON fields before resetting dispatch', async () => {
      expect((await POST(request(), context(foreignId))).status).toBe(404)
      expect(
        (
          await POST(
            request({ reason: 'Try another studio', organizationId: orgB }),
            context(),
          )
        ).status,
      ).toBe(400)
      expect((await POST(request({ reason: ' ' }), context())).status).toBe(400)
      expect((await POST(request('x'.repeat(2049)), context())).status).toBe(
        413,
      )
      expect(
        (await db.outboxEvent.findUniqueOrThrow({ where: { id: outboxId } }))
          .status,
      ).toBe('DEAD_LETTER')
    })
    it('refuses replay of an event currently claimed by a worker', async () => {
      await db.outboxEvent.update({
        where: { id: outboxId },
        data: {
          status: 'PROCESSING',
          lockedAt: new Date(),
          lockedBy: 'worker-running',
        },
      })
      expect((await POST(request(), context())).status).toBe(409)
      expect(
        (await db.outboxEvent.findUniqueOrThrow({ where: { id: outboxId } }))
          .lockedBy,
      ).toBe('worker-running')
      await db.outboxEvent.update({
        where: { id: outboxId },
        data: { status: 'DEAD_LETTER' },
      })
    })
    it('resets event and outbox in one transaction and records who requested the replay', async () => {
      const response = await POST(request(), context())
      expect(response.status).toBe(202)
      expect(
        (
          await db.memberProviderWebhookEvent.findUniqueOrThrow({
            where: { id: eventId },
          })
        ).processingStatus,
      ).toBe('RECEIVED')
      expect(
        await db.outboxEvent.findUniqueOrThrow({ where: { id: outboxId } }),
      ).toMatchObject({
        status: 'PENDING',
        attempts: 0,
        attemptCount: 0,
        lockedAt: null,
        lockedBy: null,
        lastError: null,
      })
      const audit = await db.auditLogBusiness.findFirstOrThrow({
        where: {
          organizationId: org,
          entityId: eventId,
          action: 'member_provider_webhook_replay_requested',
        },
      })
      expect(audit).toMatchObject({
        actorId: owner,
        metadata: {
          reason: 'Provider payment reconciled',
          previousAttempts: 5,
        },
      })
      expect((await POST(request(), context())).status).toBe(409)
      expect(
        await db.auditLogBusiness.count({
          where: {
            organizationId: org,
            entityId: eventId,
            action: 'member_provider_webhook_replay_requested',
          },
        }),
      ).toBe(1)
    })
  },
)
