import { test, expect } from '@playwright/test'
import { prisma } from '@stuvin/db'

test.describe('Customers Page Audit', () => {
  test('Complete audit of http://pilot-studio.localhost:4000/customers', async ({ browser }) => {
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

    // 1. Navigate to /customers
    await page.goto('http://pilot-studio.localhost:4000/customers')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1500)

    // Check page header and button
    await expect(page.locator('h1', { hasText: /Khách hàng|Customers/i })).toBeVisible()
    const newCustomerBtn = page.locator('#btn-create-customer')
    await expect(newCustomerBtn).toBeVisible()

    // 2. Test Customer Directory list
    await expect(page.locator('text=Trần Văn An').first()).toBeVisible()

    // Test Search customer
    const searchInput = page.locator('input[placeholder*="Tìm tên, mã KH"], input[placeholder*="Search name"]')
    await searchInput.fill('Trần Văn An')
    await page.waitForTimeout(600)
    await expect(page.locator('text=Trần Văn An').first()).toBeVisible()

    // Test non-existent search
    await searchInput.fill('KhachHangKhongTonTai999')
    await page.waitForTimeout(600)
    await expect(page.locator('text=Không có khách hàng nào.').or(page.locator('text=No customers found'))).toBeVisible()

    // Clear search
    await searchInput.fill('')
    await page.waitForTimeout(600)
    await expect(page.locator('text=Trần Văn An').first()).toBeVisible()

    // 3. Test Drawer click
    const customerRow = page.locator('tr', { hasText: 'Trần Văn An' }).first()
    await customerRow.click()
    await page.waitForTimeout(600)
    // Drawer should open
    await expect(page.locator('text=Hồ sơ khách hàng').or(page.locator('text=Customer Profile'))).toBeVisible()
    // Close drawer
    await page.locator('button[aria-label="Đóng"], button[aria-label="Close"]').first().click()
    await page.waitForTimeout(400)

    // 4. Test Dedicated Page: Tags
    await page.goto('http://pilot-studio.localhost:4000/customers/tags')
    await page.waitForLoadState('domcontentloaded')
    await expect(page.locator('h1', { hasText: /Thẻ phân loại|Tags/i })).toBeVisible()
    await expect(page.locator('button', { hasText: /Tạo thẻ mới|Create new tag/i })).toBeVisible()

    // 5. Test Dedicated Page: Notes
    await page.goto('http://pilot-studio.localhost:4000/customers/notes')
    await page.waitForLoadState('domcontentloaded')
    await expect(page.locator('h1', { hasText: /Ghi chú|Notes/i })).toBeVisible()

    // 6. Test Dedicated Page: Payment Plans
    await page.goto('http://pilot-studio.localhost:4000/customers/payment-plans')
    await page.waitForLoadState('domcontentloaded')
    await expect(page.locator('h1', { hasText: /Kế hoạch trả góp|Payment plans/i })).toBeVisible()

    // 7. Test Dedicated Page: Custom Fields
    await page.goto('http://pilot-studio.localhost:4000/customers/fields')
    await page.waitForLoadState('domcontentloaded')
    await expect(page.locator('h1', { hasText: /Trường thông tin khách hàng|Customer information fields/i })).toBeVisible()

    // 8. Return to CRM and test legacy query redirect
    await page.goto('http://pilot-studio.localhost:4000/customers?tab=tags')
    await page.waitForURL('**/customers/tags')
    await page.goto('http://pilot-studio.localhost:4000/customers')
    await page.waitForLoadState('domcontentloaded')

    // 9. Test Create New Customer Modal
    await newCustomerBtn.click()
    await expect(page.locator('text=Thêm khách hàng mới (CRM)').or(page.locator('text=New Customer (CRM)'))).toBeVisible()

    const nameInput = page.locator('input[placeholder*="Nguyễn Thị Lan"], input[placeholder*="Nguyen Thi Lan"]')
    await nameInput.fill('Khách Hàng VIP Test CRM')

    const phoneInput = page.locator('input[placeholder*="0912345678"]')
    await phoneInput.fill('0977889900')

    const saveCustomerBtn = page.locator('#btn-submit-create-customer')
    await saveCustomerBtn.click()
    await page.waitForTimeout(1500)

    // Customer should now appear in the list
    await expect(page.locator('text=Khách Hàng VIP Test CRM').first()).toBeVisible()

    // Clean up created customer
    const createdCustomers = await prisma.customerProfile.findMany({
      where: { fullName: 'Khách Hàng VIP Test CRM' },
    })
    for (const c of createdCustomers) {
      await prisma.customerRelationship.deleteMany({ where: { OR: [{ customerId: c.id }, { relatedCustomerId: c.id }] } })
      await prisma.customerProfile.delete({ where: { id: c.id } })
    }

    // Verify 0 console errors
    expect(consoleErrors).toEqual([])

    await browser.close()
  })
})
