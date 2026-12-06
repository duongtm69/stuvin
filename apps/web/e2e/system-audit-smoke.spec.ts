import { expect, test } from '@playwright/test'

test('public home and login render after framework upgrade', async ({ page }) => {
  test.setTimeout(120_000)
  for (const path of ['/', '/login']) {
    const response = await page.goto(path, { waitUntil: 'domcontentloaded' })
    expect(response?.status()).toBeLessThan(400)
    await expect(page.locator('body')).not.toContainText('Application error')
  }
})

test('anonymous tenant API request cannot read customer data', async ({ request }) => {
  const response = await request.get('http://pilot-studio.localhost:4000/api/customers')
  expect([401, 403, 404]).toContain(response.status())
})
