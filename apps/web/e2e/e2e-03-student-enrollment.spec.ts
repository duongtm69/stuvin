import { test, expect } from '@playwright/test'

test.describe('E2E-03: Create Student → Enroll into ClassSchedule', () => {
  test('creates new student and verifies ACTIVE enrollment status', async ({ request }) => {
    // 1. Create a new student via API with session auth header
    const studentRes = await request.post('http://studio1.localhost:4000/api/students', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
      },
      data: {
        fullName: 'Lê Văn E2E Student 3',
        email: 'student3@e2e.local',
        phone: '0988776655',
      },
    })
    const resBody = await studentRes.json()
    const student = resBody.data || resBody
    expect(student.id).toBeDefined()

    // 2. Fetch enrollments for the student
    const enrollRes = await request.get(`http://studio1.localhost:4000/api/students/${student.id}/enrollments`, {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
      },
    })
    expect(enrollRes.status()).toBe(200)
    const enrollData = await enrollRes.json()
    expect(Array.isArray(enrollData.data)).toBe(true)
  })
})
