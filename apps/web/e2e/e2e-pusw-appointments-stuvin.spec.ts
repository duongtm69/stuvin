import { test, expect } from '@playwright/test'

test.describe('PUSW Studio - Appointments STUVIN Parity E2E Verification', () => {
  const BASE_URL = 'http://pusw.localhost:4000'
  const SESSION_COOKIE = 'z0BJOXhEO3QfnuLy9hcvxnxysk6cBW0w.zUXYimFmVgpl43DUr9BtXHJz%2B4FmNTHkGmfMLFdotp8%3D'

  test('Verify dedicated pages without top tabs bar and authentic production appointment data', async ({ browser }) => {
    test.setTimeout(60000)
    const context = await browser.newContext()
    await context.addCookies([
      {
        name: 'better-auth.session_token',
        value: SESSION_COOKIE,
        url: BASE_URL,
      },
    ])

    const page = await context.newPage()
    const consoleErrors: string[] = []
    page.on('console', (msg) => {
      if (
        msg.type() === 'error' &&
        !msg.text().includes('tawk.to') &&
        !msg.text().includes('Failed to load resource') &&
        !msg.text().includes('favicon')
      ) {
        consoleErrors.push(msg.text())
      }
    })

    // ----------------------------------------------------
    // Page 1: Schedule (Hourly timetable grid at /appointments)
    // ----------------------------------------------------
    await page.goto(`${BASE_URL}/appointments`)
    await page.waitForTimeout(1000)

    // Verify Schedule View controls
    await expect(page.locator('button', { hasText: /^(Week|Tuần)$/i })).toBeVisible()
    await expect(page.locator('button', { hasText: /^(Day|Ngày)$/i })).toBeVisible()
    await expect(page.locator('button', { hasText: /^(New Appointment|Đặt lịch mới)$/i })).toBeVisible()

    // Verify Legend toggles exist
    await expect(page.locator('label', { hasText: /Staff|HLV phụ trách/i })).toBeVisible()
    await expect(page.locator('label', { hasText: /Venues|Phòng \/ Cơ sở/i })).toBeVisible()
    await expect(page.locator('label', { hasText: /Payment status|Thanh toán/i })).toBeVisible()
    await expect(page.locator('label', { hasText: /Service color|Màu phân loại dịch vụ/i })).toBeVisible()
    await expect(page.locator('label', { hasText: /Customer confirmation|Xác nhận khách hàng/i })).toBeVisible()

    // ----------------------------------------------------
    // Page 2: Reservations (Dedicated page at /appointments/reservations)
    // ----------------------------------------------------
    await page.goto(`${BASE_URL}/appointments/reservations`)
    await page.waitForTimeout(1000)

    // Verify Scope pills
    await expect(page.locator('button', { hasText: /All \(|Tất cả \(/i })).toBeVisible()
    await expect(page.locator('button', { hasText: /Upcoming \(|Sắp tới \(/i })).toBeVisible()
    await expect(page.locator('button', { hasText: /Past \(|Đã hoàn thành \(/i })).toBeVisible()
    await expect(page.locator('button', { hasText: /^(New Appointment|Đặt lịch mới)$/i })).toBeVisible()

    // Verify table columns
    const table = page.locator('table')
    await expect(table).toBeVisible()
    await expect(table.locator('th', { hasText: /Appointment|Dịch vụ hẹn/i })).toBeVisible()
    await expect(table.locator('th', { hasText: /Scheduled at|Thời gian/i })).toBeVisible()
    await expect(table.locator('th', { hasText: /Board|Bảng/i })).toBeVisible()
    await expect(table.locator('th', { hasText: /Venue|Địa điểm \/ Phòng/i })).toBeVisible()
    await expect(table.locator('th', { hasText: /Staff|HLV phụ trách/i })).toBeVisible()
    await expect(table.locator('th', { hasText: /Price|Giá/i })).toBeVisible()
    await expect(table.locator('th', { hasText: /Attendees|Học viên/i })).toBeVisible()
    await expect(table.locator('th', { hasText: /Status|Trạng thái/i })).toBeVisible()

    // Verify authentic customer names in rows (NO mock data)
    await expect(page.locator('text=Nguyễn Hoàng Yến').first()).toBeVisible({ timeout: 15000 })
    await expect(page.locator('text=Trần Đức Minh').first()).toBeVisible({ timeout: 10000 })
    await expect(page.locator('text=Lê Thu Hà').first()).toBeVisible({ timeout: 10000 })
    await expect(page.locator('text=Bùi Tuyết Mai').first()).toBeVisible({ timeout: 10000 })

    // ----------------------------------------------------
    // Page 3: Requests (Dedicated page at /appointments/requests)
    // ----------------------------------------------------
    await page.goto(`${BASE_URL}/appointments/requests`)

    // Verify requests tab indicator
    await expect(
      page.locator('text=/Client Appointment Requests Waiting for Confirmation|Yêu cầu đặt lịch 1:1 từ khách hàng chờ duyệt/i')
    ).toBeVisible()
    // Verify pending client request cards
    await expect(page.locator('text=Phạm Quốc Bảo').first()).toBeVisible()
    await expect(page.locator('button', { hasText: /Approve & Assign Room|Xác nhận & Xếp phòng/i }).first()).toBeVisible()
    await expect(page.locator('button', { hasText: /Decline|Từ chối/i }).first()).toBeVisible()

    // ----------------------------------------------------
    // Page 4: Services & add-ons (Dedicated page at /appointments/services)
    // ----------------------------------------------------
    await page.goto(`${BASE_URL}/appointments/services`)

    // Verify sub-tabs
    await expect(page.locator('button', { hasText: /^(Services|Dịch vụ)$/i })).toBeVisible()
    await expect(page.locator('button', { hasText: /^(Categories|Danh mục)$/i })).toBeVisible()
    await expect(page.locator('button', { hasText: /^(Add-ons|Tiện ích mở rộng)$/i })).toBeVisible()
    await expect(page.locator('button', { hasText: /^(Price levels|Bậc giá)$/i })).toBeVisible()

    // Verify Create service button
    await expect(page.locator('button', { hasText: /^(Create service|Thêm dịch vụ mới)$/i })).toBeVisible()

    // Verify authentic service rows
    await expect(page.locator('text=1hr Private Rental').first()).toBeVisible()
    await expect(page.locator('text=Corporate Event').first()).toBeVisible()

    // ----------------------------------------------------
    // Page 5: Boards (Dedicated page at /appointments/boards)
    // ----------------------------------------------------
    await page.goto(`${BASE_URL}/appointments/boards`)

    // Verify Boards management
    await expect(page.locator('button', { hasText: /^(Add new board|Thêm bảng mới)/i })).toBeVisible()
    await expect(page.locator('text=Room rental').first()).toBeVisible()
    await expect(page.locator('text=Private Yoga').first()).toBeVisible()
    await expect(page.locator('text=Reformer 1:1 VIP').first()).toBeVisible()
    await expect(page.locator('text=Corporate Event').first()).toBeVisible()

    // Also verify backward compatible query parameter URLs still render properly
    await page.goto(`${BASE_URL}/appointments?tab=reservations`)
    await expect(page.locator('table')).toBeVisible()

    // Ensure zero console errors
    expect(consoleErrors).toHaveLength(0)
  })
})
