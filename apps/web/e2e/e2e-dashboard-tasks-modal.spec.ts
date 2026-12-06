import { test, expect } from '@playwright/test'
import { createTasksBrowserFixture, tasksBrowserFixtureEnabled } from './helpers/tasks-browser-fixture'

test.skip(!tasksBrowserFixtureEnabled(), 'Requires a private STUVIN_TASKS_BROWSER_FIXTURE attestation from an exclusive clone/server owner runner; global auth-rate cleanup remains the runner responsibility')
test.use({ locale: 'vi-VN' })

test.describe('STUVIN Dashboard To-do List and Task Detail Modal', () => {
  const fixture = createTasksBrowserFixture()

  test.beforeAll(async () => { await fixture.setup() })
  test.afterAll(async () => { await fixture.cleanup() })

  test('retains completed tasks, edits their details and opens the same task on /tasks', async ({ page, context }) => {
    await fixture.signIn(context)
    const consoleErrors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('tawk.to') && !msg.text().includes('Failed to load resource')) {
        consoleErrors.push(msg.text())
      }
    })

    const testTaskTitle = `STUVIN Tasks browser ${fixture.nonce}`
    const description = 'STUVIN declared task detail browser fixture'
    const createResponse = await context.request.post(`${fixture.origin}/api/tasks`, {
      headers: { Origin: fixture.origin },
      data: {
        title: testTaskTitle,
        description,
        dueDate: new Date(Date.now() + 86400000).toISOString(),
        // No assignee: this verifies the saved reminder preference, not external email delivery.
        sendReminder: true,
      },
    })
    expect(createResponse.status()).toBe(201)
    const { task: createdTask } = await createResponse.json()
    expect(createdTask).toMatchObject({ organizationId: fixture.organizationId, title: testTaskTitle, status: 'TODO', sendReminder: true })
    expect(typeof createdTask.id).toBe('string')
    expect(createdTask.id.length).toBeGreaterThan(0)

    const taskPath = `/api/tasks/${createdTask.id}`
    async function persistedTask() {
      const response = await context.request.get(fixture.origin + taskPath)
      expect(response.status()).toBe(200)
      const { task } = await response.json()
      expect(task).toMatchObject({ id: createdTask.id, organizationId: fixture.organizationId })
      return task
    }
    async function toggleTask(expectedStatus: 'TODO' | 'DONE') {
      const [response] = await Promise.all([
        page.waitForResponse((value) => new URL(value.url()).pathname === taskPath && value.request().method() === 'PATCH'),
        page.locator(`#checkbox-task-${createdTask.id}`).click(),
      ])
      expect(response.status()).toBe(200)
      expect((await response.json()).task).toMatchObject({ id: createdTask.id, status: expectedStatus })
      expect((await persistedTask()).status).toBe(expectedStatus)
    }

    await page.goto(`${fixture.origin}/dashboard`)
    await expect(page).toHaveURL(`${fixture.origin}/dashboard`)
    const taskItem = page.locator(`#task-item-${createdTask.id}`)
    const checkbox = taskItem.locator(`#checkbox-task-${createdTask.id}`)
    const taskTitle = taskItem.locator('h4')
    await expect(taskItem).toBeVisible()
    await expect(taskTitle).toHaveText(testTaskTitle)
    await expect(checkbox).toBeVisible()
    const checkboxBounds = await checkbox.boundingBox()
    const titleBounds = await taskTitle.boundingBox()
    expect(checkboxBounds).not.toBeNull()
    expect(titleBounds).not.toBeNull()
    expect(checkboxBounds!.x + checkboxBounds!.width).toBeLessThanOrEqual(titleBounds!.x)

    await toggleTask('DONE')
    await expect(taskItem).toBeVisible()
    await expect(taskTitle).toHaveClass(/line-through/)
    await expect(page.locator(`#task-completed-badge-${createdTask.id}`)).toBeVisible()

    await toggleTask('TODO')
    await expect(taskItem).toBeVisible()
    await expect(taskTitle).not.toHaveClass(/line-through/)

    await taskTitle.click()
    const modal = page.locator('#task-detail-modal')
    await expect(modal).toBeVisible()
    await expect(modal.locator('#task-detail-title')).toHaveText(testTaskTitle)
    await expect(modal.locator('#task-detail-desc')).toHaveText(description)
    await expect(modal.locator('#task-detail-reminder')).toHaveText('Có')

    await modal.locator('#btn-edit-task').click()
    const updatedTitle = `STUVIN Tasks updated ${fixture.nonce}`
    const updatedDescription = `STUVIN updated task detail ${fixture.nonce}`
    await modal.locator('#input-edit-task-title').fill(updatedTitle)
    await modal.locator('#input-edit-task-desc').fill(updatedDescription)
    const [saveResponse] = await Promise.all([
      page.waitForResponse((value) => new URL(value.url()).pathname === taskPath && value.request().method() === 'PATCH'),
      modal.locator('#btn-save-task-edit').click(),
    ])
    expect(saveResponse.status()).toBe(200)
    await expect(modal.locator('#task-detail-title')).toHaveText(updatedTitle)
    await expect(modal.locator('#task-detail-desc')).toHaveText(updatedDescription)
    expect(await persistedTask()).toMatchObject({ title: updatedTitle, description: updatedDescription, status: 'TODO', sendReminder: true })

    await modal.locator('#btn-close-task-detail-modal').click()
    await expect(modal).not.toBeVisible()
    await expect(taskTitle).toHaveText(updatedTitle)

    await page.goto(`${fixture.origin}/tasks`)
    await expect(page).toHaveURL(`${fixture.origin}/tasks`)
    const taskCard = page.locator(`#task-row-${createdTask.id}`)
    await expect(taskCard).toBeVisible()
    await expect(taskCard.locator('h4')).toHaveText(updatedTitle)
    await taskCard.locator('h4').click()
    await expect(modal).toBeVisible()
    await expect(modal.locator('#task-detail-title')).toHaveText(updatedTitle)
    await expect(modal.locator('#task-detail-desc')).toHaveText(updatedDescription)
    await expect(modal.locator('#task-detail-reminder')).toHaveText('Có')
    await modal.locator('#btn-close-task-detail-modal').click()
    await expect(modal).not.toBeVisible()
    expect(consoleErrors).toEqual([])
  })
})
