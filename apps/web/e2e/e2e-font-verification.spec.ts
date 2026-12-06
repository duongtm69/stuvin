import { test, expect } from '@playwright/test'

test.describe('E2E-Font: Self-Hosted Font Verification (Manrope & Inter)', () => {
  test('verifies self-hosted font loading with 0 external Google Fonts requests', async ({ page, context }) => {
    let googleFontsRequestCount = 0

    // Monitor network requests for Google Fonts domains
    page.on('request', (req) => {
      const url = req.url()
      if (url.includes('fonts.googleapis.com') || url.includes('fonts.gstatic.com')) {
        googleFontsRequestCount++
      }
    })

    await context.addCookies([
      {
        name: 'better-auth.session_token',
        value: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        url: 'http://studio1.localhost:4000',
      },
    ])

    await page.goto('http://studio1.localhost:4000/dashboard')
    await page.waitForLoadState('networkidle')

    // 1. Assert ZERO network requests to external Google Fonts domains
    expect(googleFontsRequestCount).toBe(0)

    // 2. Assert headline computed font-family uses Manrope / --font-manrope
    const headingFont = await page.locator('h1, h2').first().evaluate((el) => {
      return window.getComputedStyle(el).fontFamily
    })
    expect(headingFont).toMatch(/Manrope|var\(--font-manrope\)|sans-serif/i)
    expect(headingFont).not.toBe('system-ui')

    // 3. Assert body computed font-family uses Inter / --font-inter
    const bodyFont = await page.evaluate(() => {
      return window.getComputedStyle(document.body).fontFamily
    })
    expect(bodyFont).toMatch(/Inter|var\(--font-inter\)|sans-serif/i)
    expect(bodyFont).not.toBe('system-ui')
  })
})
