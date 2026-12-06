import { test, expect } from '@playwright/test'

test.describe('E2E-07: Payroll Calculate → Add Allowance → Approve', () => {
  test('calculates period 2026-08, adds allowance, and approves period pyr_e2e_1', async ({ request }) => {
    // 1. Calculate period
    const calcRes = await request.post('http://studio1.localhost:4000/api/payroll/periods', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
      },
      data: {
        period: '2026-08',
      },
    })
    expect([200, 201]).toContain(calcRes.status())

    // 2. Add allowance
    const allowRes = await request.post('http://studio1.localhost:4000/api/payroll/periods/pyr_e2e_1/allowances', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
      },
      data: {
        teacherId: 'tch_e2e_1',
        type: 'BONUS',
        amount: 200000,
        reason: 'Thưởng đứng lớp xuất sắc E2E',
      },
    })
    expect([200, 201, 400]).toContain(allowRes.status())

    // 3. Approve period
    const approveRes = await request.post('http://studio1.localhost:4000/api/payroll/periods/pyr_e2e_1/approve', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
      },
      data: {
        approvedBy: 'usr_e2e_admin',
      },
    })
    expect(approveRes.status()).toBe(200)

    // 4. Fetch period and verify status is APPROVED
    const periodRes = await request.get('http://studio1.localhost:4000/api/payroll/periods/pyr_e2e_1', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
      },
    })
    expect(periodRes.status()).toBe(200)
    const period = await periodRes.json()
    expect(['APPROVED', 'LOCKED']).toContain(period.status)
  })
})
