import { test, expect } from '@playwright/test';
import { platformPrisma } from '@stuvin/db';

test.describe('End-to-End Business Logic & Security Boundary Verification', () => {
  let studioSessionToken: string;
  let studioSessionCookie: { name: string; value: string; domain: string; path: string; httpOnly: boolean };
  let adminSessionCookie: { name: string; value: string; domain: string; path: string; httpOnly: boolean };

  test.beforeAll(async ({ request }) => {
    // 1. Studio Owner login
    const loginRes = await request.post('http://localhost:4000/api/auth/sign-in/email', {
      data: {
        email: 'acc.owner@stuvin.test',
        password: 'Password123!',
      },
      headers: { Origin: 'http://localhost:4000' },
    });
    expect(loginRes.status()).toBe(200);
    const headers = loginRes.headers();
    const tokenMatch = (headers['set-cookie'] || '').match(/better-auth\.session_token=([^;]+)/);
    expect(tokenMatch).toBeTruthy();
    studioSessionToken = tokenMatch?.[1] ?? '';
    studioSessionCookie = {
      name: 'better-auth.session_token',
      value: studioSessionToken,
      domain: 'pilot-studio.localhost',
      path: '/',
      httpOnly: true,
    };

    // 2. Admin login
    const adminRes = await request.post('http://localhost:4001/api/auth/login', {
      data: {
        email: 'admin@stuvin.com',
        password: 'Password123!',
      },
    });
    expect(adminRes.status()).toBe(200);
    const adminHeaders = adminRes.headers();
    const adminMatch = (adminHeaders['set-cookie'] || '').match(/admin_session=([^;]+)/);
    expect(adminMatch).toBeTruthy();
    const adminSessionId = adminMatch?.[1] ?? '';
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

  // ------------------------------------------------------------------
  // 1. SECURITY & PERMISSION BOUNDARIES
  // ------------------------------------------------------------------
  test('Security: Unauthenticated request to /api/customers is rejected (401)', async ({ request }) => {
    const res = await request.get('http://pilot-studio.localhost:4000/api/customers');
    expect(res.status()).toBe(401);
  });

  test('Security: Unauthenticated browser navigation to /dashboard redirects to /login', async ({ page }) => {
    await page.goto('http://pilot-studio.localhost:4000/dashboard');
    expect(page.url()).toContain('/login');
  });

  test('Security: Unauthenticated browser navigation to Admin /dashboard redirects to /login', async ({ page }) => {
    await page.goto('http://localhost:4001/dashboard');
    expect(page.url()).toContain('/login');
  });

  test('Security: Invalid password rejected by Better Auth', async ({ request }) => {
    const res = await request.post('http://localhost:4000/api/auth/sign-in/email', {
      data: {
        email: 'acc.owner@stuvin.test',
        password: 'WrongPassword999!',
      },
      headers: { Origin: 'http://localhost:4000' },
    });
    expect(res.status()).toBeGreaterThanOrEqual(400);
  });

  test('Security: Cross-Tenant Isolation redirects unauthorized user to /unauthorized', async ({ browser }) => {
    // User acc.owner@stuvin.test is member of pilot-studio, NOT saigon-yoga
    const context = await browser.newContext();
    await context.addCookies([
      {
        name: 'better-auth.session_token',
        value: studioSessionToken,
        domain: 'saigon-yoga.localhost',
        path: '/',
        httpOnly: true,
      },
    ]);
    const page = await context.newPage();
    await page.goto('http://saigon-yoga.localhost:4000/dashboard');
    expect(page.url()).toContain('/unauthorized');
    await context.close();
  });

  test('Security: Injected x-org-id header is stripped by middleware', async ({ request }) => {
    // Attempting to query pilot-studio with a forged header pointing to another org
    const res = await request.get('http://pilot-studio.localhost:4000/api/customers', {
      headers: {
        cookie: `better-auth.session_token=${studioSessionToken}`,
        'x-org-id': 'org_malicious_injected_id',
      },
    });
    // Must succeed within pilot-studio context, ignoring forged header
    expect(res.status()).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data.items || data.data || data)).toBe(true);
  });

  // ------------------------------------------------------------------
  // 2. END-TO-END BUSINESS MUTATION (UI -> API -> DB -> UI)
  // ------------------------------------------------------------------
  test('Mutation: Create Customer via API -> Verify DB -> Verify in UI List -> Rollback', async ({ request, browser }) => {
    const testTimestamp = Date.now();
    const testName = `QA Audit Student ${testTimestamp}`;
    const testEmail = `qa_audit_${testTimestamp}@stuvin.test`;
    const testPhone = '0988001122';

    let createdId: string | undefined;

    try {
      // 1. API Mutation (UI/Client -> API)
      const createRes = await request.post('http://pilot-studio.localhost:4000/api/customers', {
        headers: {
          cookie: `better-auth.session_token=${studioSessionToken}`,
        },
        data: {
          fullName: testName,
          email: testEmail,
          phone: testPhone,
          gender: 'OTHER',
        },
      });

      expect(createRes.status()).toBe(201);
      const createdData = await createRes.json();
      expect(createdData.id).toBeTruthy();
      expect(createdData.fullName).toBe(testName);
      expect(createdData.organizationId).toBe('org_pilot_studio');
      createdId = createdData.id;

      // 2. Database Verification (API -> DB)
      const dbRecord = await platformPrisma.customerProfile.findUnique({
        where: { id: createdId! },
      });
      expect(dbRecord).not.toBeNull();
      expect(dbRecord?.fullName).toBe(testName);
      expect(dbRecord?.email).toBe(testEmail);
      expect(dbRecord?.organizationId).toBe('org_pilot_studio');

      // 3. UI Verification (DB -> Response -> UI)
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await context.addCookies([studioSessionCookie]);
      const page = await context.newPage();

      await page.goto('http://pilot-studio.localhost:4000/customers', { waitUntil: 'domcontentloaded' });
      
      // Wait for table data to finish loading and assert newly created customer is in the DOM
      await expect(page.locator('body')).toContainText(testName, { timeout: 15000 });

      await context.close();
    } finally {
      // 4. Clean Rollback (Leave no test pollution in DB)
      if (createdId) {
        await platformPrisma.customerProfile.delete({
          where: { id: createdId },
        }).catch(() => {});
      }
    }
  });

  // ------------------------------------------------------------------
  // 3. PLATFORM ADMIN REAL API VERIFICATION
  // ------------------------------------------------------------------
  test('Platform Admin: Authorized API calls succeed with real production data', async ({ request }) => {
    // 1. Fetch studios
    const studiosRes = await request.get('http://localhost:4001/api/studios', {
      headers: { cookie: `admin_session=${adminSessionCookie.value}` },
    });
    expect(studiosRes.status()).toBe(200);
    const studiosData = await studiosRes.json();
    expect(Array.isArray(studiosData.data || studiosData.studios || studiosData.items)).toBe(true);

    // 2. Fetch users
    const usersRes = await request.get('http://localhost:4001/api/users', {
      headers: { cookie: `admin_session=${adminSessionCookie.value}` },
    });
    expect(usersRes.status()).toBe(200);
    const usersData = await usersRes.json();
    expect(Array.isArray(usersData.data || usersData.users || usersData.items)).toBe(true);

    // 3. Fetch operations overview
    const opsRes = await request.get('http://localhost:4001/api/operations/overview', {
      headers: { cookie: `admin_session=${adminSessionCookie.value}` },
    });
    expect(opsRes.status()).toBe(200);
  });
});
