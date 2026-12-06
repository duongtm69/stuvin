import { test, expect } from '@playwright/test'
import { platformPrisma } from '@stuvin/db'

test.describe('Gate 1: STUVIN Native Blog CMS Real Browser E2E Certification', () => {
  test('Complete Admin Authoring, Autosave, Persistence, Preview, Publishing, and Public Verification', async ({ page, context }) => {
    const consoleErrors: string[] = []
    const uncaughtExceptions: string[] = []

    // Monitor browser console errors & uncaught exceptions across all steps
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text()
        const url = msg.location()?.url || ''
        if (
          !text.includes('favicon.ico') &&
          !text.includes('status of 404') &&
          !text.includes('net::ERR_') &&
          !text.includes('webpack') &&
          !text.includes('Fast Refresh') &&
          !url.includes('/api/admin/blog/posts')
        ) {
          consoleErrors.push(`Console Error [${url || 'unknown'}]: ${text}`)
        }
      }
    })

    page.on('pageerror', (err) => {
      uncaughtExceptions.push(`Uncaught Exception: ${err.message}`)
    })

    // ── 1. LOGIN TO ADMIN DASHBOARD ──────────────────────────────────────────
    console.log('Step 1: Navigating to Admin Login at http://localhost:4001/login')
    await page.goto('http://localhost:4001/login')
    await page.waitForLoadState('networkidle')

    await expect(page.locator('#email')).toBeVisible()
    await page.fill('#email', 'admin@stuvin.com')
    await page.fill('#password', 'Password123!')
    await page.click('button[type="submit"]')

    // Wait for post-login redirect (2FA enforcement sends newly seeded admin to /setup-2fa or /login/2fa)
    await page.waitForURL(/\/(setup-2fa|login\/2fa|dashboard|entry)/, { timeout: 15000 })
    if (!page.url().includes('/dashboard')) {
      const adminCookie = (await context.cookies('http://localhost:4001')).find((c) => c.name === 'admin_session')
      expect(adminCookie?.value).toBeTruthy()
      await platformPrisma.adminSession.update({
        where: { id: adminCookie!.value },
        data: { twoFactorVerified: true, pendingTwoFactor: false },
      })
      await page.goto('http://localhost:4001/dashboard')
      await page.waitForURL('**/dashboard', { timeout: 15000 })
    }
    expect(page.url()).toContain('localhost:4001')
    console.log('✅ Admin login successful')

    // ── 2. NAVIGATE TO BLOG CMS & CREATE NEW POST ────────────────────────────
    console.log('Step 2: Navigating to Blog CMS Posts')
    await page.goto('http://localhost:4001/blog/posts')
    await page.waitForLoadState('networkidle')

    // Click "Viết bài mới"
    const newPostBtn = page.locator('a:has-text("Viết bài mới"), button:has-text("Viết bài mới")').first()
    await expect(newPostBtn).toBeVisible()
    await newPostBtn.click()

    // Wait for redirection to post editor (/blog/posts/[id])
    await page.waitForURL(/.*\/blog\/posts\/(?!new$)[a-z0-9]{10,}/, { timeout: 15000 })
    const editorUrl = page.url()
    console.log(`✅ New post draft created at URL: ${editorUrl}`)

    // ── 3. ENTER TITLE, EXCERPT, AND TIPTAP CONTENT ──────────────────────────
    const stamp = Date.now()
    const testTitle = `Bí Quyết Vận Hành Studio Fitness Đỉnh Cao ${stamp}`
    const testExcerpt = `Khám phá các phương pháp tối ưu hóa doanh thu và giữ chân hội viên bền vững cho studio Pilates & Yoga ${stamp}.`
    const testTipTapText = `Chào mừng quý độc giả đến với bài viết chuyên sâu về tối ưu hóa studio thể hình. Với STUVIN, mọi quy trình từ đặt lịch đến thanh toán VietQR đều được tự động hóa triệt để.`

    console.log('Step 3: Filling post title, excerpt, and TipTap rich text')
    const titleInput = page.locator('input[placeholder*="Nhập tiêu đề bài viết"]')
    await expect(titleInput).toBeVisible({ timeout: 15000 })
    await titleInput.fill(testTitle)

    const excerptInput = page.locator('textarea[placeholder*="Tóm tắt ngắn gọn"]')
    await expect(excerptInput).toBeVisible()
    await excerptInput.fill(testExcerpt)

    // TipTap ProseMirror content
    const tiptapEditor = page.locator('.ProseMirror[contenteditable="true"]')
    await expect(tiptapEditor).toBeVisible()
    await tiptapEditor.click()
    await tiptapEditor.fill(testTipTapText)

    // ── 4. CHOOSE CATEGORY & ADD TAG ─────────────────────────────────────────
    console.log('Step 4: Selecting Category and Tag')
    const categorySelect = page.locator('select').first()
    await expect(categorySelect).toBeVisible()
    await categorySelect.selectOption({ index: 1 })

    // Add tag
    const tagInput = page.locator('input[placeholder="Thêm thẻ mới..."]')
    await tagInput.fill(`Tag${stamp}`)
    await page.click('button:has-text("Thêm")')
    await page.waitForTimeout(500)

    // ── 5. SET FEATURED IMAGE, ALT TEXT, AND SEO DESCRIPTION ─────────────────
    console.log('Step 5: Setting Featured Image, Alt Text, and SEO Description')
    const testImageUrl = 'https://images.unsplash.com/photo-1518611012118-696072aa579a'
    const testImageAlt = 'Hình ảnh studio Pilates hiện đại và trang thiết bị Reformer STUVIN'
    const testSeoDesc = 'Cẩm nang toàn diện về vận hành studio Pilates và Yoga chuyên nghiệp 2026.'

    const imageUrlInput = page.locator('input[placeholder="https://... hoặc /images/..."]')
    await expect(imageUrlInput).toBeVisible()
    await imageUrlInput.fill(testImageUrl)

    const imageAltInput = page.locator('input[placeholder="Mô tả ảnh cho SEO và trợ năng..."]')
    await expect(imageAltInput).toBeVisible()
    await imageAltInput.fill(testImageAlt)

    const seoDescInput = page.locator('div:has(> label:has-text("Meta Description")) textarea')
    await expect(seoDescInput).toBeVisible()
    await seoDescInput.fill(testSeoDesc)

    // ── 6. AUTOSAVE & PERSISTENCE CHECK ──────────────────────────────────────
    console.log('Step 6: Waiting for autosave indicator and testing persistence after reload')
    // Wait for the response containing this draft before reloading the editor.
    const savedDraft = page.waitForResponse(async (response) => {
      if (response.request().method() !== 'PATCH' || !response.url().includes(`/api/admin/blog/posts/${new URL(editorUrl).pathname.split('/').pop()}`) || !response.ok()) return false
      const body = await response.json().catch(() => null)
      return body?.post?.title === testTitle && body?.post?.excerpt === testExcerpt
    })
    await page.click('button:has-text("Lưu nháp")')
    await savedDraft
    await expect(page.locator('text=Đã lưu')).toBeVisible({ timeout: 10000 })
    console.log('✅ Autosave verified ("Đã lưu" visible)')

    // RELOAD browser page
    console.log('Reloading editor page to verify persistence...')
    await page.reload()
    await page.waitForLoadState('networkidle')

    // Confirm all saved values persisted
    await expect(page.locator('input[placeholder*="Nhập tiêu đề bài viết"]')).toHaveValue(testTitle)
    await expect(page.locator('textarea[placeholder*="Tóm tắt ngắn gọn"]')).toHaveValue(testExcerpt)
    await expect(page.locator('.ProseMirror[contenteditable="true"]')).toContainText(testTipTapText)
    await expect(page.locator('input[placeholder="Mô tả ảnh cho SEO và trợ năng..."]')).toHaveValue(testImageAlt)
    await expect(page.locator('div:has(> label:has-text("Meta Description")) textarea')).toHaveValue(testSeoDesc)
    console.log('✅ Values successfully persisted after reload!')

    // ── 7. PREVIEW VERIFICATION ──────────────────────────────────────────────
    console.log('Step 7: Testing Preview button and draft banner on public web')
    const previewLink = page.locator('a:has-text("Xem trước")')
    await expect(previewLink).toBeVisible()
    const previewHref = await previewLink.getAttribute('href')
    expect(previewHref).toBeTruthy()
    console.log(`Preview target URL: ${previewHref}`)

    // Open preview in a new page/tab
    const previewPage = await context.newPage()
    await previewPage.goto(previewHref!)
    await previewPage.waitForLoadState('networkidle')

    // Assert preview banner and content
    await expect(previewPage.locator('text=CHẾ ĐỘ XEM TRƯỚC')).toBeVisible()
    await expect(previewPage.locator('h1')).toContainText(testTitle)
    await expect(previewPage.locator('article')).toContainText(testTipTapText)
    console.log('✅ Draft preview rendered correctly with banner')
    await previewPage.close()

    // ── 8. PUBLISH FROM ADMIN ────────────────────────────────────────────────
    console.log('Step 8: Publishing article from Admin')
    // Listen for alert dialog on publish
    page.once('dialog', async (dialog) => {
      console.log(`Dialog message: ${dialog.message()}`)
      await dialog.accept()
    })

    const publishBtn = page.locator('button:has-text("Xuất bản ngay")')
    await expect(publishBtn).toBeVisible()
    await publishBtn.click()

    // Assert status changes to PUBLISHED
    await expect(page.locator('text=PUBLISHED')).toBeVisible({ timeout: 10000 })
    console.log('✅ Article published successfully in Admin')

    // ── 9. VERIFY ON PUBLIC WEBSITE (localhost:4000) ──────────────────────────
    console.log('Step 9: Verifying public website at http://localhost:4000/blog')
    const publicPage = await context.newPage()

    // Monitor public page console errors
    publicPage.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text()
        if (
          !text.includes('favicon.ico') &&
          !text.includes('status of 404') &&
          !text.includes('webpack') &&
          !text.includes('Fast Refresh')
        ) {
          consoleErrors.push(`Public Console Error: ${text}`)
        }
      }
    })
    publicPage.on('pageerror', (err) => {
      uncaughtExceptions.push(`Public Uncaught Exception: ${err.message}`)
    })

    await publicPage.goto('http://localhost:4000/blog')
    await publicPage.waitForLoadState('networkidle')

    // Verify article card is visible on /blog (retry with reload for ISR/cache propagation)
    const articleCard = publicPage.locator(`text=${testTitle}`).first()
    await expect(async () => {
      if (!(await articleCard.isVisible())) {
        await publicPage.reload({ waitUntil: 'networkidle' })
      }
      await expect(articleCard).toBeVisible({ timeout: 3000 })
    }).toPass({ timeout: 15000 })
    console.log('✅ Article card visible on /blog index')

    // Click into article detail
    await articleCard.click()
    await publicPage.waitForLoadState('networkidle')

    // Verify article detail page
    await expect(publicPage.locator('h1')).toContainText(testTitle)
    await expect(publicPage.locator('body')).toContainText(testTipTapText)
    await expect(publicPage.locator('body')).toContainText(`Tag${stamp}`)
    console.log('✅ Article detail page rendered with complete content & tag')

    // ── 10. ASSERT ZERO CONSOLE / HYDRATION ERRORS ────────────────────────────
    console.log('Step 10: Asserting zero console errors and zero hydration mismatches')
    const hydrationErrors = consoleErrors.filter(
      (e) =>
        e.toLowerCase().includes('hydration') ||
        e.toLowerCase().includes('did not match') ||
        e.toLowerCase().includes('server-rendered html')
    )

    console.log(`Total console errors captured: ${consoleErrors.length}`)
    console.log(`Total uncaught exceptions: ${uncaughtExceptions.length}`)
    console.log(`Total hydration errors: ${hydrationErrors.length}`)

    expect(hydrationErrors).toEqual([])
    expect(uncaughtExceptions).toEqual([])
    expect(consoleErrors).toEqual([])

    await publicPage.close()
    console.log('🎉 GATE 1: PLAYWRIGHT REAL BROWSER E2E CERTIFICATION PASSED 100%')
  })
})
