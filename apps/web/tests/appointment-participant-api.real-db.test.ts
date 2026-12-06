/** Actual signed sessions, permissions, service and PostgreSQL. Only Next.js request headers are framework fixtures. */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { STUDIO_SCOPE_HEADERS } from '../lib/studio-scope-contract'
import { appointmentParticipantAllocationSelected, createAppointmentParticipantFixture } from '../../../packages/location/tests/helpers/appointment-participant-fixture.ts'

const { context } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks')
  return { context: new AsyncLocalStorage<Headers>() }
})
vi.mock('next/headers', () => ({ headers: async () => context.getStore() ?? new Headers() }))
import { GET as list, POST as create } from '../app/api/appointments/route'
import { POST as action } from '../app/api/appointments/[id]/[action]/route'

describe.skipIf(!appointmentParticipantAllocationSelected)('Appointment participant HTTP responses — requires the allocated isolated appointment_boundary13 PostgreSQL clone', () => {
  const fixture = createAppointmentParticipantFixture()
  const apiCase = (name: string, run: () => Promise<void>) => it(name, ({ signal }) => fixture.afterPending(run, signal), 30000)
  let cookie = ''
  beforeAll(() => fixture.afterPending(async () => { await fixture.setup(); cookie = await fixture.sessionCookie() }), 30000)
  afterEach(fixture.drain)
  afterAll(fixture.cleanup, 30000)
  function request(body: unknown, path = '/api/appointments', authenticated = true) {
    const headers = new Headers({ 'content-type': 'application/json', origin: 'http://localhost', 'x-org-id': fixture.ctx.organizationId,
      [STUDIO_SCOPE_HEADERS.organization]: fixture.ctx.organizationId, [STUDIO_SCOPE_HEADERS.viewer]: fixture.ctx.userId,
      'x-org-slug': fixture.ctx.organizationId, ...(authenticated ? { cookie } : {}) })
    return new NextRequest(`http://localhost${path}`, { method: 'POST', headers, body: JSON.stringify(body) })
  }
  function createBody(aliases: Record<string, string> = {}) {
    const input = fixture.input()
    return { offeringId: input.offeringId, teacherId: fixture.instructorId, locationId: input.locationId,
      startAt: (input.startAt as Date).toISOString(), durationMinutes: input.durationMinutes, autoConfirm: false, ...aliases }
  }
  const invokeCreate = (req: NextRequest) => context.run(req.headers, () => create(req))
  apiCase('accepts canonical customerProfileId instead of silently creating an anonymous appointment', async () => {
    const response = await invokeCreate(request(createBody({ customerProfileId: fixture.profiles.active })))
    expect(response.status).toBe(201)
    const { data } = await response.json()
    expect(data).toMatchObject({ organizationId: fixture.ctx.organizationId, customerProfileId: fixture.profiles.active })
    expect(await fixture.owner.appointment.findUniqueOrThrow({ where: { id: data.id } })).toMatchObject({ customerProfileId: fixture.profiles.active })
  })
  apiCase('rejects conflicting canonical and legacy student participant aliases with a coded 422 response', async () => {
    const before = await fixture.counts()
    const response = await invokeCreate(request(createBody({ customerProfileId: fixture.profiles.active, studentId: fixture.profiles.buyer })))
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ code: 'APPOINTMENT_PARTICIPANT_CONFLICT' })
    expect(await fixture.counts()).toEqual(before)
  })
  apiCase('preserves an explicit buyer distinct from the canonical participant', async () => {
    const response = await invokeCreate(request(createBody({ customerId: fixture.profiles.buyer, customerProfileId: fixture.profiles.active })))
    expect(response.status).toBe(201)
    expect((await response.json()).data).toMatchObject({ customerId: fixture.profiles.buyer, customerProfileId: fixture.profiles.active })
  })
  for (const alias of ['customerId', 'studentId'] as const) {
    apiCase(`keeps legacy ${alias} booking requests connected to the same participant`, async () => {
      const response = await invokeCreate(request(createBody({ [alias]: fixture.profiles.active })))
      expect(response.status).toBe(201)
      expect((await response.json()).data).toMatchObject({ customerId: fixture.profiles.active, customerProfileId: fixture.profiles.active })
    })
  }
  for (const kind of ['foreign', 'inactive', 'deleted', 'archived', 'archivedAt'] as const) {
    apiCase(`rejects a ${kind} canonical participant through the real route and mapper`, async () => {
      const before = await fixture.counts()
      const response = await invokeCreate(request(createBody({ customerProfileId: fixture.profiles[kind] })))
      expect(response.status).toBe(422)
      expect(await response.json()).toMatchObject({ code: 'CUSTOMER_NOT_OPERATIONAL' })
      expect(await fixture.counts()).toEqual(before)
    })
  }
  apiCase('allows omitted participant fields and rejects an unauthenticated create request', async () => {
    const anonymous = await invokeCreate(request(createBody()))
    expect(anonymous.status).toBe(201)
    expect((await anonymous.json()).data).toMatchObject({ customerId: null, customerProfileId: null })
    const before = await fixture.counts(), unauthenticated = await invokeCreate(request(createBody(), '/api/appointments', false))
    expect(unauthenticated.status).toBe(401)
    expect(await fixture.counts()).toEqual(before)
  })
  apiCase('returns a coded 422 instead of 500 when a maintenance resource is requested', async () => {
    const before = await fixture.counts()
    const response = await invokeCreate(request({ ...createBody({ customerProfileId: fixture.profiles.active }), resourceIds: [fixture.maintenanceResourceId] }))
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ code: 'APPOINTMENT_RESOURCE_UNAVAILABLE' })
    expect(await fixture.counts()).toEqual(before)
  })
  apiCase('returns a coded 422 for reschedule resource validation and preserves the original booking', async () => {
    const original = await fixture.service.requestAppointment(fixture.ctx, fixture.input({ customerProfileId: fixture.profiles.active }))
    const before = await fixture.counts(), storedBefore = await fixture.owner.appointment.findUniqueOrThrow({ where: { id: original.id } })
    const req = request({ startAt: new Date(original.startAt.getTime() + 600000).toISOString(), expectedVersion: original.version,
      resourceIds: [fixture.maintenanceResourceId] }, `/api/appointments/${original.id}/reschedule`)
    const response = await context.run(req.headers, () => action(req, { params: Promise.resolve({ id: original.id, action: 'reschedule' }) }))
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ code: 'APPOINTMENT_RESOURCE_UNAVAILABLE' })
    expect(await fixture.counts()).toEqual(before)
    expect(await fixture.owner.appointment.findUniqueOrThrow({ where: { id: original.id } })).toEqual(storedBefore)
  })
  const scopedCounts = async () => ({ ...await fixture.counts(), customers: await fixture.owner.customerProfile.count({ where: { organizationId: fixture.ctx.organizationId } }) })
  apiCase('creates a same-tenant customer and appointment from the staff customerName-only request', async () => {
    const name = `STUVIN name-only ${fixture.ctx.organizationId}`, before = await scopedCounts()
    const response = await invokeCreate(request(createBody({ customerName: name })))
    expect(response.status).toBe(201)
    const { data } = await response.json()
    expect(data).toMatchObject({ organizationId: fixture.ctx.organizationId, status: 'REQUESTED' })
    expect(typeof data.customerProfileId).toBe('string')
    expect(data.customerId).toBe(data.customerProfileId)
    expect(await fixture.owner.customerProfile.findUniqueOrThrow({ where: { id: data.customerProfileId } }))
      .toMatchObject({ organizationId: fixture.ctx.organizationId, fullName: name, status: 'ACTIVE', deletedAt: null, archivedAt: null })
    expect((await scopedCounts()).customers).toBe(before.customers + 1)
  })
  apiCase('reuses the existing operational named customer without creating a second profile', async () => {
    const customer = await fixture.owner.customerProfile.findUniqueOrThrow({ where: { id: fixture.profiles.active } }), before = await scopedCounts()
    const response = await invokeCreate(request(createBody({ customerName: customer.fullName })))
    expect(response.status).toBe(201)
    expect((await response.json()).data).toMatchObject({ customerProfileId: customer.id, customerId: customer.id })
    expect((await scopedCounts()).customers).toBe(before.customers)
    expect(await fixture.owner.customerProfile.count({ where: { organizationId: fixture.ctx.organizationId, fullName: customer.fullName } })).toBe(1)
  })
  apiCase('defaults an omitted location to an ACTIVE location in the current tenant', async () => {
    await fixture.owner.location.create({ data: { organizationId: fixture.ctx.organizationId, name: `STUVIN older archived ${fixture.ctx.organizationId}`,
      status: 'ARCHIVED', createdAt: new Date(Date.now() - 60000) } })
    const body: Record<string, unknown> = createBody({ customerProfileId: fixture.profiles.active }), activeLocationId = body.locationId
    delete body.locationId
    const response = await invokeCreate(request(body))
    expect(response.status).toBe(201)
    expect((await response.json()).data).toMatchObject({ organizationId: fixture.ctx.organizationId, locationId: activeLocationId })
    expect(await fixture.owner.location.findUniqueOrThrow({ where: { id: String(activeLocationId) } })).toMatchObject({ status: 'ACTIVE' })
  })
  apiCase('rolls back a newly named customer when resource validation rejects the booking', async () => {
    const name = `STUVIN rollback named ${fixture.ctx.organizationId}`, before = await scopedCounts()
    const response = await invokeCreate(request({ ...createBody({ customerName: name }), resourceIds: [fixture.maintenanceResourceId] }))
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ code: 'APPOINTMENT_RESOURCE_UNAVAILABLE' })
    expect(await scopedCounts()).toEqual(before)
    expect(await fixture.owner.customerProfile.count({ where: { organizationId: fixture.ctx.organizationId, fullName: name } })).toBe(0)
  })
  apiCase('rejects existing inactive or archived customer names without creating an active duplicate', async () => {
    for (const kind of ['inactive', 'archived', 'archivedAt'] as const) {
      const customer = await fixture.owner.customerProfile.findUniqueOrThrow({ where: { id: fixture.profiles[kind] } }), before = await scopedCounts()
      const response = await invokeCreate(request(createBody({ customerName: customer.fullName })))
      expect(response.status).toBe(422)
      expect(await response.json()).toMatchObject({ code: 'CUSTOMER_NOT_OPERATIONAL' })
      expect(await scopedCounts()).toEqual(before)
      expect(await fixture.owner.customerProfile.count({ where: { organizationId: fixture.ctx.organizationId, fullName: customer.fullName } })).toBe(1)
      expect(await fixture.owner.customerProfile.findUniqueOrThrow({ where: { id: customer.id } })).toEqual(customer)
    }
  })
  apiCase('rejects duplicate customer names instead of choosing an arbitrary person', async () => {
    const name = `STUVIN duplicate ${fixture.ctx.organizationId}`
    await fixture.owner.customerProfile.createMany({ data: [1, 2].map(index => ({ organizationId: fixture.ctx.organizationId, fullName: name, phone: `duplicate-${index}`, status: 'ACTIVE' as const })) })
    const before = await scopedCounts(), response = await invokeCreate(request(createBody({ customerName: name })))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'CUSTOMER_IDENTITY_AMBIGUOUS' })
    expect(await scopedCounts()).toEqual(before)
  })
  apiCase('uses the explicit participant ID when the display name belongs to another customer', async () => {
    const other = await fixture.owner.customerProfile.findUniqueOrThrow({ where: { id: fixture.profiles.inactive } }), before = await scopedCounts()
    const response = await invokeCreate(request(createBody({ customerProfileId: fixture.profiles.active, customerName: other.fullName })))
    expect(response.status).toBe(201)
    expect((await response.json()).data).toMatchObject({ customerProfileId: fixture.profiles.active })
    expect((await scopedCounts()).customers).toBe(before.customers)
  })
  apiCase('replays the original confirmed request after its named profile and default location change', async () => {
    const body = { ...createBody({ customerName: `STUVIN durable ${fixture.ctx.organizationId}` }), autoConfirm: true, idempotencyKey: `staff-replay-${fixture.ctx.organizationId}` }
    const originalLocation = body.locationId
    delete (body as Record<string, unknown>).locationId
    const first = await invokeCreate(request(body))
    expect(first.status).toBe(201)
    const { data: original } = await first.json()
    expect(original.status).toBe('CONFIRMED')
    expect(original.serviceSnapshot.staffRequest).toMatchObject({ actorUserId: fixture.ctx.userId })
    await fixture.owner.customerProfile.update({ where: { id: original.customerProfileId }, data: { deletedAt: new Date(), status: 'ARCHIVED' } })
    await fixture.owner.location.update({ where: { id: String(originalLocation) }, data: { status: 'ARCHIVED' } })
    await fixture.owner.location.create({ data: { organizationId: fixture.ctx.organizationId, name: `STUVIN new default ${fixture.ctx.organizationId}`, status: 'ACTIVE' } })
    try {
      const before = await scopedCounts(), second = await invokeCreate(request(body))
      expect(second.status).toBe(201)
      expect((await second.json()).data).toMatchObject({ id: original.id, customerProfileId: original.customerProfileId, locationId: original.locationId, version: original.version })
      expect(await scopedCounts()).toEqual(before)
    } finally {
      await fixture.owner.location.update({ where: { id: String(originalLocation) }, data: { status: 'ACTIVE' } })
    }
  })
  apiCase('rejects reuse of a request key with a different booking intent without creating a customer', async () => {
    const body = { ...createBody({ customerProfileId: fixture.profiles.active }), idempotencyKey: `staff-conflict-${fixture.ctx.organizationId}` }
    expect((await invokeCreate(request(body))).status).toBe(201)
    const before = await scopedCounts(), response = await invokeCreate(request({ ...body, durationMinutes: 90, customerName: `STUVIN changed ${fixture.ctx.organizationId}` }))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' })
    expect(await scopedCounts()).toEqual(before)
  })
  apiCase('binds a request key to the original authenticated operator', async () => {
    await fixture.owner.membership.create({ data: { organizationId: fixture.ctx.organizationId, userId: fixture.userIds[1]!, role: 'ADMIN' } })
    const body = { ...createBody({ customerProfileId: fixture.profiles.active }), idempotencyKey: `staff-actor-${fixture.ctx.organizationId}` }
    expect((await invokeCreate(request(body))).status).toBe(201)
    const before = await scopedCounts(), second = request(body)
    second.headers.set('cookie', await fixture.sessionCookie(fixture.userIds[1]!))
    second.headers.set(STUDIO_SCOPE_HEADERS.viewer, fixture.userIds[1]!)
    const response = await invokeCreate(second)
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' })
    expect(await scopedCounts()).toEqual(before)
  })
  apiCase('serializes concurrent retries of one named-customer request into one complete booking', async () => {
    const body = { ...createBody({ customerName: `STUVIN concurrent ${fixture.ctx.organizationId}` }), idempotencyKey: `staff-race-${fixture.ctx.organizationId}` }, before = await scopedCounts()
    const responses = await Promise.all([invokeCreate(request(body)), invokeCreate(request(body))])
    expect(responses.map(response => response.status)).toEqual([201, 201])
    const [first, second] = await Promise.all(responses.map(response => response.json()))
    expect(first.data.id).toBe(second.data.id)
    expect(await scopedCounts()).toEqual({ appointments: before.appointments + 1, customers: before.customers + 1, resources: before.resources, outbox: before.outbox + 1 })
  })
  apiCase('rejects missing or stale studio/account scope and foreign origins before customer creation', async () => {
    const before = await scopedCounts()
    for (const mismatch of ['missing', 'studio', 'user', 'origin']) {
      const req = request(createBody({ customerName: `STUVIN stale ${fixture.ctx.organizationId}` }))
      if (mismatch === 'missing') req.headers.delete(STUDIO_SCOPE_HEADERS.organization)
      if (mismatch === 'studio') req.headers.set(STUDIO_SCOPE_HEADERS.organization, fixture.organizationIds[1]!)
      if (mismatch === 'user') req.headers.set(STUDIO_SCOPE_HEADERS.viewer, fixture.userIds[1]!)
      if (mismatch === 'origin') req.headers.set('origin', 'https://foreign.example.invalid')
      const response = await invokeCreate(req)
      expect(response.status).toBe(mismatch === 'origin' ? 403 : 409)
      expect(await response.json()).toMatchObject({ code: mismatch === 'origin' ? 'ORIGIN_FORBIDDEN' : 'STUDIO_CONTEXT_CHANGED' })
      expect(await scopedCounts()).toEqual(before)
    }
  })
  apiCase('isolates a staff request key from an existing appointment in another studio', async () => {
    const key = `staff-shared-key-${fixture.ctx.organizationId}`
    const foreignLocation = await fixture.owner.location.create({ data: { organizationId: fixture.organizationIds[1]!, name: 'STUVIN foreign request fixture' } })
    const foreignOffering = await fixture.owner.offering.create({ data: { organizationId: fixture.organizationIds[1]!, name: 'STUVIN foreign request offering', type: 'SERVICE', status: 'ACTIVE' } })
    const foreign = await fixture.owner.appointment.create({ data: { organizationId: fixture.organizationIds[1]!, customerProfileId: fixture.profiles.foreign,
      offeringId: foreignOffering.id, locationId: foreignLocation.id, startAt: new Date(), endAt: new Date(Date.now() + 3600000), durationMinutes: 60, idempotencyKey: key } })
    const response = await invokeCreate(request({ ...createBody({ customerProfileId: fixture.profiles.active }), idempotencyKey: key }))
    expect(response.status).toBe(201)
    expect((await response.json()).data).toMatchObject({ organizationId: fixture.ctx.organizationId, customerProfileId: fixture.profiles.active })
    expect(await fixture.owner.appointment.findUniqueOrThrow({ where: { id: foreign.id } })).toEqual(foreign)
  })
  apiCase('requires review of an old unbound request key instead of creating a new named customer', async () => {
    const key = `staff-legacy-${fixture.ctx.organizationId}`
    await fixture.service.requestAppointment(fixture.ctx, fixture.input({ customerProfileId: fixture.profiles.active, idempotencyKey: key }))
    const before = await scopedCounts(), response = await invokeCreate(request({ ...createBody({ customerName: `STUVIN legacy ${fixture.ctx.organizationId}` }), idempotencyKey: key }))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' })
    expect(await scopedCounts()).toEqual(before)
  })
  apiCase('recovers a recorded receipt by request key and proves an unknown key creates no business data', async () => {
    const key = `staff-receipt-${fixture.ctx.organizationId}`, body = { ...createBody({ customerProfileId: fixture.profiles.active }), idempotencyKey: key }
    const created = await invokeCreate(request(body))
    expect(created.status).toBe(201)
    const { data: appointment } = await created.json(), before = await scopedCounts()
    const lookup = (value: string, lookupHeaders = request({}).headers) => {
      const req = new NextRequest(`http://localhost/api/appointments?requestKey=${encodeURIComponent(value)}`, { headers: lookupHeaders })
      return context.run(req.headers, () => list(req))
    }
    const found = await lookup(key)
    expect(found.status).toBe(200)
    expect(found.headers.get('cache-control')).toBe('private, no-store')
    expect(await found.json()).toEqual({ data: { state: 'RECORDED', appointmentId: appointment.id, status: appointment.status, version: appointment.version, removed: false } })
    expect(await (await lookup(`${key}-unknown`)).json()).toEqual({ data: { state: 'NOT_RECORDED' } })
    const stale = request({}).headers
    stale.set(STUDIO_SCOPE_HEADERS.viewer, fixture.userIds[1]!)
    expect((await lookup(key, stale)).status).toBe(409)
    expect(await scopedCounts()).toEqual(before)
  })
  apiCase('stores staff wall-clock time in the studio timezone and displays the same local time', async () => {
    const previousTimezone = process.env.TZ
    process.env.TZ = 'UTC'
    try {
    const body = { ...createBody({ customerProfileId: fixture.profiles.active }), startAt: '2031-04-12T09:00:00', idempotencyKey: `staff-local-time-${fixture.ctx.organizationId}` }
    const created = await invokeCreate(request(body))
    expect(created.status).toBe(201)
    const { data: appointment } = await created.json()
    expect(appointment.startAt).toBe('2031-04-12T02:00:00.000Z')
    const req = new NextRequest('http://localhost/api/appointments', { headers: request({}).headers })
    const response = await context.run(req.headers, () => list(req)), result = await response.json()
    expect(result.timezone).toBe('Asia/Ho_Chi_Minh')
    expect(result.data.find((row: { id: string }) => row.id === appointment.id)).toMatchObject({ date: '2031-04-12', startTime: '09:00', endTime: '10:00' })
    } finally {
      if (previousTimezone === undefined) delete process.env.TZ
      else process.env.TZ = previousTimezone
    }
  })
})
