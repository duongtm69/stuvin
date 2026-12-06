import { describe, it, expect, beforeEach } from 'vitest'
import { platformPrisma } from '@stuvin/db'
import { CustomerTimelineService } from '../src/customer-timeline.service'

describe('Timeline Canonicalization', () => {
  const orgA = 'org_timeline_a'
  const custA = 'cust_timeline_a'

  beforeEach(async () => {
    await platformPrisma.organization.upsert({
      where: { id: orgA },
      create: { id: orgA, name: 'Test Org Timeline A', slug: 'test-org-timeline-a' },
      update: {},
    })

    await platformPrisma.customerTimelineEvent.deleteMany({ where: { organizationId: orgA } })
    await platformPrisma.customerProfile.deleteMany({ where: { organizationId: orgA } })
    await platformPrisma.customerProfile.create({
      data: {
        id: custA,
        organizationId: orgA,
        fullName: 'Test Customer',
        status: 'ACTIVE'
      }
    })
  })

  it('rejects identical payloads with different key orders as replay without throwing conflict', async () => {
    // 1. Append first event
    await CustomerTimelineService.appendTimelineEvent({
      organizationId: orgA,
      customerId: custA,
      eventType: 'TEST_EVENT',
      sourceDomain: 'test',
      idempotencyKey: 'idemp-123',
      payload: { a: 1, b: { c: 2, d: 3 } }
    })

    // 2. Append same event with scrambled keys. Should return existing without throw.
    const result = await CustomerTimelineService.appendTimelineEvent({
      organizationId: orgA,
      customerId: custA,
      eventType: 'TEST_EVENT',
      sourceDomain: 'test',
      idempotencyKey: 'idemp-123',
      payload: { b: { d: 3, c: 2 }, a: 1 }
    })

    expect(result).toBeDefined()
    expect(result.idempotencyKey).toBe('idemp-123')
  })

  it('throws IDEMPOTENCY_CONFLICT when payload actually differs', async () => {
    await CustomerTimelineService.appendTimelineEvent({
      organizationId: orgA,
      customerId: custA,
      eventType: 'TEST_EVENT',
      sourceDomain: 'test',
      idempotencyKey: 'idemp-456',
      payload: { a: 1 }
    })

    await expect(
      CustomerTimelineService.appendTimelineEvent({
        organizationId: orgA,
        customerId: custA,
        eventType: 'TEST_EVENT',
        sourceDomain: 'test',
        idempotencyKey: 'idemp-456',
        payload: { a: 2 }
      })
    ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/)
  })

  it('enforces 64KB payload boundary limit', async () => {
    const largePayload = {
      data: 'x'.repeat(66000)
    }

    await expect(
      CustomerTimelineService.appendTimelineEvent({
        organizationId: orgA,
        customerId: custA,
        eventType: 'TEST_EVENT',
        sourceDomain: 'test',
        idempotencyKey: 'idemp-789',
        payload: largePayload
      })
    ).rejects.toThrow(/64KB/)
  })
})
