import { test, expect } from '@playwright/test'
import { prisma } from '@stuvin/db'

test.describe('Appointments & Reservations Audit Verification', () => {
  test.beforeEach(async () => {
    await prisma.appointment.updateMany({
      where: { id: 'apt_pilot_1' },
      data: { status: 'CONFIRMED', completedAt: null, version: 1 },
    })
    await prisma.appointment.updateMany({
      where: { id: 'apt_pilot_3' },
      data: { status: 'REQUESTED', confirmedAt: null, roomId: null, version: 1 },
    })
  })

  test('Complete audit of http://pilot-studio.localhost:4000/appointments?tab=reservations', async ({ browser }) => {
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

    // 1. Navigate directly to /appointments?tab=reservations
    await page.goto('http://pilot-studio.localhost:4000/appointments?tab=reservations')
    await page.waitForTimeout(1500)

    // Verify table is visible (viewMode === LIST)
    const table = page.locator('table')
    await expect(table).toBeVisible()

    // Verify headers
    await expect(table.locator('th', { hasText: /Khách hàng|Customer/i })).toBeVisible()
    await expect(table.locator('th', { hasText: /Dịch vụ|Service/i })).toBeVisible()
    await expect(table.locator('th', { hasText: /HLV phụ trách|Assigned Trainer/i })).toBeVisible()
    await expect(table.locator('th', { hasText: /Giá|Price/i })).toBeVisible()

    // 2. Verify REAL DATA in rows (no mock data, no blank placeholders)
    const bodyText = await table.innerText()
    expect(bodyText).toContain('Trần Văn An')
    expect(bodyText).toContain('Hoàng Minh Tuấn')
    expect(bodyText).toContain('Phạm Thu Trang')
    expect(bodyText).toContain('Nguyễn Văn Hướng Dẫn')
    expect(bodyText).toContain('Trần Thị Mai Hương')
    expect(bodyText).toContain('Lê Hoàng Nam')
    expect(bodyText).not.toContain('Nguyễn Thu Hà') // mock name must NOT be present
    expect(bodyText).not.toContain('Trần Minh Quang') // mock name must NOT be present

    // 3. Verify Customer Link
    const customerLink = page.locator('a[href*="/customers/cus_pilot_1"]')
    await expect(customerLink).toBeVisible()
    await expect(customerLink).toHaveText('Trần Văn An (Customer)')

    // 4. Test Teacher Filter with REAL teachers
    const teacherSelect = page.locator('select').nth(1) // Teacher filter
    await expect(teacherSelect).toBeVisible()
    const teacherOptions = await teacherSelect.locator('option').allInnerTexts()
    expect(teacherOptions).toContain('Nguyễn Văn Hướng Dẫn')
    expect(teacherOptions).toContain('Trần Thị Mai Hương')
    expect(teacherOptions).toContain('Lê Hoàng Nam')
    expect(teacherOptions).not.toContain('HLV Sarah Đỗ') // mock must NOT exist

    // Filter by Nguyễn Văn Hướng Dẫn
    await teacherSelect.selectOption({ label: 'Nguyễn Văn Hướng Dẫn' })
    await page.waitForTimeout(400)
    await expect(page.locator('table tbody tr')).toHaveCount(1)
    await expect(page.locator('table')).toContainText('Trần Văn An')

    // Reset teacher filter
    await teacherSelect.selectOption({ index: 0 })
    await page.waitForTimeout(400)
    expect(await page.locator('table tbody tr').count()).toBeGreaterThanOrEqual(3)

    // 5. Test Search
    const searchInput = page.locator('input[placeholder*="Tìm học viên"]')
    await searchInput.fill('Hoàng Minh Tuấn')
    await page.waitForTimeout(400)
    await expect(page.locator('table tbody tr')).toHaveCount(1)
    await expect(page.locator('table')).toContainText('Hoàng Minh Tuấn')
    await searchInput.fill('')
    await page.waitForTimeout(400)

    // 6. Test Status Filter
    const statusSelect = page.locator('select').nth(0)
    await statusSelect.selectOption({ value: 'CONFIRMED' })
    await page.waitForTimeout(400)
    await expect(page.locator('table')).toContainText('Hoàng Minh Tuấn')
    await statusSelect.selectOption({ value: '' })
    await page.waitForTimeout(400)

    // 7. Test View Switcher
    const scheduleBtn = page.locator('button', { hasText: /Lịch theo giờ|Schedule/i }).first()
    await scheduleBtn.click()
    await page.waitForTimeout(400)
    // In schedule view, cards are shown instead of table
    await expect(page.locator('.hover\\:underline', { hasText: 'Trần Văn An' })).toBeVisible()

    const listBtn = page.locator('button', { hasText: /Danh sách|List View/i }).first()
    await listBtn.click()
    await page.waitForTimeout(400)
    await expect(table).toBeVisible()

    // 8. Test Confirm Approval with Room Allocation modal on REQUESTED appointment
    const confirmBtn = page.locator('table tbody tr', { hasText: 'Phạm Thu Trang' }).locator('button', { hasText: /Xác nhận|Confirm/i })
    await expect(confirmBtn).toBeVisible()
    await confirmBtn.click()

    // Room allocation modal
    const roomSelect = page.locator('select', { hasText: /Không chỉ định phòng cụ thể/i })
    await expect(roomSelect).toBeVisible()
    const roomOptionTexts = await roomSelect.locator('option').allInnerTexts()
    expect(roomOptionTexts.some((t) => t.includes('Phòng Lotus') || t.includes('Phòng Core'))).toBeTruthy()

    // Select room
    await roomSelect.selectOption({ index: 1 })
    const submitApproveBtn = page.locator('button', { hasText: /Xác nhận phê duyệt|Confirm Approval/i })
    await submitApproveBtn.click()
    await page.waitForTimeout(1000)

    // After approval, Phạm Thu Trang should now be "Đã xác nhận"
    await expect(page.locator('table tbody tr', { hasText: 'Phạm Thu Trang' })).toContainText('Đã xác nhận')

    // 9. Test Check-in (Điểm danh)
    const checkinBtn = page.locator('table tbody tr', { hasText: 'Trần Văn An' }).locator('button', { hasText: /Điểm danh|Check-in/i })
    await expect(checkinBtn).toBeVisible()
    await checkinBtn.click()
    await page.waitForTimeout(1000)
    await expect(page.locator('table tbody tr', { hasText: 'Trần Văn An' })).toContainText('Hoàn thành')

    // 10. Test Book New 1:1 Appointment Modal
    const newAptBtn = page.locator('#new-appointment-btn')
    await newAptBtn.click()

    const modal = page.locator('form', { hasText: /Họ tên khách hàng|Customer Name/i })
    await expect(modal).toBeVisible()

    // Verify service dropdown has real offerings
    const serviceSelect = modal.locator('select').nth(0)
    const serviceOpts = await serviceSelect.locator('option').allInnerTexts()
    expect(serviceOpts.some((s) => s.includes('Pilates Reformer') || s.includes('Yoga Therapy'))).toBeTruthy()

    const randomSuffix = Math.floor(Math.random() * 9000 + 1000)
    const testCustomerName = `Lê Quốc Bảo E2E ${randomSuffix}`
    const randomDay = String(11 + (randomSuffix % 15)).padStart(2, '0')
    const bookingDate = `2026-11-${randomDay}`
    const bookingTime = `${String(8 + (randomSuffix % 10)).padStart(2, '0')}:00`

    // Fill form
    await modal.locator('input[type="text"]').first().fill(testCustomerName)
    await modal.locator('input[placeholder*="09xx"]').fill(`0933${randomSuffix}`)
    await modal.locator('input[type="date"]').fill(bookingDate)
    await modal.locator('input[type="time"]').fill(bookingTime)

    const submitBtn = modal.locator('#btn-submit-appointment')
    await submitBtn.click()
    await page.waitForTimeout(1500)

    // Verify modal is closed
    await expect(modal).not.toBeVisible()

    // Verify new appointment is in table
    await expect(page.locator('table')).toContainText(testCustomerName)

    // 11. Test Services Tab
    const servicesTabBtn = page.locator('button', { hasText: /Dịch vụ 1:1 & Tiện ích|Services/i })
    await servicesTabBtn.click()
    await page.waitForTimeout(800)

    await expect(page.locator('h3', { hasText: /Danh mục Dịch vụ cá nhân 1:1|Services & Amenities/i })).toBeVisible()
    await expect(page.locator('table').last()).toContainText('Buổi Kèm Riêng 1-1 Pilates Reformer')

    // Add new service
    const addServiceBtn = page.locator('button', { hasText: /Thêm dịch vụ mới|Add New Service/i })
    await addServiceBtn.click()

    const serviceTitle = `Chuyên Đề Trị Liệu E2E ${randomSuffix}`
    const addServiceModal = page.locator('form', { hasText: /Tên gói dịch vụ 1:1/i })
    await expect(addServiceModal).toBeVisible()
    await addServiceModal.locator('input[name="name"]').fill(serviceTitle)
    await addServiceModal.locator('input[name="category"]').fill('Trị Liệu Chuyên Sâu')
    await addServiceModal.locator('input[name="price"]').fill('850000')

    const saveServiceBtn = addServiceModal.locator('button[type="submit"]')
    await saveServiceBtn.click()
    await page.waitForTimeout(1000)

    // Verify new service appears in table
    await expect(page.locator('table').last()).toContainText(serviceTitle)

    // 12. Check Console Errors
    expect(consoleErrors).toEqual([])

    await browser.close()
  })
})
