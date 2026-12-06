import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const BASE_URL = 'http://studio1.localhost:4000';
const SESSION_COOKIE = {
  name: 'better-auth.session_token',
  value: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
  domain: 'studio1.localhost',
  path: '/',
  httpOnly: true,
  sameSite: 'Lax' as const,
};

const CORE_ROUTES = [
  '/dashboard',
  '/schedule',
  '/pos',
  '/customers',
  '/memberships',
  '/teachers',
  '/settings',
  '/inbox',
];

test.describe('P1.1 Theme & Token Audit', () => {
  test('Audit Light & Dark mode contrast, background, and inline styles', async ({ browser }) => {
    test.setTimeout(120000);
    const context = await browser.newContext({ locale: 'vi-VN' });
    await context.addCookies([SESSION_COOKIE]);
    const page = await context.newPage();

    const themeAuditResults: any[] = [];

    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });

      for (const routePath of CORE_ROUTES) {
        try {
          await page.goto(`${BASE_URL}${routePath}`, { waitUntil: 'domcontentloaded', timeout: 6000 });
          await page.waitForTimeout(200);

          const styles = await page.evaluate((currentTheme) => {
            const body = document.body;
            const bodyBg = window.getComputedStyle(body).backgroundColor;
            const bodyColor = window.getComputedStyle(body).color;
            const h1El = document.querySelector('h1');
            const h1Color = h1El ? window.getComputedStyle(h1El).color : 'none';
            const sidebar = document.querySelector('aside');
            const sidebarBg = sidebar ? window.getComputedStyle(sidebar).backgroundColor : 'none';
            const cards = Array.from(document.querySelectorAll('div[style*="background"]')).length;
            const hardcodedInlineColors = Array.from(document.querySelectorAll('*'))
              .filter((el: any) => {
                const s = el.getAttribute('style') || '';
                return s.includes('#') || s.includes('rgb(') || s.includes('rgba(');
              }).length;

            return {
              currentTheme,
              bodyBg,
              bodyColor,
              h1Color,
              sidebarBg,
              cards,
              hardcodedInlineColors,
            };
          }, theme);

          themeAuditResults.push({
            route: routePath,
            theme,
            ...styles,
          });
        } catch {
          // Ignored for unreachable themes
        }
      }
    }

    fs.mkdirSync('../../scratch', { recursive: true });
    fs.writeFileSync('../../scratch/audit_theme_results.json', JSON.stringify(themeAuditResults, null, 2));
    console.log(`Theme audit saved: ${themeAuditResults.length} inspections`);
    expect(themeAuditResults.length).toBe(16);
  });
});
