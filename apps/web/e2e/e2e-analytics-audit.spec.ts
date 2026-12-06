import { test, expect } from '@playwright/test'

test.describe('Analytics & Business Intelligence Audit', () => {
  test('Audit analytics overview, funnels, and reports tabs', async ({ browser }) => {
    test.setTimeout(60000)

    const context = await browser.newContext()
    await context.addCookies([
      {
        name: 'better-auth.session_token',
        value: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        url: 'http://yoga-flow.localhost:4000',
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
    // 1. TASK 9: http://yoga-flow.localhost:4000/analytics (OVERVIEW)
    // ─────────────────────────────────────────────────────────────
    await page.goto('http://yoga-flow.localhost:4000/analytics')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1500)

    // Verify Page Header & Tab navigation
    await expect(page.locator('text=Reports & Analytics').or(page.locator('text=Báo cáo & Phân tích')).first()).toBeVisible()
    await expect(page.locator('#tab-btn-overview')).toBeVisible()
    await expect(page.locator('#tab-btn-funnels')).toBeVisible()
    await expect(page.locator('#tab-btn-reports')).toBeVisible()

    // Verify Top KPI Cards
    await expect(page.locator('text=Net Revenue').or(page.locator('text=Tổng doanh thu')).first()).toBeVisible()
    await expect(page.locator('text=Bookings & Attendance').or(page.locator('text=Lượt đặt & Điểm danh')).first()).toBeVisible()

    // Test Time Range Selector
    await page.locator('button:has-text("7 days"), button:has-text("7 ngày")').first().click()
    await page.waitForTimeout(600)
    await page.locator('button:has-text("30 days"), button:has-text("30 ngày")').first().click()
    await page.waitForTimeout(600)

    // Test Compile Snapshot button
    const snapshotBtn = page.locator('#btn-compile-snapshot')
    await expect(snapshotBtn).toBeVisible()
    await snapshotBtn.click()
    await page.waitForTimeout(1500)

    // Test Subtabs (Heatmap, Performers, Cohort)
    const heatmapTab = page.locator('button:has-text("Peak Hours Heatmap"), button:has-text("Heatmap Khung Giờ")').first()
    await expect(heatmapTab).toBeVisible()
    await heatmapTab.click()
    await page.waitForTimeout(600)
    await expect(page.locator('table', { hasText: '06:00' }).first()).toBeVisible()

    const performersTab = page.locator('button:has-text("Top Teachers"), button:has-text("Top Giáo Viên")').first()
    await expect(performersTab).toBeVisible()
    await performersTab.click()
    await page.waitForTimeout(600)

    // ─────────────────────────────────────────────────────────────
    // 2. TASK 10: http://yoga-flow.localhost:4000/analytics/funnels
    // ─────────────────────────────────────────────────────────────
    await page.locator('#tab-btn-funnels').click()
    await page.waitForTimeout(1500)

    // Verify URL updated to dedicated subpage
    expect(page.url()).toMatch(/analytics(\/funnels|\?tab=funnels)/)

    // Verify Funnel Highlights
    await expect(page.locator('text=Overall Funnel Conversion').or(page.locator('text=Tỷ lệ Chuyển đổi Toàn phễu')).first()).toBeVisible()
    await expect(page.locator('text=Customer Retention Rate').or(page.locator('text=Tỷ lệ Tái đăng ký & Giữ chân')).first()).toBeVisible()

    // Verify 5 Conversion Stages
    await expect(page.locator('text=Top-of-Funnel Leads').or(page.locator('text=Tiếp cận & Khách hàng tiềm năng')).first()).toBeVisible()
    await expect(page.locator('text=Purchased Membership').or(page.locator('text=Chốt gói hội viên')).first()).toBeVisible()

    // Verify Acquisition Channels Table
    await expect(page.locator('text=Acquisition Channels Performance').or(page.locator('text=Hiệu quả theo Kênh Tiếp cận')).first()).toBeVisible()
    await expect(
      page.locator('td', { hasText: 'Facebook / Instagram Ads' })
        .or(page.locator('td', { hasText: 'WEBSITE' }))
        .or(page.locator('text=Chưa có dữ liệu kênh tiếp cận'))
        .or(page.locator('text=No channel acquisition records in this period'))
        .first()
    ).toBeVisible()

    // ─────────────────────────────────────────────────────────────
    // 3. TASK 11: http://yoga-flow.localhost:4000/analytics/reports
    // ─────────────────────────────────────────────────────────────
    await page.locator('#tab-btn-reports').click()
    await page.waitForTimeout(1500)

    // Verify URL updated to dedicated subpage
    expect(page.url()).toMatch(/analytics(\/reports|\?tab=reports)/)

    // Verify Reports Action Bar & Download buttons
    await expect(page.locator('#btn-export-revenue-csv')).toBeVisible()
    await expect(page.locator('#btn-export-teachers-csv')).toBeVisible()
    await expect(page.locator('#btn-export-classes-csv')).toBeVisible()

    // Verify Report Tables
    await expect(page.locator('text=1. Revenue Breakdown by Category').or(page.locator('text=1. Doanh thu Chi tiết theo Hạng mục')).first()).toBeVisible()
    await expect(page.locator('text=2. Instructor Performance & Utilization Sheet').or(page.locator('text=2. Hiệu suất & Tỷ lệ Tận dụng Giáo viên')).first()).toBeVisible()
    await expect(page.locator('text=3. Class Attendance & Fill Rate Sheet').or(page.locator('text=3. Tỷ lệ Lấp đầy Lớp học')).first()).toBeVisible()

    // Direct URL navigation test for dedicated subpages
    await page.goto('http://yoga-flow.localhost:4000/analytics/funnels')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1200)
    await expect(page.locator('text=Customer Acquisition & Conversion Stages').or(page.locator('text=Các Giai đoạn Phễu Khách Hàng')).first()).toBeVisible()

    await page.goto('http://yoga-flow.localhost:4000/analytics/reports')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1200)
    await expect(page.locator('#btn-export-revenue-csv')).toBeVisible()

    // Direct URL navigation test for legacy deep links (redirects to subpage)
    await page.goto('http://yoga-flow.localhost:4000/analytics?tab=funnels')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1200)
    await expect(page.locator('text=Customer Acquisition & Conversion Stages').or(page.locator('text=Các Giai đoạn Phễu Khách Hàng')).first()).toBeVisible()

    await page.goto('http://yoga-flow.localhost:4000/analytics?tab=reports')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1200)
    await expect(page.locator('#btn-export-revenue-csv')).toBeVisible()

    // Verify 0 console errors
    expect(consoleErrors).toEqual([])

    await context.close()
  })
})
