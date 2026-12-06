import { test, expect } from '@playwright/test'

test.describe.serial('e2e-18 Appointments, Services, Resources & Reservations (Automated UAT)', () => {
  const BASE_URL = 'http://studio1.localhost:4000'
  const ORG_B_URL = 'http://studio2.localhost:4000'

  const ownerHeaders = {
    Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio1',
  }

  const restrictedHeaders = {
    Cookie: 'better-auth.session_token=dSvJgtQXyZt1zk5jSC9s3ciBwtoLK3uP.oUIDZtUyusiv%2F6N89TsPtWksGFCd60F%2FiPsmXpX1tuw%3D',
    'X-Tenant-Id': 'org_e2e_studio1',
  }

  const orgBHeaders = {
    Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio2',
  }

  let serviceOfferingId: string
  let resourceId: string
  let appointmentId: string
  const locationId = 'loc_uat_active'
  const roomId = 'room_uat_active'
  const teacherId = 'tch_e2e_1'

  // Use dynamic timestamp base to guarantee isolation across runs
  const testBaseTime = Date.now() + 30 * 86400000
  const mainSlotStart = new Date(testBaseTime).toISOString()
  const rescheduledSlotStart = new Date(testBaseTime + 5 * 3600000).toISOString()
  const secondSlotStart = new Date(testBaseTime + 24 * 3600000).toISOString()
  const raceSlotStart = new Date(testBaseTime + 48 * 3600000).toISOString()

  test('1. Setup: Create Service Offering and Physical Resource', async ({ request }) => {
    // 1.1 Create Service Offering
    const offRes = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: {
        name: `PT 1-on-1 Session ${Date.now()}`,
        type: 'SERVICE',
        description: 'Personal training 60 minutes',
      },
    })
    expect(offRes.status()).toBe(201)
    const offBody = await offRes.json()
    serviceOfferingId = offBody.data.id

    // 1.2 Create Price for Service Offering
    const priceRes = await request.post(`${BASE_URL}/api/offerings/${serviceOfferingId}/prices`, {
      headers: ownerHeaders,
      data: {
        amount: 500000,
        currency: 'VND',
        pricingModel: 'FLAT_FEE',
        effectiveFrom: new Date(Date.now() - 3600000).toISOString(),
        expectedVersion: 1,
      },
    })
    expect(priceRes.status()).toBe(201)

    // 1.3 Activate Offering
    const actRes = await request.post(`${BASE_URL}/api/offerings/${serviceOfferingId}/activate`, {
      headers: ownerHeaders,
      data: { expectedVersion: 2 },
    })
    expect(actRes.status()).toBe(200)

    // 1.4 Create Equipment Resource
    const resRes = await request.post(`${BASE_URL}/api/resources`, {
      headers: ownerHeaders,
      data: {
        locationId,
        roomId,
        name: `Reformer Machine ${Date.now()}`,
        type: 'EQUIPMENT',
        status: 'ACTIVE',
      },
    })
    expect(resRes.status()).toBe(201)
    const resBody = await resRes.json()
    resourceId = resBody.data.id
    expect(resBody.data.status).toBe('ACTIVE')
  })

  test('2. Permission Gate: Restricted user without appointment.manage gets 403 Forbidden', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/appointments`, {
      headers: restrictedHeaders,
      data: {
        offeringId: serviceOfferingId,
        teacherId,
        locationId,
        roomId,
        startAt: new Date(testBaseTime - 3600000).toISOString(),
        durationMinutes: 60,
      },
    })
    expect(res.status()).toBe(403)
    const body = await res.json()
    expect(body.error).toMatch(/permission denied|forbidden/i)
  })

  test('3. Request Appointment: Create 60-min service appointment (REQUESTED)', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/appointments`, {
      headers: ownerHeaders,
      data: {
        offeringId: serviceOfferingId,
        teacherId,
        locationId,
        roomId,
        resourceIds: [resourceId],
        studentId: 'stu_e2e_1',
        startAt: mainSlotStart,
        durationMinutes: 60,
        notes: 'First personal training session',
        idempotencyKey: `appt_req_${Date.now()}`,
      },
    })

    expect(res.status()).toBe(201)
    const body = await res.json()
    appointmentId = body.data.id
    expect(body.data.status).toBe('REQUESTED')
    expect(body.data.version).toBe(1)
    expect(body.data.durationMinutes).toBe(60)
  })

  test('4. Hold Appointment: Temporarily lock slot with hold expiry (HELD)', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/appointments/${appointmentId}/hold`, {
      headers: ownerHeaders,
      data: {
        holdDurationMinutes: 20,
        expectedVersion: 1,
      },
    })

    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.data.status).toBe('HELD')
    expect(body.data.version).toBe(2)
    expect(body.data.holdExpiresAt).toBeDefined()
  })

  test('5. Confirm Appointment: Lock reservation, snapshot pricing, and increment version (CONFIRMED)', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/appointments/${appointmentId}/confirm`, {
      headers: ownerHeaders,
      data: {
        expectedVersion: 2,
      },
    })

    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.data.status).toBe('CONFIRMED')
    expect(body.data.version).toBe(3)
    expect(body.data.confirmedAt).toBeDefined()
    expect(Number(body.data.priceAmount)).toBe(500000)
    expect(body.data.currency).toBe('VND')
    expect(body.data.serviceSnapshot).toBeDefined()
    expect(body.data.serviceSnapshot.teacherName).toBeDefined()
  })

  test('6. Overlap Prevention: Reject concurrent overlapping booking on same teacher/room (409 Conflict)', async ({ request }) => {
    // Attempt to book 30 minutes after mainSlotStart (overlapping [mainSlotStart, +60min))
    const overlappingStartAt = new Date(new Date(mainSlotStart).getTime() + 30 * 60000).toISOString()

    const conflictRes = await request.post(`${BASE_URL}/api/appointments`, {
      headers: ownerHeaders,
      data: {
        offeringId: serviceOfferingId,
        teacherId,
        locationId,
        roomId,
        startAt: overlappingStartAt,
        durationMinutes: 60,
      },
    })

    expect(conflictRes.status()).toBe(409)
    const errorBody = await conflictRes.json()
    expect(errorBody.error).toMatch(/Schedule Conflict|Overlap Conflict/i)
    expect(errorBody.code).toMatch(/SCHEDULE_CONFLICT|OVERLAP_CONFLICT/)
  })

  test('7. Real-Time Concurrency: Simultaneous booking race yields exactly 1 success (201) and 1 conflict (409)', async ({ request }) => {
    const [res1, res2] = await Promise.all([
      request.post(`${BASE_URL}/api/appointments`, {
        headers: ownerHeaders,
        data: {
          offeringId: serviceOfferingId,
          teacherId,
          locationId,
          roomId,
          startAt: raceSlotStart,
          durationMinutes: 60,
          notes: 'Racer 1',
        },
      }),
      request.post(`${BASE_URL}/api/appointments`, {
        headers: ownerHeaders,
        data: {
          offeringId: serviceOfferingId,
          teacherId,
          locationId,
          roomId,
          startAt: raceSlotStart,
          durationMinutes: 60,
          notes: 'Racer 2',
        },
      }),
    ])

    const statuses = [res1.status(), res2.status()].sort()
    expect(statuses).toEqual([201, 409])
  })

  test('8. Reschedule Appointment: Shift reservation to new non-overlapping slot (RESCHEDULE)', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/appointments/${appointmentId}/reschedule`, {
      headers: ownerHeaders,
      data: {
        startAt: rescheduledSlotStart,
        durationMinutes: 60,
        expectedVersion: 3,
      },
    })

    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.data.status).toBe('CONFIRMED')
    expect(body.data.version).toBe(4)
    expect(body.data.startAt).toBe(rescheduledSlotStart)
  })

  test('9. Complete Appointment: Mark fulfilled session as COMPLETED', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/appointments/${appointmentId}/complete`, {
      headers: ownerHeaders,
      data: {
        expectedVersion: 4,
      },
    })

    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.data.status).toBe('COMPLETED')
    expect(body.data.version).toBe(5)
    expect(body.data.completedAt).toBeDefined()
  })

  test('10. Cancellation Lifecycle: Request second appointment and cancel with audit reason (CANCELLED)', async ({ request }) => {
    const createRes = await request.post(`${BASE_URL}/api/appointments`, {
      headers: ownerHeaders,
      data: {
        offeringId: serviceOfferingId,
        teacherId,
        locationId,
        roomId,
        startAt: secondSlotStart,
        durationMinutes: 45,
      },
    })
    expect(createRes.status()).toBe(201)
    const createBody = await createRes.json()
    const secondApptId = createBody.data.id

    const cancelRes = await request.post(`${BASE_URL}/api/appointments/${secondApptId}/cancel`, {
      headers: ownerHeaders,
      data: {
        cancellationReason: 'Client requested cancellation due to personal schedule',
        expectedVersion: 1,
      },
    })
    expect(cancelRes.status()).toBe(200)
    const cancelBody = await cancelRes.json()
    expect(cancelBody.data.status).toBe('CANCELLED')
    expect(cancelBody.data.cancellationReason).toContain('Client requested cancellation')
    expect(cancelBody.data.cancelledAt).toBeDefined()
  })

  test('11. Tenant Isolation: Studio 2 cannot access Studio 1 appointments (Tenant-Safe 404/403)', async ({ request }) => {
    const res = await request.get(`${ORG_B_URL}/api/appointments/${appointmentId}`, {
      headers: orgBHeaders,
    })
    expect(res.status()).toBe(404)
  })
})
