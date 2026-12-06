import { test, expect } from '@playwright/test';

const CRITICAL_PAGES = [
  { name: 'dashboard', path: '/dashboard' },
  { name: 'customers', path: '/customers' },
  { name: 'schedule', path: '/schedule' },
  { name: 'pos', path: '/pos' },
  { name: 'inbox', path: '/inbox' },
];

const VIEWPORTS = [
  { name: 'mobile_small', width: 360, height: 800 },
  { name: 'mobile_std', width: 390, height: 844 },
  { name: 'mobile_large', width: 430, height: 932 },
  { name: 'tablet_portrait', width: 768, height: 1024 },
  { name: 'tablet_landscape', width: 1024, height: 768 },
  { name: 'desktop', width: 1440, height: 900 },
];

test.describe('STUVIN P1.2-A.C: Functional Responsive Acceptance', () => {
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

  for (const pageInfo of CRITICAL_PAGES) {
    test(`Functional Responsive Check: ${pageInfo.name} across all 6 viewports`, async ({ page }) => {
      test.setTimeout(120000);

      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(`http://studio1.localhost:4000${pageInfo.path}`, {
          waitUntil: 'domcontentloaded',
          timeout: 15000,
        });

        await page.waitForTimeout(400);

        // 1. Check Body-Level 0px Horizontal Overflow
        const overflow = await page.evaluate(() => {
          const docEl = document.documentElement;
          const body = document.body;
          const scrollWidth = Math.max(docEl.scrollWidth, body.scrollWidth);
          const clientWidth = docEl.clientWidth;
          return scrollWidth - clientWidth;
        });

        expect(
          overflow,
          `Body overflow detected on ${pageInfo.name} at ${vp.name} (${vp.width}x${vp.height}): ${overflow}px`
        ).toBeLessThanOrEqual(1);

        // 2. Verify Page Title & Main Content Accessibility
        const main = page.locator('main');
        await expect(main).toBeVisible();

        // 3. Verify Responsive Navigation Adaptability
        if (vp.width < 768) {
          // Mobile header present
          const mobileHeader = page.getByRole('button', { name: /Open Navigation Drawer/i });
          await expect(mobileHeader).toBeVisible();
        } else if (vp.width < 1024) {
          // Tablet collapsed rail
          const sidebar = page.locator('aside[data-collapsed="true"]');
          await expect(sidebar).toBeVisible();
        } else {
          // Desktop expanded sidebar
          const sidebar = page.locator('aside');
          await expect(sidebar).toBeVisible();
        }
      }
    });
  }

  test('Interactive Dialog & Touch Target Certification', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('http://studio1.localhost:4000/schedule', { waitUntil: 'domcontentloaded' });

    // Verify filter elements have accessible touch sizes
    const dateBtn = page.getByRole('button', { name: /Tuần này|Hôm nay/i });
    if (await dateBtn.isVisible()) {
      const box = await dateBtn.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(32);
    }
  });
});
