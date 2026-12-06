import { test, expect } from '@playwright/test'

test.describe('E2E-10: Cross-Tenant Resource Rejection → Tenant-Safe 404', () => {
  test('rejects Org B attempt to access Org A class schedule with 404 NOT_FOUND and zero data leakage', async ({ request }) => {
    // Attempt to access Org A class schedule (cls_e2e_1) while in Org B context (studio2)
    const res = await request.get('http://studio2.localhost:4000/api/classes/cls_e2e_1', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio2',
      },
    })

    // Expect 404 NOT_FOUND (tenant isolation)
    expect(res.status()).toBe(404)

    const body = await res.json()
    // Assert ZERO data leakage of Org A resource name ("Lớp Yoga E2E")
    expect(JSON.stringify(body)).not.toContain('Lớp Yoga E2E')
    expect(body.error).toMatch(/not found/i)
  })
})
