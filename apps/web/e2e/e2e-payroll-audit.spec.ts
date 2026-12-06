import { test, expect } from '@playwright/test'
import { prisma } from '@stuvin/db'

test.describe('Payroll & Staff Timesheets Audit', () => {
  test.beforeEach(async () => {
    // Clean up any test records
    await prisma.staffHour.deleteMany({
      where: { notes: { contains: 'E2E Test Shift' } },
    })
    await prisma.payRate.deleteMany({
      where: { instructorProfile: { bio: { contains: 'E2E Test Role' } } },
    })
  })

  test('Comprehensive audit of tabs: hours, pay-rates, hourly-rates', async ({ browser }) => {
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

    // Accept window.confirm dialogs
    page.on('dialog', async (dialog) => {
      await dialog.accept()
    })

    // ─────────────────────────────────────────────────────────────
    // 1. AUDIT TAB: HOURS (http://pilot-studio.localhost:4000/payroll?tab=hours)
    // ─────────────────────────────────────────────────────────────
    await page.goto('http://pilot-studio.localhost:4000/payroll?tab=hours')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1500)

    // Verify Tab Header and KPI badge
    await expect(page.locator('text=Timesheet & Attendance Logs').or(page.locator('text=Nhật ký giờ công')).first()).toBeVisible()
    await expect(page.locator('#input-search-hours')).toBeVisible()

    // Test Log Hours Modal
    const logHoursBtn = page.locator('#btn-log-hours')
    await expect(logHoursBtn).toBeVisible()
    await logHoursBtn.click()
    await page.waitForTimeout(400)

    // Select first available staff member
    const selectStaff = page.locator('#select-hour-staff')
    await expect(selectStaff).toBeVisible()
    const options = await selectStaff.locator('option').all()
    if (options.length > 1 && options[1]) {
      const val = await options[1].getAttribute('value')
      if (val) await selectStaff.selectOption(val)
    }

    // Fill form
    await page.locator('#input-hour-notes').fill('E2E Test Shift - Ca hỗ trợ lớp Reformer chuyên sâu')
    await page.locator('#input-hour-rate').fill('95000')

    // Submit log hours
    await page.locator('#btn-submit-log-hours').click()
    await page.waitForTimeout(1500)

    // Verify newly logged hours appears in table
    const createdHourRow = page.locator('tr', { hasText: 'E2E Test Shift' }).first()
    await expect(createdHourRow).toBeVisible()

    // Test search filter on hours
    await page.locator('#input-search-hours').fill('E2E Test Shift')
    await page.waitForTimeout(600)
    await expect(page.locator('tr', { hasText: 'E2E Test Shift' }).first()).toBeVisible()

    // Clear search
    await page.locator('#input-search-hours').fill('')
    await page.waitForTimeout(600)

    // Test delete hour record
    const deleteHourBtn = createdHourRow.locator('button[title*="Xóa"], button[title*="Delete"]').first()
    await deleteHourBtn.click()
    await page.waitForTimeout(1500)
    await expect(page.locator('tr', { hasText: 'E2E Test Shift' })).not.toBeVisible()

    // ─────────────────────────────────────────────────────────────
    // 2. AUDIT TAB: PAY-RATES (http://pilot-studio.localhost:4000/payroll?tab=pay-rates)
    // ─────────────────────────────────────────────────────────────
    await page.locator('#tab-btn-pay-rates').click()
    await page.waitForTimeout(1200)

    // Verify Tab Header
    await expect(page.locator('text=Teacher Pay Rate Configuration').or(page.locator('text=Cấu hình Mức thù lao Giáo viên')).first()).toBeVisible()
    await expect(page.locator('#btn-add-teacher-rate')).toBeVisible()

    // Open Add Teacher Rate Modal
    await page.locator('#btn-add-teacher-rate').click()
    await page.waitForTimeout(400)

    const selectTeacher = page.locator('#select-teacher')
    await expect(selectTeacher).toBeVisible()
    const teacherOpts = await selectTeacher.locator('option').all()
    if (teacherOpts.length > 1 && teacherOpts[1]) {
      const tVal = await teacherOpts[1].getAttribute('value')
      if (tVal) await selectTeacher.selectOption(tVal)
    }

    await page.locator('#input-rate-base').fill('280000')
    await page.locator('#input-rate-headcount').fill('25000')
    await page.locator('#input-rate-note').fill('E2E Tier Senior Instructor')

    await page.locator('#btn-submit-teacher-rate').click()
    await page.waitForTimeout(1500)

    // Verify new rate config row is rendered
    await expect(page.locator('td', { hasText: '280.000' }).first()).toBeVisible()

    // ─────────────────────────────────────────────────────────────
    // 3. AUDIT TAB: HOURLY-RATES (http://pilot-studio.localhost:4000/payroll?tab=hourly-rates)
    // ─────────────────────────────────────────────────────────────
    await page.locator('#tab-btn-hourly-rates').click()
    await page.waitForTimeout(1200)

    // Verify Tab Header
    await expect(page.locator('text=Hourly Wages by Role').or(page.locator('text=Mức lương theo giờ theo Vị trí')).first()).toBeVisible()
    await expect(page.locator('#btn-add-hourly-rate')).toBeVisible()

    // Open Add Hourly Rate Modal
    await page.locator('#btn-add-hourly-rate').click()
    await page.waitForTimeout(400)

    await page.locator('#input-role-name').fill('E2E Test Role - Kỹ sư âm thanh Studio VIP')
    await page.locator('#input-role-wage').fill('55000')

    await page.locator('#btn-submit-hourly-rate').click()
    await page.waitForTimeout(1500)

    // Verify new hourly role wage is rendered
    const roleRow = page.locator('tr', { hasText: 'E2E Test Role - Kỹ sư âm thanh Studio VIP' }).first()
    await expect(roleRow).toBeVisible()
    await expect(roleRow.locator('td', { hasText: '55.000' })).toBeVisible()

    // Test Delete Hourly Rate
    const deleteRoleBtn = roleRow.locator('button[title*="Xóa"], button[title*="Delete"]').first()
    await deleteRoleBtn.click()
    await page.waitForTimeout(1500)
    await expect(page.locator('text=E2E Test Role - Kỹ sư âm thanh Studio VIP')).not.toBeVisible()

    // Verify zero console errors
    expect(consoleErrors).toEqual([])

    await context.close()
  })
})
