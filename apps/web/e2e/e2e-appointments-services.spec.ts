import { test, expect } from '@playwright/test'
import { prisma } from '@stuvin/db'

test.describe('Appointments Tab Services Audit', () => {
  test.beforeEach(async () => {
    // Clean up any previous test services
    await prisma.offering.updateMany({
      where: {
        name: { in: ['Pilates Prenatal VIP 1:1', 'Pilates Prenatal VIP 1:1 (Updated)'] },
      },
      data: { deletedAt: new Date() },
    })
  })

  test('Complete audit of http://pilot-studio.localhost:4000/appointments?tab=services', async ({ browser }) => {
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

    // Handle confirm dialog for delete
    page.on('dialog', async (dialog) => {
      await dialog.accept()
    })

    // 1. Navigate to /appointments?tab=services
    await page.goto('http://pilot-studio.localhost:4000/appointments?tab=services')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(2000)

    // 2. Verify Services KPI Stats
    await expect(page.locator('text=Tổng số gói dịch vụ 1:1')).toBeVisible({ timeout: 10000 })
    await expect(page.locator('text=Đang mở nhận đặt lịch')).toBeVisible()
    await expect(page.locator('text=Mức giá trung bình')).toBeVisible()

    // 3. Verify services table contains real DB services
    await expect(page.locator('text=Buổi Kèm Riêng 1-1 Pilates Reformer').first()).toBeVisible({ timeout: 10000 })

    // 4. Test Search filter
    const searchInput = page.locator('input[placeholder*="Tìm tên dịch vụ"]')
    await searchInput.fill('Yoga Therapy')
    await page.waitForTimeout(400)
    await expect(page.locator('text=Buổi Kèm Riêng 1-1 Yoga Therapy & Định Tuyến').first()).toBeVisible()
    await expect(page.locator('text=Buổi Kèm Riêng 1-1 Pilates Reformer')).not.toBeVisible()

    // Clear search
    await searchInput.fill('')
    await page.waitForTimeout(400)
    await expect(page.locator('text=Buổi Kèm Riêng 1-1 Pilates Reformer').first()).toBeVisible()

    // 5. Test Add New Service
    const addBtn = page.locator('#btn-add-service')
    await addBtn.click()

    await expect(page.locator('text=Thêm dịch vụ cá nhân 1:1 mới')).toBeVisible()
    await page.locator('input[name="name"]').fill('Pilates Prenatal VIP 1:1')
    await page.locator('input[name="category"]').fill('Pilates Mẹ Bầu')
    await page.locator('input[name="price"]').fill('750000')

    const submitBtn = page.locator('#btn-submit-service')
    await submitBtn.click()
    await page.waitForTimeout(1000)

    // Verify success banner and table update
    await expect(page.locator('text=Đã thêm dịch vụ mới "Pilates Prenatal VIP 1:1"')).toBeVisible()
    await expect(page.getByRole('cell', { name: 'Pilates Prenatal VIP 1:1', exact: true })).toBeVisible()
    await expect(page.locator('text=750.000').first()).toBeVisible()

    // 6. Test Edit Service
    const serviceRow = page.locator('tr', { hasText: 'Pilates Prenatal VIP 1:1' })
    const editBtn = serviceRow.locator('button', { hasText: /Sửa|Edit/i })
    await editBtn.click()

    await expect(page.locator('text=Chỉnh sửa dịch vụ cá nhân 1:1')).toBeVisible()
    const editPriceInput = page.locator('div[style*="z-index: 1000"] input[type="number"]').last()
    await editPriceInput.fill('800000')

    const saveEditBtn = page.locator('#btn-save-edit-service')
    await saveEditBtn.click()
    await page.waitForTimeout(1000)

    // Verify update
    await expect(page.locator('text=Đã cập nhật dịch vụ "Pilates Prenatal VIP 1:1"')).toBeVisible()
    await expect(page.locator('text=800.000').first()).toBeVisible()

    // 7. Test Delete Service
    const updatedRow = page.locator('tr', { hasText: 'Pilates Prenatal VIP 1:1' })
    const deleteBtn = updatedRow.locator('button', { hasText: /Xóa|Delete/i })
    await deleteBtn.click()
    await page.waitForTimeout(1000)

    // Verify deleted
    await expect(page.locator('text=Đã xóa dịch vụ "Pilates Prenatal VIP 1:1"')).toBeVisible()
    await expect(page.getByRole('cell', { name: 'Pilates Prenatal VIP 1:1', exact: true })).not.toBeVisible()

    // 8. Verify 0 console errors
    expect(consoleErrors).toEqual([])

    await browser.close()
  })
})
