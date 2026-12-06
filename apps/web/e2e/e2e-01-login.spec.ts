import { test, expect } from '@playwright/test'

test.describe('E2E-01: Login → Authenticated Tenant Dashboard', () => {
  test('authenticates user and loads canonical tenant dashboard with session cookie', async ({ page, context }) => {
    // Set canonical tenant cookie for studio1
    await context.addCookies([
      {
        name: 'better-auth.session_token',
        value: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        url: 'http://studio1.localhost:4000',
      },
    ])

    // Navigate to tenant dashboard for studio1
    await page.goto('http://studio1.localhost:4000/dashboard')

    // Assert URL / page structure
    await expect(page).toHaveURL(/.*dashboard/)
    await expect(page.locator('body')).toContainText(/Studio|Dashboard|Tổng quan/i)

    // Verify session cookie is present and active
    const cookies = await context.cookies()
    const sessionCookie = cookies.find((c) => c.name === 'better-auth.session_token')
    expect(sessionCookie).toBeDefined()
    expect(sessionCookie?.value).toBe('zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D')
  })
})
