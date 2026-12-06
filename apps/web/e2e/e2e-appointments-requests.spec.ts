import { test, expect } from '@playwright/test'
import { prisma } from '@stuvin/db'

test.describe('Appointments Tab Requests Audit', () => {
  test.beforeEach(async () => {
    // Ensure apt_pilot_3 is REQUESTED for testing
    await prisma.appointment.updateMany({
      where: { id: 'apt_pilot_3' },
      data: {
        status: 'REQUESTED',
        confirmedAt: null,
        completedAt: null,
        roomId: null,
        cancellationReason: null,
        notes: 'Khách muốn tập buổi đầu đánh giá tư thế',
        version: 1,
      },
    })
  })

  test('Complete audit of http://pilot-studio.localhost:4000/appointments?tab=requests', async ({ browser }) => {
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

    // 1. Navigate to /appointments?tab=requests
    await page.goto('http://pilot-studio.localhost:4000/appointments?tab=requests')
    await page.waitForTimeout(1500)

    // Verify subnavigation tab requests is active
    const requestsTab = page.locator('button', { hasText: /Yêu cầu chờ duyệt|Pending Requests/i })
    await expect(requestsTab).toBeVisible()

    // 2. Verify filter indicator pill
    await expect(page.locator('text=Lọc: Yêu cầu chờ duyệt')).toBeVisible()

    // 3. Verify only REQUESTED items are displayed
    await expect(page.locator('text=Phạm Thu Trang')).toBeVisible()
    await expect(page.locator('text=Trần Văn An')).not.toBeVisible() // CONFIRMED should NOT be in requests tab
    await expect(page.locator('text=Hoàng Minh Tuấn')).not.toBeVisible() // CONFIRMED should NOT be in requests tab

    // Verify notes displayed
    await expect(page.locator('text=Khách muốn tập buổi đầu đánh giá tư thế')).toBeVisible()

    // 4. Test Teacher Filter
    const teacherSelect = page.locator('select', { hasText: /Tất cả HLV|All Trainers/i })
    await teacherSelect.selectOption({ label: 'Nguyễn Văn Hướng Dẫn' })
    await page.waitForTimeout(400)
    // Should show friendly empty state
    await expect(page.locator('text=Không có yêu cầu chờ duyệt nào')).toBeVisible()

    // Reset teacher filter
    await teacherSelect.selectOption({ index: 0 })
    await page.waitForTimeout(400)
    await expect(page.locator('text=Phạm Thu Trang')).toBeVisible()

    // 5. Test Confirm Approval Flow
    const confirmBtn = page.locator('button', { hasText: /Xác nhận|Confirm/i }).first()
    await confirmBtn.click()

    // Room modal
    const approveModal = page.locator('div', { hasText: /Phê duyệt yêu cầu đặt lịch/i }).last()
    await expect(approveModal).toBeVisible()
    await expect(page.locator('text=Khách muốn tập buổi đầu đánh giá tư thế').last()).toBeVisible()

    const roomSelect = page.locator('select', { hasText: /Không chỉ định phòng cụ thể/i })
    await expect(roomSelect).toBeVisible()
    await roomSelect.selectOption({ index: 1 })

    const submitApproveBtn = page.locator('button', { hasText: /Xác nhận phê duyệt|Confirm Approval/i })
    await submitApproveBtn.click()
    await page.waitForTimeout(1000)

    // Verify success message
    await expect(page.locator('text=Đã phê duyệt và xếp phòng thành công cho Phạm Thu Trang!')).toBeVisible()
    // Tab now has 0 requests -> Shows empty state
    await expect(page.locator('text=Không có yêu cầu chờ duyệt nào')).toBeVisible()

    // 6. Reset apt_pilot_3 back to REQUESTED and test Decline Flow
    await prisma.appointment.update({
      where: { id: 'apt_pilot_3' },
      data: { status: 'REQUESTED', roomId: null, version: 1 },
    })
    await page.reload()
    await page.waitForTimeout(1500)

    await expect(page.locator('text=Phạm Thu Trang')).toBeVisible()

    // Click Decline button
    const declineBtn = page.locator('button', { hasText: /Từ chối|Decline/i }).first()
    await declineBtn.click()

    // Decline modal
    await expect(page.locator('text=Từ chối yêu cầu đặt lịch (1:1)')).toBeVisible()
    await expect(page.locator('text=Phạm Thu Trang').last()).toBeVisible()

    // Select reason
    const reasonSelect = page.locator('select', { hasText: /Chọn lý do hoặc nhập tùy chỉnh/i })
    await expect(reasonSelect).toBeVisible()
    await reasonSelect.selectOption({ index: 1 })

    const submitDeclineBtn = page.locator('#btn-confirm-decline')
    await submitDeclineBtn.click()
    await page.waitForTimeout(1000)

    // Verify decline message
    await expect(page.locator('text=Đã từ chối yêu cầu đặt lịch của Phạm Thu Trang.')).toBeVisible()
    await expect(page.locator('text=Không có yêu cầu chờ duyệt nào')).toBeVisible()

    // Verify DB updated to DECLINED
    const aptInDb = await prisma.appointment.findUnique({ where: { id: 'apt_pilot_3' } })
    expect(aptInDb?.status).toBe('DECLINED')

    // Verify 0 console errors
    expect(consoleErrors).toEqual([])

    await browser.close()
  })
})
