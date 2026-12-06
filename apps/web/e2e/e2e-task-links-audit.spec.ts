import { test, expect } from '@playwright/test'
import { prisma } from '@stuvin/db'

test.describe('Task Detail Customer and Class Links Audit', () => {
  const taskNoCustomerTitle = 'E2E Task Without Customer 999'
  const taskWithLinksTitle = 'E2E Task With Customer and Class Links 999'

  test.beforeEach(async () => {
    await prisma.staffTask.deleteMany({
      where: { title: { contains: '999' } },
    })
  })

  test.afterAll(async () => {
    await prisma.staffTask.deleteMany({
      where: { title: { contains: '999' } },
    })
  })

  test('Verify task without customer shows None (NOT Customer linked), and task with links allows clicking into detail', async ({ browser }) => {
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

    // 1. Create a task WITHOUT customer or class (urgent due date so it's top on dashboard)
    const resNoCust = await page.request.post('http://pilot-studio.localhost:4000/api/tasks', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
      },
      data: {
        title: taskNoCustomerTitle,
        description: 'Task with no customer attached',
        dueDate: new Date(Date.now() + 3600000).toISOString(),
      },
    })
    expect(resNoCust.ok()).toBeTruthy()
    const jsonNoCust = await resNoCust.json()
    const taskNoCustId = jsonNoCust.task.id

    // 2. Create a task WITH customer (stu_pilot_3) and class (cls_pilot_pilates_01)
    const resWithLinks = await page.request.post('http://pilot-studio.localhost:4000/api/tasks', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
      },
      data: {
        title: taskWithLinksTitle,
        description: 'Task linked to customer and class',
        dueDate: new Date(Date.now() + 7200000).toISOString(),
        studentId: 'stu_pilot_3',
        classId: 'cls_pilot_pilates_01',
      },
    })
    expect(resWithLinks.ok()).toBeTruthy()
    const jsonWithLinks = await resWithLinks.json()
    const taskWithLinksId = jsonWithLinks.task.id

    // 3. Navigate to Dashboard
    await page.goto('http://pilot-studio.localhost:4000/dashboard')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1500)

    // 4. Test Task WITHOUT customer
    const itemNoCust = page.locator(`#task-item-${taskNoCustId}`)
    await expect(itemNoCust).toBeVisible()
    await itemNoCust.click()
    await page.waitForTimeout(600)

    // Verify modal is open
    const modal = page.locator('#task-detail-modal')
    await expect(modal).toBeVisible()

    // It MUST NOT show "Customer linked"! It must show None / Không có
    await expect(page.locator('#task-detail-modal')).not.toContainText('Customer linked')
    await expect(page.locator('text=Task is for customer (optional)').locator('..')).toContainText(/None|Không có/)

    // Close modal
    await page.locator('#btn-close-task-detail-modal').click()
    await page.waitForTimeout(400)
    await expect(modal).not.toBeVisible()

    // 5. Test Task WITH customer and class links
    const itemWithLinks = page.locator(`#task-item-${taskWithLinksId}`)
    await expect(itemWithLinks).toBeVisible()
    await itemWithLinks.click()
    await page.waitForTimeout(600)

    await expect(modal).toBeVisible()

    // Customer link should display the real name "Hoàng Minh Tuấn"
    const customerLink = page.locator('#task-detail-customer')
    await expect(customerLink).toBeVisible()
    await expect(customerLink).toContainText('Hoàng Minh Tuấn')
    await expect(customerLink).not.toContainText('Customer linked')

    // Class link should display "Lớp Pilates Reformer & Core Strength"
    const classLink = page.locator('#task-detail-class')
    await expect(classLink).toBeVisible()
    await expect(classLink).toContainText(/Pilates Reformer/)

    // 6. Click Class link -> should navigate to class detail page!
    await classLink.click()
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1500)
    expect(page.url()).toContain('/classes/cls_pilot_pilates_01')
    await expect(page.locator('h1, h2', { hasText: /Pilates Reformer/ }).first()).toBeVisible()

    // 7. Go back to Dashboard and test Customer link
    await page.goto('http://pilot-studio.localhost:4000/dashboard')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1500)

    await page.locator(`#task-item-${taskWithLinksId}`).click()
    await page.waitForTimeout(600)

    const custLinkAgain = page.locator('#task-detail-customer')
    await expect(custLinkAgain).toBeVisible()
    await custLinkAgain.click()
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1500)
    expect(page.url()).toContain('/customers?id=stu_pilot_3')

    // Verify customer drawer is opened on customers page
    const drawer = page.locator('#customer-drawer, div[class*="fixed inset-y-0 right-0"]').first()
    await expect(drawer).toBeVisible()
    await expect(drawer).toContainText('Hoàng Minh Tuấn')

    expect(consoleErrors).toEqual([])
    await context.close()
  })

  test('Verify In Progress status badge on Dashboard and In Progress option in TaskDetailModal', async ({ browser }) => {
    const context = await browser.newContext()
    await context.addCookies([
      {
        name: 'better-auth.session_token',
        value: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        url: 'http://pilot-studio.localhost:4000',
      },
    ])

    const page = await context.newPage()
    const taskStatusTitle = 'E2E Task Status Flow 999'

    // 1. Create a task with status TODO
    const res = await page.request.post('http://pilot-studio.localhost:4000/api/tasks', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
      },
      data: {
        title: taskStatusTitle,
        description: 'Flow test for task status badge and controls',
        dueDate: new Date(Date.now() + 1800000).toISOString(),
      },
    })
    expect(res.ok()).toBeTruthy()
    const jsonRes = await res.json()
    const taskId = jsonRes.task.id

    // 2. Navigate to Dashboard
    await page.goto('http://pilot-studio.localhost:4000/dashboard')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1500)

    const taskItem = page.locator(`#task-item-${taskId}`)
    await expect(taskItem).toBeVisible()

    // Initially, there should NOT be an In Progress badge on this task item
    const inProgressBadge = page.locator(`#task-in-progress-badge-${taskId}`)
    await expect(inProgressBadge).not.toBeVisible()

    // 3. Click to open detail modal
    await taskItem.click()
    await page.waitForTimeout(600)

    const modal = page.locator('#task-detail-modal')
    await expect(modal).toBeVisible()

    // Check status badge in View mode
    const statusBadge = page.locator('#task-detail-status-badge')
    await expect(statusBadge).toBeVisible()
    await expect(statusBadge).toContainText(/To Do|Cần làm/)

    // Check "Mark in progress" button is available
    const btnMarkInProgress = page.locator('#btn-mark-task-in-progress')
    await expect(btnMarkInProgress).toBeVisible()

    // 4. Click "Mark in progress"
    await btnMarkInProgress.click()
    await page.waitForTimeout(800)

    // Verify modal status badge changes to In Progress
    await expect(statusBadge).toContainText(/In Progress|Đang thực hiện/)

    // Verify "Move to To Do" button is now shown instead
    const btnMoveTodo = page.locator('#btn-mark-task-todo')
    await expect(btnMoveTodo).toBeVisible()

    // 5. Close modal and verify Dashboard task item shows In Progress badge
    await page.locator('#btn-close-task-detail-modal').click()
    await page.waitForTimeout(400)
    await expect(modal).not.toBeVisible()

    await expect(inProgressBadge).toBeVisible()
    await expect(inProgressBadge).toContainText(/In Progress|Đang thực hiện/)

    // 6. Test Edit mode status dropdown
    await taskItem.click()
    await page.waitForTimeout(600)
    await expect(modal).toBeVisible()

    await page.locator('#btn-edit-task').click()
    await page.waitForTimeout(400)

    const selectStatus = page.locator('#select-edit-task-status')
    await expect(selectStatus).toBeVisible()
    await expect(selectStatus).toHaveValue('IN_PROGRESS')

    // Change status back to TODO via dropdown
    await selectStatus.selectOption('TODO')
    await page.locator('#btn-save-task-edit').click()
    await page.waitForTimeout(800)

    // Modal returns to View mode and shows To Do
    await expect(statusBadge).toContainText(/To Do|Cần làm/)

    // Close modal and verify Dashboard no longer has In Progress badge
    await page.locator('#btn-close-task-detail-modal').click()
    await page.waitForTimeout(400)
    await expect(inProgressBadge).not.toBeVisible()

    await context.close()
  })
})

