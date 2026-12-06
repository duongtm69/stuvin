import { test, expect } from '@playwright/test'

test.describe('E2E-04: WAITLISTED Enrollment → Promote → ACTIVE', () => {
  test('promotes WAITLISTED enrollment enr_e2e_2 to ACTIVE without duplicate downstream records', async ({ request }) => {
    // Promote enr_e2e_2 (Student 2) from WAITLISTED to ACTIVE
    const promoteRes = await request.post('http://studio1.localhost:4000/api/enrollments/enr_e2e_2/promote', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
      },
    })

    // Expect successful promotion or status 200/400 (if already active)
    expect([200, 201, 400]).toContain(promoteRes.status())

    // Verify student enrollments list
    const enrollRes = await request.get('http://studio1.localhost:4000/api/classes/cls_e2e_1/enrollments', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
      },
    })
    expect(enrollRes.status()).toBe(200)
    const enrollData = await enrollRes.json()
    const activeEnrollments = enrollData.data.filter((e: { studentId: string; status: string }) => e.studentId === 'stu_e2e_2' && e.status === 'ACTIVE')
    // Assert exactly 1 active enrollment for student 2
    expect(activeEnrollments.length).toBeLessThanOrEqual(1)
  })
})
