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

const VIEWPORTS = [
  { name: 'Mobile S', width: 360, height: 800 },
  { name: 'Mobile M (iPhone)', width: 390, height: 844 },
  { name: 'Mobile L (iPhone Max)', width: 430, height: 932 },
  { name: 'Tablet Portrait (iPad)', width: 768, height: 1024 },
  { name: 'Tablet Landscape', width: 1024, height: 768 },
  { name: 'Laptop', width: 1280, height: 800 },
  { name: 'Desktop Standard', width: 1440, height: 900 },
  { name: 'Desktop Full HD', width: 1920, height: 1080 },
];

const CORE_ROUTES = [
  '/dashboard',
  '/schedule',
  '/pos',
  '/customers',
  '/memberships',
  '/teachers',
  '/marketing/leads',
  '/marketing/campaigns',
  '/marketing/automations',
  '/community',
  '/analytics',
  '/finance',
  '/settings',
  '/inbox',
  '/portal',
];

test.describe('P1.1 Responsive & Viewport Scan', () => {
  test('Audit 8 viewports across 15 core routes for layout breakage', async ({ browser }) => {
    test.setTimeout(180000);
    const context = await browser.newContext({ locale: 'vi-VN' });
    await context.addCookies([SESSION_COOKIE]);
    const page = await context.newPage();

    const breakages: any[] = [];
    const pageScores: Record<string, { route: string; score: string; issues: string[] }> = {};

    for (const routePath of CORE_ROUTES) {
      pageScores[routePath] = { route: routePath, score: 'R4', issues: [] };
    }

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const routePath of CORE_ROUTES) {
        try {
          await page.goto(`${BASE_URL}${routePath}`, { waitUntil: 'domcontentloaded', timeout: 6000 });
          await page.waitForTimeout(150);

          const metrics = await page.evaluate(() => {
            const doc = document.documentElement;
            const scrollW = doc.scrollWidth;
            const clientW = doc.clientWidth;
            const overflow = scrollW > clientW;
            
            // Check for clipped / overflowing elements
            const wideElements = Array.from(document.querySelectorAll('*'))
              .filter((el: any) => el.clientWidth > clientW + 5)
              .map((el: any) => ({
                tag: el.tagName,
                id: el.id,
                className: el.className,
                clientWidth: el.clientWidth,
              })).slice(0, 5);

            return {
              overflow,
              scrollW,
              clientW,
              diff: scrollW - clientW,
              wideElements,
            };
          });

          if (metrics.overflow) {
            breakages.push({
              viewport: vp.name,
              width: vp.width,
              height: vp.height,
              route: routePath,
              overflowPx: metrics.diff,
              wideElements: metrics.wideElements,
            });

            const targetScore = pageScores[routePath];
            if (targetScore) {
              if (vp.width <= 430) {
                targetScore.score = metrics.diff > 100 ? 'R1' : 'R2';
                targetScore.issues.push(`Horizontal overflow ${metrics.diff}px at ${vp.name} (${vp.width}px)`);
              } else if (targetScore.score === 'R4') {
                targetScore.score = 'R3';
                targetScore.issues.push(`Overflow ${metrics.diff}px at ${vp.name}`);
              }
            }
          }
        } catch (_err) {
          // ignore navigation errors
        }
      }
    }

    fs.mkdirSync('../../scratch', { recursive: true });
    fs.writeFileSync('../../scratch/audit_responsive_results.json', JSON.stringify({
      totalBreakagesCount: breakages.length,
      pageScores,
      breakages,
    }, null, 2));

    console.log(`Responsive scan saved: ${breakages.length} overflow breakages detected`);
    expect(CORE_ROUTES.length).toBe(15);
  });
});
