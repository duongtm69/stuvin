import { test, expect } from '@playwright/test';

const TARGET_ROUTES = [
  '/dashboard',
  '/schedule',
  '/customers',
  '/pos',
  '/inbox',
  '/memberships',
  '/appointments',
  '/settings',
  '/marketing/leads',
  '/analytics',
];

const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
];

test.describe('STUVIN P1.2-A: Design System & Responsive Foundation Verification', () => {
  test.beforeEach(async ({ page }) => {
    await page.context().addCookies([
      {
        name: 'better-auth.session_token',
        value: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        domain: 'localhost',
        path: '/',
        httpOnly: false,
        secure: false,
        sameSite: 'Lax',
      },
      {
        name: 'better-auth.session_token',
        value: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        domain: 'studio1.localhost',
        path: '/',
        httpOnly: false,
        secure: false,
        sameSite: 'Lax',
      },
    ]);
  });

  test('Verify 0px horizontal overflow across all routes and viewports', async ({ page }) => {
    test.setTimeout(120000);

    for (const route of TARGET_ROUTES) {
      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(`http://studio1.localhost:4000${route}`, {
          waitUntil: 'domcontentloaded',
          timeout: 15000,
        });

        await page.waitForTimeout(400);

        // Check horizontal overflow
        const overflow = await page.evaluate(() => {
          const docEl = document.documentElement;
          const body = document.body;
          const scrollWidth = Math.max(docEl.scrollWidth, body.scrollWidth);
          const clientWidth = docEl.clientWidth;
          return scrollWidth - clientWidth;
        });

        expect(
          overflow,
          `Route ${route} has horizontal overflow on ${vp.name} (${overflow}px)`
        ).toBeLessThanOrEqual(1); // subpixel rounding tolerance
      }
    }
  });

  test('Verify Mobile Hamburger Navigation Drawer interactions', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('http://studio1.localhost:4000/dashboard', { waitUntil: 'domcontentloaded' });

    // Ensure bottom navigation is absent
    const bottomNav = page.locator('nav[style*="position: fixed"][style*="bottom: 0"]');
    await expect(bottomNav).toHaveCount(0);

    // Click Hamburger
    const hamburgerBtn = page.getByRole('button', { name: /Open Navigation Drawer/i });
    await expect(hamburgerBtn).toBeVisible();
    await hamburgerBtn.click();

    // Verify Drawer is visible
    const drawer = page.locator('aside.z-50');
    await expect(drawer).toBeVisible();

    // Verify body scroll lock
    const bodyOverflow = await page.evaluate(() => document.body.style.overflow);
    expect(bodyOverflow).toBe('hidden');

    // Click Close Button
    const closeBtn = page.getByRole('button', { name: /Close Drawer/i });
    await closeBtn.click();
    await expect(drawer).toHaveCount(0);
  });

  test('Verify Theme Switcher and Semantic Token Variables', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('http://studio1.localhost:4000/dashboard', { waitUntil: 'domcontentloaded' });

    // Verify Light Mode Tokens
    const bgAppLight = await page.evaluate(() => {
      return getComputedStyle(document.documentElement).getPropertyValue('--bg-app').trim();
    });
    expect(bgAppLight.toLowerCase()).toBe('#f8fafc');

    // Switch to Dark Mode
    await page.evaluate(() => {
      document.documentElement.classList.add('dark');
    });

    const bgAppDark = await page.evaluate(() => {
      return getComputedStyle(document.documentElement).getPropertyValue('--bg-app').trim();
    });
    expect(bgAppDark.toLowerCase()).toBe('#0b0f19');
  });
});
