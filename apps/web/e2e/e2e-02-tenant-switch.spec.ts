import { test, expect } from '@playwright/test'

test.describe('E2E-02: Organization Switch → Cache Isolation', () => {
  test('switches from Org A (studio1) to Org B (studio2) and clears Org A cached data', async ({ page, context }) => {
    await context.addCookies([
      {
        name: 'better-auth.session_token',
        value: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        url: 'http://studio1.localhost:4000',
      },
      {
        name: 'better-auth.session_token',
        value: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        url: 'http://studio2.localhost:4000',
      },
    ])

    // 1. Visit studio1 (Org A)
    await page.goto('http://studio1.localhost:4000/dashboard')
    await expect(page).toHaveURL(/.*studio1.localhost:4000/)

    // 2. Switch to studio2 (Org B)
    await page.goto('http://studio2.localhost:4000/dashboard')
    await expect(page).toHaveURL(/.*studio2.localhost:4000/)

    // 3. Verify Org A specific data (e.g. Lớp Yoga E2E) is NOT visible in Org B classes list
    await page.goto('http://studio2.localhost:4000/classes')
    await page.waitForLoadState('networkidle')
    await expect(page.locator('body')).not.toContainText('cls_e2e_1')
  })
})
