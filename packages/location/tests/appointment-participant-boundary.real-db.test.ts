import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { appointmentParticipantAllocationSelected, createAppointmentParticipantFixture } from './helpers/appointment-participant-fixture.ts'

describe.skipIf(!appointmentParticipantAllocationSelected)('Appointment participants — requires an approved isolated appointment PostgreSQL clone', () => {
  const fixture = createAppointmentParticipantFixture()
  const nativeCase = (name: string, run: () => Promise<void>) => it(name, ({ signal }) => fixture.afterPending(run, signal), 30000)
  beforeAll(() => fixture.afterPending(() => fixture.setup()), 30000)
  afterEach(fixture.drain)
  afterAll(fixture.cleanup, 30000)

  for (const kind of ['foreign', 'inactive', 'deleted', 'archived', 'archivedAt'] as const) {
    nativeCase(`rejects a ${kind} canonical participant without creating an appointment or outbox`, async () => {
      const before = await fixture.counts()
      await expect(fixture.service.requestAppointment(fixture.ctx, fixture.input({ customerProfileId: fixture.profiles[kind] })))
        .rejects.toMatchObject({ code: 'CUSTOMER_NOT_OPERATIONAL', statusCode: 422 })
      expect(await fixture.counts()).toEqual(before)
    })
  }
  for (const alias of ['studentId', 'customerId'] as const) {
    nativeCase(`rejects a foreign participant supplied through legacy ${alias}`, async () => {
      const before = await fixture.counts()
      await expect(fixture.service.requestAppointment(fixture.ctx, fixture.input({ [alias]: fixture.profiles.foreign })))
        .rejects.toMatchObject({ code: 'CUSTOMER_NOT_OPERATIONAL', statusCode: 422 })
      expect(await fixture.counts()).toEqual(before)
    })
  }
  nativeCase('rejects a foreign buyer even when the canonical participant belongs to the current tenant', async () => {
    const before = await fixture.counts()
    await expect(fixture.service.requestAppointment(fixture.ctx, fixture.input({ customerProfileId: fixture.profiles.active, customerId: fixture.profiles.foreign })))
      .rejects.toMatchObject({ code: 'CUSTOMER_NOT_OPERATIONAL', statusCode: 422 })
    expect(await fixture.counts()).toEqual(before)
  })
  nativeCase('rejects conflicting canonical and student participant aliases', async () => {
    const before = await fixture.counts()
    await expect(fixture.service.requestAppointment(fixture.ctx, fixture.input({ customerProfileId: fixture.profiles.active, studentId: fixture.profiles.buyer })))
      .rejects.toMatchObject({ code: 'APPOINTMENT_PARTICIPANT_CONFLICT', statusCode: 422 })
    expect(await fixture.counts()).toEqual(before)
  })
  for (const alias of ['customerProfileId', 'studentId', 'customerId'] as const) {
    nativeCase(`normalizes an operational participant supplied through ${alias}`, async () => {
      const result = await fixture.service.requestAppointment(fixture.ctx, fixture.input({ [alias]: fixture.profiles.active }))
      expect(result.customerProfileId).toBe(fixture.profiles.active)
      expect(result.customerId).toBe(alias === 'customerId' ? fixture.profiles.active : null)
      expect(await fixture.owner.appointment.findUniqueOrThrow({ where: { id: result.id } })).toMatchObject({ customerProfileId: fixture.profiles.active })
    })
  }
  nativeCase('preserves a distinct operational buyer and participant in the same studio', async () => {
    const result = await fixture.service.requestAppointment(fixture.ctx, fixture.input({ customerId: fixture.profiles.buyer, customerProfileId: fixture.profiles.active }))
    expect(result).toMatchObject({ customerId: fixture.profiles.buyer, customerProfileId: fixture.profiles.active })
  })
  nativeCase('accepts consistent participant aliases and keeps an anonymous request anonymous', async () => {
    const aliases = await fixture.service.requestAppointment(fixture.ctx, fixture.input({ customerProfileId: fixture.profiles.active, studentId: fixture.profiles.active }))
    expect(aliases.customerProfileId).toBe(fixture.profiles.active)
    const anonymous = await fixture.service.requestAppointment(fixture.ctx, fixture.input())
    expect(anonymous).toMatchObject({ customerId: null, customerProfileId: null })
  })
  for (const role of ['participant', 'buyer'] as const) {
    nativeCase(`waits for a concurrent ${role} archive and rejects after its transaction commits`, async () => {
      const profileId = role === 'participant' ? fixture.profiles.raceParticipant : fixture.profiles.raceBuyer
      const requested = fixture.input(role === 'participant' ? { customerProfileId: profileId } : { customerProfileId: fixture.profiles.active, customerId: profileId })
      const before = await fixture.counts(), result = await fixture.raceArchive(profileId, requested)
      expect(result.blocked, 'Runtime must wait for the exact customer metadata writer').toBe(true)
      expect(result.outcome.accepted).toBe(false)
      if (result.outcome.accepted) throw new Error('Appointment request committed while its participant or buyer was being archived')
      expect(result.outcome.error).toMatchObject({ code: 'CUSTOMER_NOT_OPERATIONAL', statusCode: 422 })
      expect(await fixture.counts()).toEqual(before)
    })
  }
  nativeCase('replays an existing request after its participant is archived without creating another booking', async () => {
    const input = fixture.input({ customerProfileId: fixture.profiles.replay, idempotencyKey: `appt_participant_replay_${randomUUID()}` })
    const original = await fixture.service.requestAppointment(fixture.ctx, input), before = await fixture.counts()
    await fixture.owner.customerProfile.update({ where: { id: fixture.profiles.replay }, data: { status: 'ARCHIVED', archivedAt: new Date() } })
    const repeated = await fixture.service.requestAppointment(fixture.ctx, input)
    expect(repeated.id).toBe(original.id)
    expect(await fixture.counts()).toEqual(before)
  })
  nativeCase('returns a coded 422 business error when a maintenance resource is requested', async () => {
    const before = await fixture.counts()
    await expect(fixture.service.requestAppointment(fixture.ctx, fixture.input({ resourceIds: [fixture.maintenanceResourceId] })))
      .rejects.toMatchObject({ code: 'APPOINTMENT_RESOURCE_UNAVAILABLE', statusCode: 422 })
    expect(await fixture.counts()).toEqual(before)
  })
})
