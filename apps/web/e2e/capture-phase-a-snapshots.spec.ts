import { test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

const TARGET_ROUTES = [
  { name: 'dashboard', path: '/dashboard' },
  { name: 'schedule', path: '/schedule' },
  { name: 'customers', path: '/customers' },
  { name: 'pos', path: '/pos' },
  { name: 'inbox', path: '/inbox' },
  { name: 'memberships', path: '/memberships' },
  { name: 'appointments', path: '/appointments' },
  { name: 'settings', path: '/settings' },
  { name: 'marketing_leads', path: '/marketing/leads' },
  { name: 'analytics', path: '/analytics' },
];

const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
];

const THEMES = ['light', 'dark'] as const;

test.describe('P1.2-A: Post-Remediation Visual Snapshots', () => {
  const outputDir = path.join(process.cwd(), 'test-results/phase-a-snapshots');

  test.beforeAll(() => {
    fs.mkdirSync(outputDir, { recursive: true });
  });

  test('capture all post-remediation snapshots across 10 routes, 3 viewports, 2 themes', async ({ page }) => {
    test.setTimeout(180000);

    // Set auth cookie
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

    for (const route of TARGET_ROUTES) {
      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });

        for (const theme of THEMES) {
          const url = `http://studio1.localhost:4000${route.path}`;
          try {
            await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
            await page.evaluate((t) => {
              document.documentElement.classList.remove('light', 'dark');
              document.documentElement.classList.add(t);
              localStorage.setItem('stuvin_theme', t);
            }, theme);

            await page.waitForTimeout(400);

            const filename = `${route.name}_${vp.name}_${theme}.png`;
            const filePath = path.join(outputDir, filename);
            await page.screenshot({ path: filePath, fullPage: false });
            console.log(`✓ Captured Phase A snapshot: ${filename}`);
          } catch (err: any) {
            console.error(`Failed to capture ${route.name} (${vp.name}, ${theme}): ${err.message}`);
          }
        }
      }
    }
  });
});
