import { drainedTest, trackedAsyncService } from './helpers/drained-test.ts'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it as unitIt } from 'vitest'
import { platformPrisma as db, prisma, withTenantContext } from '@stuvin/db'
import { AutomationExecutionService } from '../src/automation/automation-execution.service.ts'
import { WaitUntilLocalTimeActionSchema } from '../src/automation/types.ts'
import { nextAutomationLocalTime } from '../src/automation/local-time-schedule.ts'

const enabled = (() => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? '')
    return process.env.TEST_USE_APP_ROLE === 'true' && ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname)
  } catch { return false }
})()

describe.skipIf(!enabled)('Automation scheduling with PostgreSQL tenant context', () => {
  const { it, drain, track, afterPending } = drainedTest()
  const org = `mkt_schedule_${randomUUID().replaceAll('-', '')}`
  const ctx = { organizationId: org, userId: 'system:scheduling-gate', permissions: ['automation.execute'] }
  beforeAll(() => afterPending(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    await db.organization.create({ data: { id: org, slug: org, name: 'STUVIN Scheduling Gate', timezone: 'Pacific/Kiritimati' } })
  }))
  afterAll(async () => {
    await drain()
    const where = { organizationId: org }
    await db.automationExecutionAttempt.deleteMany({ where })
    await db.automationStepExecution.deleteMany({ where })
    await db.automationEnrollment.deleteMany({ where })
    await db.automationJourneyVersion.deleteMany({ where })
    await db.automationJourney.deleteMany({ where })
    await db.organization.deleteMany({ where: { id: org } })
  })
  async function enrollment(action: object) {
    const journey = await db.automationJourney.create({ data: { organizationId: org, name: 'STUVIN Local Time Journey', subjectType: 'CUSTOMER', status: 'PUBLISHED', createdBy: ctx.userId } })
    const version = await db.automationJourneyVersion.create({ data: { organizationId: org, journeyId: journey.id, versionNumber: 1, triggerDefinition: { type: 'customer.created' }, stepDefinition: [action], status: 'PUBLISHED' } })
    return db.automationEnrollment.create({ data: { organizationId: org, journeyId: journey.id, journeyVersionId: version.id, subjectType: 'CUSTOMER', subjectId: randomUUID(), sourceEventId: randomUUID(), sourceEventType: 'customer.created' } })
  }
  for (const { label, timezone, explicit } of [
    { label: 'explicit action timezone', timezone: 'Asia/Ho_Chi_Minh', explicit: true },
    { label: 'studio timezone when action omits it', timezone: 'Pacific/Kiritimati', explicit: false },
  ] as const) {
    it(`persists the correct UTC instant using ${label}`, async () => {
      const target = new Date(Date.now() + 30 * 60_000)
      target.setUTCSeconds(0, 0)
      const timeOfDay = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(target)
      const row = await enrollment({ actionType: 'WAIT_UNTIL_LOCAL_TIME', timeOfDay, ...(explicit ? { timezone } : {}) })
      const execution = trackedAsyncService(new AutomationExecutionService(), track)
      expect(await execution.executeEnrollmentStep(ctx, row.id)).toMatchObject({ status: 'WAITING', currentStepIndex: 0 })
      const step = await db.automationStepExecution.findFirstOrThrow({ where: { enrollmentId: row.id } })
      expect(step.status).toBe('SCHEDULED')
      expect(step.scheduledFor?.toISOString()).toBe(target.toISOString())
      await execution.executeEnrollmentStep(ctx, row.id)
      expect((await db.automationStepExecution.findUniqueOrThrow({ where: { id: step.id } })).scheduledFor).toEqual(step.scheduledFor)
      expect(await db.automationExecutionAttempt.count({ where: { stepExecutionId: step.id } })).toBe(1)
    })
  }
  it('rejects an invalid persisted timezone atomically instead of scheduling in UTC', async () => {
    const row = await enrollment({ actionType: 'WAIT_UNTIL_LOCAL_TIME', timeOfDay: '09:00', timezone: 'STUVIN/Invalid' })
    await expect(trackedAsyncService(new AutomationExecutionService(), track).executeEnrollmentStep(ctx, row.id)).rejects.toMatchObject({ code: 'INVALID_AUTOMATION_TIMEZONE' })
    expect(await db.automationStepExecution.count({ where: { enrollmentId: row.id } })).toBe(0)
    expect(await db.automationEnrollment.findUnique({ where: { id: row.id } })).toMatchObject({ status: 'ACTIVE', currentStepIndex: 0 })
  })
  for (const [timezone, timeOfDay, reference, expected] of [
    ['Asia/Ho_Chi_Minh', '09:00', '2026-10-17T01:00:00Z', '2026-10-17T02:00:00Z'],
    ['Asia/Ho_Chi_Minh', '09:00', '2026-10-17T02:00:00Z', '2026-10-18T02:00:00Z'],
    ['Asia/Ho_Chi_Minh', '09:00', '2026-10-17T03:00:00Z', '2026-10-18T02:00:00Z'],
    ['Asia/Kathmandu', '09:00', '2026-10-17T01:00:00Z', '2026-10-17T03:15:00Z'],
    ['Pacific/Kiritimati', '00:15', '2026-10-17T09:59:00Z', '2026-10-17T10:15:00Z'],
    ['America/Los_Angeles', '23:00', '2026-10-17T20:00:00Z', '2026-10-18T06:00:00Z'],
    ['America/New_York', '02:30', '2026-03-08T05:00:00Z', '2026-03-08T07:30:00Z'],
    ['America/New_York', '01:30', '2026-11-01T04:00:00Z', '2026-11-01T06:30:00Z'],
    ['America/New_York', '01:30', '2026-11-01T05:45:00Z', '2026-11-01T06:30:00Z'],
    ['America/New_York', '01:30', '2026-11-01T06:31:00Z', '2026-11-02T06:30:00Z'],
    ['Australia/Lord_Howe', '02:15', '2026-10-03T14:00:00Z', '2026-10-03T15:45:00Z'],
    ['Pacific/Apia', '09:00', '2011-12-30T09:30:00Z', '2011-12-30T19:00:00Z'],
    ['UTC', '00:00', '2026-12-31T23:59:00Z', '2027-01-01T00:00:00Z'],
  ] as const) {
    it(`resolves ${timezone} ${timeOfDay} after ${reference} to ${expected}`, async () => {
      const result = await withTenantContext(org, tx => nextAutomationLocalTime(tx, timeOfDay, timezone, new Date(reference)))
      expect(result.toISOString()).toBe(new Date(expected).toISOString())
    })
  }
  it('reports a failed due step while still processing the other due enrollment', async () => {
    const execution = trackedAsyncService(new AutomationExecutionService(), track), bad = await enrollment({ actionType: 'WAIT_DURATION', durationMinutes: 1 }), ready = await enrollment({ actionType: 'WAIT_DURATION', durationMinutes: 1 })
    await db.automationEnrollment.update({ where: { id: bad.id }, data: { status: 'WAITING' } })
    await execution.executeEnrollmentStep(ctx, ready.id)
    await db.automationStepExecution.updateMany({ where: { enrollmentId: ready.id }, data: { scheduledFor: new Date(Date.now() - 1000) } })
    await db.automationStepExecution.create({ data: { organizationId: org, enrollmentId: bad.id, stepIndex: 0, actionType: 'WAIT_DURATION', status: 'SCHEDULED', scheduledFor: new Date(0), payloadHash: 'invalid-persisted-hash', idempotencyKey: randomUUID() } })
    await expect(execution.processDueStepExecutions(ctx)).rejects.toThrow('Automation due processing failed for 1 item')
    expect(await db.automationEnrollment.findUnique({ where: { id: ready.id } })).toMatchObject({ status: 'COMPLETED' })
    expect(await db.automationEnrollment.findUnique({ where: { id: bad.id } })).toMatchObject({ status: 'WAITING', currentStepIndex: 0 })
  })
})

unitIt('validates timezone input when authoring a WAIT step', () => {
  expect(WaitUntilLocalTimeActionSchema.safeParse({ actionType: 'WAIT_UNTIL_LOCAL_TIME', timeOfDay: '09:00', timezone: 'STUVIN/Invalid' }).success).toBe(false)
  expect(WaitUntilLocalTimeActionSchema.safeParse({ actionType: 'WAIT_UNTIL_LOCAL_TIME', timeOfDay: '09:00', timezone: 'Asia/Ho_Chi_Minh' }).success).toBe(true)
})
