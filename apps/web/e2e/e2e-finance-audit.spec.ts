import { test, expect } from '@playwright/test'

test.describe('Finance & Invoices Module Audit', () => {
  test('Audit invoices list, dunning queue, and payment gateway settings tabs', async ({ browser }) => {
    test.setTimeout(60000)

    const context = await browser.newContext()
    await context.addCookies([
      {
        name: 'better-auth.session_token',
        value: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        url: 'http://pilot-studio.localhost:4000',
      },
    ])

    const page = await context.newPage()
    const consoleErrors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('tawk.to') && !msg.text().includes('Failed to load resource')) {
        consoleErrors.push(msg.text())
      }
    })

    // ─────────────────────────────────────────────────────────────
    // 1. INVOICES TAB: http://pilot-studio.localhost:4000/finance
    // ─────────────────────────────────────────────────────────────
    await page.goto('http://pilot-studio.localhost:4000/finance')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1500)

    // Verify Page Header & Tabs
    await expect(page.locator('text=Finance & Invoice Management').or(page.locator('text=Tài chính & Quản lý Hóa đơn')).first()).toBeVisible()
    await expect(page.locator('#tab-btn-invoices')).toBeVisible()
    await expect(page.locator('#tab-btn-dunning')).toBeVisible()
    await expect(page.locator('#tab-btn-settings')).toBeVisible()

    // Verify KPI Cards
    await expect(page.locator('text=Total Realized Revenue').or(page.locator('text=Tổng thực thu')).first()).toBeVisible()
    await expect(page.locator('text=Overdue Invoices').or(page.locator('text=Hóa đơn quá hạn')).first()).toBeVisible()

    // Verify Export Dropdown
    await page.locator('#btn-export-dropdown').click()
    await page.waitForTimeout(300)
    await expect(page.locator('#btn-export-csv')).toBeVisible()
    await expect(page.locator('#btn-export-pdf')).toBeVisible()
    // Trigger CSV export
    await page.locator('#btn-export-csv').click()
    await page.waitForTimeout(500)

    // Check if table rows exist
    const detailsButtons = page.locator('button:has-text("Details"), button:has-text("Chi tiết")')
    const count = await detailsButtons.count()
    if (count > 0) {
      // Click first invoice details
      await detailsButtons.first().click()
      await page.waitForTimeout(800)

      // Verify drawer opens
      await expect(page.locator('#invoice-detail-drawer')).toBeVisible()

      // Close drawer
      await page.locator('#btn-close-invoice-drawer').click()
      await page.waitForTimeout(400)
    }

    // ─────────────────────────────────────────────────────────────
    // 2. DUNNING TAB: http://pilot-studio.localhost:4000/finance?tab=dunning
    // ─────────────────────────────────────────────────────────────
    await page.locator('#tab-btn-dunning').click()
    await page.waitForTimeout(1500)

    // Verify URL
    expect(page.url()).toContain('tab=dunning')

    // Verify Filter Cards
    await expect(page.locator('#filter-dunning-all')).toBeVisible()
    await expect(page.locator('#filter-dunning-failed')).toBeVisible()
    await expect(page.locator('#filter-dunning-overdue')).toBeVisible()

    // Click filter cards
    await page.locator('#filter-dunning-failed').click()
    await page.waitForTimeout(400)
    await page.locator('#filter-dunning-overdue').click()
    await page.waitForTimeout(400)
    await page.locator('#filter-dunning-all').click()
    await page.waitForTimeout(400)

    // Test Refresh Button
    await page.locator('#btn-dunning-refresh').click()
    await page.waitForTimeout(600)

    // ─────────────────────────────────────────────────────────────
    // 3. SETTINGS TAB: http://pilot-studio.localhost:4000/finance?tab=settings
    // ─────────────────────────────────────────────────────────────
    await page.locator('#tab-btn-settings').click()
    await page.waitForTimeout(1500)

    // Verify URL
    expect(page.url()).toContain('tab=settings')

    // Verify Form Inputs
    await expect(page.locator('#input-bank-name')).toBeVisible()
    await expect(page.locator('#input-bank-account')).toBeVisible()
    await expect(page.locator('#input-account-name')).toBeVisible()
    await expect(page.locator('#btn-save-finance-settings')).toBeVisible()

    // Update settings form and save
    await page.locator('#input-bank-account').fill('9876543210')
    await page.locator('#btn-save-finance-settings').click()
    await page.waitForTimeout(1200)

    // Direct URL navigation check for deep links
    await page.goto('http://pilot-studio.localhost:4000/finance?tab=dunning')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1000)
    await expect(page.locator('#filter-dunning-all')).toBeVisible()

    await page.goto('http://pilot-studio.localhost:4000/finance?tab=settings')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1000)
    await expect(page.locator('#btn-save-finance-settings')).toBeVisible()

    // Verify 0 console errors
    expect(consoleErrors).toEqual([])

    await context.close()
  })
})
