import { test, expect } from '@playwright/test'

test.describe('Login Page — Multilingual & Unified Identity Parity', () => {
  test('renders unified login with VI default, switches to EN, and tests forgot password modal', async ({ page, context }) => {
    // 1. Set Vietnamese locale cookie explicitly to verify VI default render
    await context.addCookies([
      {
        name: 'stuvin_locale',
        value: 'vi',
        url: 'http://localhost:4000',
      },
    ])
    await page.goto('/login')
    await page.waitForLoadState('networkidle')

    // 2. Verify Vietnamese default texts
    await expect(page.locator('text=STUVIN')).toBeVisible()
    await expect(page.locator('text=Học viên & Đội ngũ Studio')).toBeVisible()
    await expect(page.locator('text=Cổng đăng nhập thống nhất cho Học viên & Studio')).toBeVisible()
    await expect(page.locator('text=Quên mật khẩu?')).toBeVisible()
    await expect(page.locator('button[type="submit"]:has-text("Đăng nhập")')).toBeVisible()
    await expect(page.locator('text=Chưa có tài khoản?')).toBeVisible()

    // 3. Click language switcher to change to EN
    const langBtn = page.locator('button:has-text("VI")')
    await expect(langBtn).toBeVisible()
    await langBtn.click()

    // Wait for reload in English
    await page.waitForTimeout(1000)
    await page.waitForLoadState('networkidle')

    // 4. Verify English texts
    await expect(page.locator('text=Customers & Studio Teams')).toBeVisible()
    await expect(page.locator('text=Unified portal for Customers & Studios')).toBeVisible()
    await expect(page.locator('text=Forgot your password?')).toBeVisible()
    await expect(page.locator('button[type="submit"]:has-text("Sign In")')).toBeVisible()
    await expect(page.locator('text=Don\'t have an account?')).toBeVisible()

    // 5. Test opening Forgot Password modal
    await page.click('button:has-text("Forgot your password?")')
    await expect(page.locator('text=Forgot password?')).toBeVisible()
    await expect(page.locator('text=Enter your registered email address')).toBeVisible()

    // Capture modal screenshot for validation artifact
    await page.screenshot({
      path: 'test-results/forgot_password_modal.png',
    })

    // Fill email and submit
    await page.fill('#forgot-modal-email', 'customer@stuvin.com')
    await page.click('button[type="submit"]:has-text("Send reset link")')

    // Verify success in modal
    await expect(page.locator('text=Instructions Sent')).toBeVisible({ timeout: 10000 })
  })
})
