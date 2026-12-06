import { test, expect } from '@playwright/test'

test.describe('E2E-05: Attendance → Lock Session → Read-Only UI & API Rejection', () => {
  test('locks attendance session sess_e2e_1 and asserts subsequent mutation API is rejected', async ({ request }) => {
    // 1. Lock the session
    const lockRes = await request.post('http://studio1.localhost:4000/api/attendance/sessions/sess_e2e_1/lock', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
      },
    })
    expect([200, 400]).toContain(lockRes.status())

    // 2. Attempt direct attendance mutation on locked session -> expect 400 Bad Request
    const mutateRes = await request.post('http://studio1.localhost:4000/api/attendance/sessions/sess_e2e_1', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
      },
      data: {
        studentId: 'stu_e2e_1',
        status: 'ABSENT',
      },
    })
    expect([400, 403]).toContain(mutateRes.status())
    const errBody = await mutateRes.json()
    expect(errBody.error).toMatch(/locked|khóa|forbidden/i)
  })
})
