import { test, expect } from '@playwright/test'

test.describe('Community Feed & Discussions Audit', () => {

  test('Audit community page: feed, search, create draft, publish, and archive', async ({ browser }) => {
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

    // Accept window.confirm
    page.on('dialog', async (dialog) => {
      await dialog.accept()
    })

    // Navigate to /community
    await page.goto('http://pilot-studio.localhost:4000/community')
    await page.waitForLoadState('domcontentloaded')
    await page.waitForTimeout(1500)

    // 1. Verify Page Title & Actions
    await expect(page.locator('text=Studio Community Feed').or(page.locator('text=Cộng đồng Studio')).first()).toBeVisible()
    await expect(page.locator('#btn-open-create-post')).toBeVisible()
    await expect(page.locator('#input-search-community')).toBeVisible()

    // 2. Verify Tabs
    await expect(page.locator('#tab-all')).toBeVisible()
    await expect(page.locator('#tab-published')).toBeVisible()
    await expect(page.locator('#tab-draft')).toBeVisible()
    await expect(page.locator('#tab-archived')).toBeVisible()

    // 3. Create a Published Post
    await page.locator('#btn-open-create-post').click()
    await page.waitForTimeout(500)

    const postTitle1 = 'E2E Test Post - Thông báo khai giảng khóa huấn luyện Pilates'
    const postContent1 = 'Chào mừng các học viên đến với khóa huấn luyện chuyên sâu reformer cùng master trainer!'

    await page.locator('#input-post-title').fill(postTitle1)
    await page.locator('#input-post-content').fill(postContent1)
    // publishImmediately is checked by default
    await page.locator('#btn-submit-post').click()
    await page.waitForTimeout(2000)

    // Verify post is created and visible in the feed
    await expect(page.locator(`text=${postTitle1}`).first()).toBeVisible()

    // 4. Test Search Toolbar
    await page.locator('#input-search-community').fill('khai giảng khóa huấn luyện')
    await page.waitForTimeout(600)
    await expect(page.locator(`text=${postTitle1}`).first()).toBeVisible()

    await page.locator('#input-search-community').fill('')
    await page.waitForTimeout(600)

    // 5. Create a Draft Post
    await page.locator('#btn-open-create-post').click()
    await page.waitForTimeout(500)

    const postTitle2 = 'E2E Test Post - Bản nháp kế hoạch nâng cấp studio 2026'
    const postContent2 = 'Chi tiết trang bị máy tập cao cấp sắp cập bến.'

    await page.locator('#input-post-title').fill(postTitle2)
    await page.locator('#input-post-content').fill(postContent2)
    // Uncheck publishImmediately to save as draft
    await page.locator('#publishImmediately').uncheck()
    await page.locator('#btn-submit-post').click()
    await page.waitForTimeout(2000)

    // Switch to Draft tab
    await page.locator('#tab-draft').click()
    await page.waitForTimeout(1000)

    // Verify draft post appears and has "Publish Now" button
    const draftPostCard = page.locator(`div:has-text("${postTitle2}")`).first()
    await expect(draftPostCard).toBeVisible()
    const publishNowBtn = page.locator('button:has-text("Publish Now"), button:has-text("Xuất bản ngay")').first()
    await expect(publishNowBtn).toBeVisible()

    // 6. Publish the Draft Post
    await publishNowBtn.click()
    await page.waitForTimeout(2000)

    // Switch to Published tab
    await page.locator('#tab-published').click()
    await page.waitForTimeout(1000)
    await expect(page.locator(`text=${postTitle2}`).first()).toBeVisible()

    // 7. Archive the first post
    const archiveBtn = page.locator('button[data-testid^="btn-archive-post-"]').first()
    await expect(archiveBtn).toBeVisible()
    await archiveBtn.click()
    await page.waitForTimeout(2000)

    // Switch to Archived tab
    await page.locator('#tab-archived').click()
    await page.waitForTimeout(1000)
    await expect(page.locator('text=E2E Test Post').first()).toBeVisible()

    // Verify 0 console errors
    expect(consoleErrors).toEqual([])

    await context.close()
  })
})
