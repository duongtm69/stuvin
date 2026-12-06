import { test, expect } from '@playwright/test'
import { prisma } from '@stuvin/db'

test.describe('Tasks Page Audit', () => {
  test.beforeEach(async () => {
    await prisma.staffTask.deleteMany({
      where: { title: 'Kiểm tra chất lượng máy Reformer Studio VIP E2E' },
    })
  })

  test('Complete audit of http://pilot-studio.localhost:4000/tasks', async ({ browser }) => {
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

    // Accept confirm dialogs
    page.on('dialog', async (dialog) => {
      await dialog.accept()
    })

    // 1. Navigate to /tasks
    await page.goto('http://pilot-studio.localhost:4000/tasks')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1500)

    // Verify Page Header and KPI cards
    await expect(page.locator('h1', { hasText: /Việc Cần Làm|Operational Tasks/i })).toBeVisible()
    await expect(page.locator('text=Tổng công việc').or(page.locator('text=Total Tasks')).first()).toBeVisible()
    await expect(page.locator('text=Chờ xử lý').or(page.locator('text=To Do')).first()).toBeVisible()
    await expect(page.locator('text=Đang thực hiện').or(page.locator('text=In Progress')).first()).toBeVisible()
    await expect(page.locator('text=Đã hoàn thành').or(page.locator('text=Completed')).first()).toBeVisible()

    // Verify task list has items
    const taskRows = page.locator('div[class*="rounded-2xl border"]')
    await expect(taskRows.first()).toBeVisible()

    // 2. Test Search Filter
    const existingTitle = (await page.locator('h4').first().textContent())?.trim() || ''
    const searchTerm = existingTitle.slice(0, 10)

    const searchInput = page.locator('input[placeholder*="Tìm kiếm công việc"], input[placeholder*="Search tasks"]')
    await searchInput.fill(searchTerm)
    await page.waitForTimeout(500)
    await expect(page.locator('h4', { hasText: searchTerm }).first()).toBeVisible()

    // Test non-existent search
    await searchInput.fill('CongViecKhongTonTai999')
    await page.waitForTimeout(500)
    await expect(page.locator('text=Không có công việc nào').or(page.locator('text=No tasks found'))).toBeVisible()

    // Clear search
    await searchInput.fill('')
    await page.waitForTimeout(500)

    // 3. Test Create New Task Modal
    const createTaskBtn = page.locator('#btn-create-task')
    await createTaskBtn.click()
    await page.waitForTimeout(500)

    await expect(page.locator('text=Thêm việc cần làm').or(page.locator('text=Add task')).first()).toBeVisible()

    // Fill form
    const taskTitleInput = page.locator('div[class*="animate-in"] input[type="text"]').first()
    await taskTitleInput.fill('Kiểm tra chất lượng máy Reformer Studio VIP E2E')

    const taskDescInput = page.locator('div[class*="animate-in"] textarea').first()
    await taskDescInput.fill('Ghi chép tình trạng bảo dưỡng máy lò xo trước ca học tối.')

    // Submit form
    const submitBtn = page.locator('#btn-submit-create-task')
    await submitBtn.click()
    await page.waitForTimeout(1500)

    // Verify created task is visible in the list
    await expect(page.locator('text=Kiểm tra chất lượng máy Reformer Studio VIP E2E').first()).toBeVisible()

    // 4. Test Toggle Status (Checkbox Click)
    const taskCard = page.locator('div[class*="rounded-2xl border"]', { hasText: 'Kiểm tra chất lượng máy Reformer Studio VIP E2E' }).first()
    const checkboxBtn = taskCard.locator('button').first()
    await checkboxBtn.click()
    await page.waitForTimeout(1000)

    // 5. Test Delete Task
    const cardToDelete = page.locator('div[class*="rounded-2xl border"]', { hasText: 'Kiểm tra chất lượng máy Reformer Studio VIP E2E' }).first()
    const deleteBtn = cardToDelete.locator('button').last()
    await deleteBtn.click()
    await page.waitForTimeout(400)

    // Click confirm delete modal
    const confirmDeleteBtn = page.locator('#btn-confirm-delete-task')
    await expect(confirmDeleteBtn).toBeVisible()
    const [delResponse] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/tasks') && res.request().method() === 'DELETE', { timeout: 10000 }),
      confirmDeleteBtn.click(),
    ])
    console.log('DEL STATUS:', delResponse.status(), await delResponse.text())
    await page.waitForTimeout(1500)

    // Verify task is deleted
    await expect(page.locator('text=Kiểm tra chất lượng máy Reformer Studio VIP E2E')).not.toBeVisible()

    // Clean up if any leftovers
    await prisma.staffTask.deleteMany({
      where: { title: 'Kiểm tra chất lượng máy Reformer Studio VIP E2E' },
    })

    // Verify 0 console errors
    expect(consoleErrors).toEqual([])

    await browser.close()
  })
})
