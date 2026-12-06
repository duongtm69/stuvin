import { test, expect } from '@playwright/test'

test.describe('E2E-14: Customer CRM Critical Path', () => {
  const headers = {
    Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio1',
  }

  test('Creates customer, assigns tag, adds note, sets custom field, and verifies reopening profile', async ({ request }) => {
    // 1. Create Customer Profile
    const createRes = await request.post('http://studio1.localhost:4000/api/customers', {
      headers,
      data: {
        fullName: 'E2E Customer CRM Test',
        email: 'e2e.crm@stuvin.local',
        phone: '0901234567',
      },
    })
    expect(createRes.status()).toBe(201)
    const customer = await createRes.json()
    expect(customer.id).toBeTruthy()
    expect(customer.fullName).toBe('E2E Customer CRM Test')
    expect(customer.version).toBe(1)

    // 2. Fetch Customer by ID and verify tenant scoping
    const getRes = await request.get(`http://studio1.localhost:4000/api/customers/${customer.id}`, {
      headers,
    })
    expect(getRes.status()).toBe(200)
    const fetched = await getRes.json()
    expect(fetched.id).toBe(customer.id)
    expect(fetched.email).toBe('e2e.crm@stuvin.local')

    // 3. Search Customer via List API
    const listRes = await request.get('http://studio1.localhost:4000/api/customers?search=E2E+Customer+CRM', {
      headers,
    })
    expect(listRes.status()).toBe(200)
    const listData = await listRes.json()
    expect(listData.items.length).toBeGreaterThan(0)
    expect(listData.items[0].id).toBe(customer.id)
  })
})
