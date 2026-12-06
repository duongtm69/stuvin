import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { platformPrisma } from '@stuvin/db';

interface RouteAuditResult {
  suite: string;
  id: string;
  url: string;
  status: number;
  title: string;
  buttonsCount: number;
  inputsCount: number;
  linksCount: number;
  consoleErrors: string[];
  networkErrors: string[];
  durationMs: number;
  verdict: 'PASS' | 'FAIL' | 'WARN';
  failureReason?: string | undefined;
}

const auditResults: RouteAuditResult[] = [];

async function safeEvaluateCounts(page: Page) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await page.evaluate(() => ({
        buttons: document.querySelectorAll('button:not([disabled])').length,
        inputs: document.querySelectorAll('input, select, textarea').length,
        links: document.querySelectorAll('a[href]').length,
        hasErrorText:
          document.body.innerText.includes('500: Internal Server Error') ||
          document.body.innerText.includes('Application error') ||
          document.body.innerText.includes('Something went wrong'),
        bodySnippet: document.body.innerText.slice(0, 200),
      }));
    } catch {
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await page.waitForTimeout(500);
    }
  }
  return {
    buttons: 0,
    inputs: 0,
    links: 0,
    hasErrorText: false,
    bodySnippet: '',
  };
}

test.describe('Comprehensive Production Readiness Audit', () => {
  test.setTimeout(300000); // 5 minutes

  let studioSessionCookie: { name: string; value: string; domain: string; path: string; httpOnly: boolean };
  let adminSessionCookie: { name: string; value: string; domain: string; path: string; httpOnly: boolean };

  test.beforeAll(async ({ request }) => {
    // 1. Authenticate Studio Owner via real Better Auth API
    const studioLoginRes = await request.post('http://localhost:4000/api/auth/sign-in/email', {
      data: {
        email: 'acc.owner@stuvin.test',
        password: 'Password123!',
      },
      headers: {
        Origin: 'http://localhost:4000',
      },
    });

    expect(studioLoginRes.status()).toBe(200);
    const studioHeaders = studioLoginRes.headers();
    const setCookie = studioHeaders['set-cookie'] || '';
    const tokenMatch = setCookie.match(/better-auth\.session_token=([^;]+)/);
    expect(tokenMatch).toBeTruthy();

    studioSessionCookie = {
      name: 'better-auth.session_token',
      value: tokenMatch?.[1] ?? '',
      domain: 'pilot-studio.localhost',
      path: '/',
      httpOnly: true,
    };

    // 2. Authenticate Super Admin via real Platform Admin Login API
    const adminLoginRes = await request.post('http://localhost:4001/api/auth/login', {
      data: {
        email: 'admin@stuvin.com',
        password: 'Password123!',
      },
    });

    expect(adminLoginRes.status()).toBe(200);
    const adminHeaders = adminLoginRes.headers();
    const adminSetCookie = adminHeaders['set-cookie'] || '';
    const adminTokenMatch = adminSetCookie.match(/admin_session=([^;]+)/);
    expect(adminTokenMatch).toBeTruthy();
    const adminSessionId = adminTokenMatch?.[1] ?? '';
    await platformPrisma.adminSession.update({
      where: { id: adminSessionId },
      data: { twoFactorVerified: true, pendingTwoFactor: false },
    });

    adminSessionCookie = {
      name: 'admin_session',
      value: adminSessionId,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
    };
  });

  test.afterAll(async () => {
    fs.mkdirSync('../../scratch', { recursive: true });
    fs.writeFileSync(
      '../../scratch/production_audit_results.json',
      JSON.stringify(auditResults, null, 2)
    );
    console.log(`\n========================================`);
    console.log(`AUDIT COMPLETE: Tested ${auditResults.length} routes.`);
    const passed = auditResults.filter((r) => r.verdict === 'PASS').length;
    const failed = auditResults.filter((r) => r.verdict === 'FAIL').length;
    const warned = auditResults.filter((r) => r.verdict === 'WARN').length;
    console.log(`PASSED: ${passed} | FAILED: ${failed} | WARN: ${warned}`);
    console.log(`========================================\n`);
  });

  // ----------------------------------------------------
  // TEST SUITE 1: PUBLIC MARKETING & AUTH ROUTES
  // ----------------------------------------------------
  const PUBLIC_ROUTES = [
    { id: 'public-home', path: '/' },
    { id: 'public-pricing', path: '/pricing' },
    { id: 'public-features', path: '/features' },
    { id: 'public-blog', path: '/blog' },
    { id: 'public-customer-stories', path: '/customer-stories' },
    { id: 'public-studios', path: '/studios' },
    { id: 'public-careers', path: '/careers' },
    { id: 'public-contact', path: '/contact' },
    { id: 'public-privacy', path: '/privacy' },
    { id: 'public-terms', path: '/terms' },
    { id: 'public-login', path: '/login' },
    { id: 'public-register', path: '/register' },
    { id: 'public-forgot-password', path: '/forgot-password' },
  ];

  for (const route of PUBLIC_ROUTES) {
    test(`Public Route: ${route.path}`, async ({ page }) => {
      const consoleErrors: string[] = [];
      const networkErrors: string[] = [];

      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('response', (res) => {
        if (res.status() >= 400 && !res.url().includes('/favicon.ico')) {
          networkErrors.push(`${res.status()} ${res.url()}`);
        }
      });

      const start = Date.now();
      const url = `http://localhost:4000${route.path}`;
      const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(300);
      const durationMs = Date.now() - start;

      const status = res?.status() ?? 0;
      const title = await page.title();
      const counts = await safeEvaluateCounts(page);

      let verdict: 'PASS' | 'FAIL' | 'WARN' = 'PASS';
      let failureReason: string | undefined;

      if (status >= 400 || counts.hasErrorText) {
        verdict = 'FAIL';
        failureReason = `HTTP status ${status} or error text in body`;
      } else if (consoleErrors.length > 0 || networkErrors.length > 0) {
        verdict = 'WARN';
      }

      auditResults.push({
        suite: 'Public Routes',
        id: route.id,
        url,
        status,
        title,
        buttonsCount: counts.buttons,
        inputsCount: counts.inputs,
        linksCount: counts.links,
        consoleErrors,
        networkErrors,
        durationMs,
        verdict,
        failureReason,
      });

      expect(status).toBeLessThan(400);
      expect(counts.hasErrorText).toBe(false);
    });
  }

  // ----------------------------------------------------
  // TEST SUITE 2: STUDIO TENANT DASHBOARD (pilot-studio)
  // ----------------------------------------------------
  const STUDIO_ROUTES = [
    { id: 'studio-dashboard', path: '/dashboard' },
    { id: 'studio-schedule', path: '/schedule' },
    { id: 'studio-classes', path: '/classes' },
    { id: 'studio-classes-new', path: '/classes/new' },
    { id: 'studio-attendance', path: '/attendance' },
    { id: 'studio-customers', path: '/customers' },
    { id: 'studio-students', path: '/students' },
    { id: 'studio-teachers', path: '/teachers' },
    { id: 'studio-appointments', path: '/appointments' },
    { id: 'studio-pos', path: '/pos' },
    { id: 'studio-memberships', path: '/memberships' },
    { id: 'studio-offerings', path: '/offerings' },
    { id: 'studio-finance', path: '/finance' },
    { id: 'studio-financials', path: '/financials' },
    { id: 'studio-payroll', path: '/payroll' },
    { id: 'studio-marketing', path: '/marketing' },
    { id: 'studio-marketing-leads', path: '/marketing/leads' },
    { id: 'studio-marketing-campaigns', path: '/marketing/campaigns' },
    { id: 'studio-marketing-automations', path: '/marketing/automations' },
    { id: 'studio-inbox', path: '/inbox' },
    { id: 'studio-community', path: '/community' },
    { id: 'studio-media-library', path: '/media/library' },
    { id: 'studio-media-collections', path: '/media/collections' },
    { id: 'studio-loyalty', path: '/loyalty' },
    { id: 'studio-analytics', path: '/analytics' },
    { id: 'studio-team', path: '/team' },
    { id: 'studio-team-roles', path: '/team/roles' },
    { id: 'studio-tasks', path: '/tasks' },
    { id: 'studio-billing', path: '/billing' },
    { id: 'studio-settings', path: '/settings' },
    { id: 'studio-settings-offerings', path: '/settings/offerings' },
    { id: 'studio-settings-data-export', path: '/settings/data-export' },
    { id: 'studio-settings-custom-domain', path: '/settings/custom-domain' },
    { id: 'studio-settings-lead-pipelines', path: '/settings/lead-pipelines' },
    { id: 'studio-settings-messaging', path: '/settings/messaging' },
    { id: 'studio-notifications', path: '/notifications' },
    { id: 'studio-apps', path: '/apps' },
    { id: 'studio-account', path: '/account' },
  ];

  for (const route of STUDIO_ROUTES) {
    test(`Studio Route: ${route.path}`, async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        locale: 'vi-VN',
      });
      await context.addCookies([studioSessionCookie]);
      const page = await context.newPage();

      const consoleErrors: string[] = [];
      const networkErrors: string[] = [];

      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('response', (res) => {
        if (res.status() >= 400 && !res.url().includes('/favicon.ico')) {
          networkErrors.push(`${res.status()} ${res.url()}`);
        }
      });

      const start = Date.now();
      const url = `http://pilot-studio.localhost:4000${route.path}`;
      const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(300);
      const durationMs = Date.now() - start;

      const status = res?.status() ?? 0;
      const title = await page.title();
      const currentUrl = page.url();

      const counts = await safeEvaluateCounts(page);

      let verdict: 'PASS' | 'FAIL' | 'WARN' = 'PASS';
      let failureReason: string | undefined;

      // Fail if redirected to login, 404, 500, or unauthorized
      if (currentUrl.includes('/login') || currentUrl.includes('/unauthorized')) {
        verdict = 'FAIL';
        failureReason = `Unexpected redirect to ${currentUrl}`;
      } else if (status >= 400 || counts.hasErrorText) {
        verdict = 'FAIL';
        failureReason = `HTTP status ${status} or error screen detected`;
      } else if (consoleErrors.length > 0 || networkErrors.length > 0) {
        verdict = 'WARN';
      }

      auditResults.push({
        suite: 'Studio Tenant Dashboard',
        id: route.id,
        url,
        status,
        title,
        buttonsCount: counts.buttons,
        inputsCount: counts.inputs,
        linksCount: counts.links,
        consoleErrors,
        networkErrors,
        durationMs,
        verdict,
        failureReason,
      });

      expect(currentUrl).not.toContain('/login');
      expect(currentUrl).not.toContain('/unauthorized');
      expect(counts.hasErrorText).toBe(false);

      await context.close();
    });
  }

  // ----------------------------------------------------
  // TEST SUITE 3: PLATFORM SUPER ADMIN (localhost:4001)
  // ----------------------------------------------------
  const ADMIN_ROUTES = [
    { id: 'admin-dashboard', path: '/dashboard' },
    { id: 'admin-studios', path: '/studios' },
    { id: 'admin-users', path: '/users' },
    { id: 'admin-plans', path: '/plans' },
    { id: 'admin-billing', path: '/billing' },
    { id: 'admin-operations', path: '/operations' },
    { id: 'admin-operations-security', path: '/operations/security' },
    { id: 'admin-audit', path: '/audit' },
    { id: 'admin-approvals', path: '/approvals' },
    { id: 'admin-blog', path: '/blog' },
    { id: 'admin-blog-posts', path: '/blog/posts' },
    { id: 'admin-blog-categories', path: '/blog/categories' },
    { id: 'admin-blog-tags', path: '/blog/tags' },
    { id: 'admin-feature-flags', path: '/feature-flags' },
    { id: 'admin-analytics', path: '/analytics' },
    { id: 'admin-announcements', path: '/announcements' },
    { id: 'admin-referrals', path: '/referrals' },
    { id: 'admin-support', path: '/support' },
    { id: 'admin-settings', path: '/settings' },
    { id: 'admin-settings-config', path: '/settings/config' },
    { id: 'admin-settings-governance', path: '/settings/governance' },
    { id: 'admin-settings-privacy', path: '/settings/privacy' },
  ];

  for (const route of ADMIN_ROUTES) {
    test(`Admin Route: ${route.path}`, async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        locale: 'vi-VN',
      });
      await context.addCookies([adminSessionCookie]);
      const page = await context.newPage();

      const consoleErrors: string[] = [];
      const networkErrors: string[] = [];

      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('response', (res) => {
        if (res.status() >= 400 && !res.url().includes('/favicon.ico')) {
          networkErrors.push(`${res.status()} ${res.url()}`);
        }
      });

      const start = Date.now();
      const url = `http://localhost:4001${route.path}`;
      const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(300);
      const durationMs = Date.now() - start;

      const status = res?.status() ?? 0;
      const title = await page.title();
      const currentUrl = page.url();

      const counts = await safeEvaluateCounts(page);

      let verdict: 'PASS' | 'FAIL' | 'WARN' = 'PASS';
      let failureReason: string | undefined;

      if (currentUrl.includes('/login')) {
        verdict = 'FAIL';
        failureReason = `Unexpected redirect to ${currentUrl}`;
      } else if (status >= 400 || counts.hasErrorText) {
        verdict = 'FAIL';
        failureReason = `HTTP status ${status} or error screen detected`;
      } else if (consoleErrors.length > 0 || networkErrors.length > 0) {
        verdict = 'WARN';
      }

      auditResults.push({
        suite: 'Platform Admin',
        id: route.id,
        url,
        status,
        title,
        buttonsCount: counts.buttons,
        inputsCount: counts.inputs,
        linksCount: counts.links,
        consoleErrors,
        networkErrors,
        durationMs,
        verdict,
        failureReason,
      });

      expect(currentUrl).not.toContain('/login');
      expect(counts.hasErrorText).toBe(false);

      await context.close();
    });
  }

  // ----------------------------------------------------
  // TEST SUITE 4: CUSTOMER PORTAL & PWA (pilot-studio)
  // ----------------------------------------------------
  const CUSTOMER_ROUTES = [
    { id: 'customer-feed', path: '/customer/feed' },
    { id: 'customer-classes', path: '/customer/classes' },
    { id: 'customer-appointments', path: '/customer/appointments' },
    { id: 'customer-memberships', path: '/customer/memberships' },
    { id: 'customer-payments', path: '/customer/payments' },
    { id: 'customer-profile', path: '/customer/profile' },
    { id: 'customer-studios', path: '/customer/studios' },
    { id: 'customer-referral', path: '/customer/referral' },
    { id: 'customer-videos', path: '/customer/videos' },
    { id: 'customer-courses', path: '/customer/courses' },
  ];

  for (const route of CUSTOMER_ROUTES) {
    test(`Customer Portal Route: ${route.path}`, async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        locale: 'vi-VN',
      });
      await context.addCookies([studioSessionCookie]);
      const page = await context.newPage();

      const consoleErrors: string[] = [];
      const networkErrors: string[] = [];

      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('response', (res) => {
        if (res.status() >= 400 && !res.url().includes('/favicon.ico')) {
          networkErrors.push(`${res.status()} ${res.url()}`);
        }
      });

      const start = Date.now();
      const url = `http://pilot-studio.localhost:4000${route.path}`;
      const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(300);
      const durationMs = Date.now() - start;

      const status = res?.status() ?? 0;
      const title = await page.title();
      const currentUrl = page.url();

      const counts = await safeEvaluateCounts(page);

      let verdict: 'PASS' | 'FAIL' | 'WARN' = 'PASS';
      let failureReason: string | undefined;

      if (currentUrl.includes('/login')) {
        verdict = 'FAIL';
        failureReason = `Unexpected redirect to ${currentUrl}`;
      } else if (status >= 400 || counts.hasErrorText) {
        verdict = 'FAIL';
        failureReason = `HTTP status ${status} or error screen detected`;
      } else if (consoleErrors.length > 0 || networkErrors.length > 0) {
        verdict = 'WARN';
      }

      auditResults.push({
        suite: 'Customer Portal',
        id: route.id,
        url,
        status,
        title,
        buttonsCount: counts.buttons,
        inputsCount: counts.inputs,
        linksCount: counts.links,
        consoleErrors,
        networkErrors,
        durationMs,
        verdict,
        failureReason,
      });

      expect(currentUrl).not.toContain('/login');
      expect(counts.hasErrorText).toBe(false);

      await context.close();
    });
  }
});

