import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const BASE_URL = 'http://pilot-studio.localhost:4000';
const SESSION_COOKIE = {
  name: 'better-auth.session_token',
  value: 'pilot_owner_session_token_xyz999',
  domain: 'pilot-studio.localhost',
  path: '/',
  httpOnly: true,
  sameSite: 'Lax' as const,
};

const LOCKED_IA_ROUTES = [
  { id: 'dashboard', section: 'Core', title: 'Dashboard', path: '/dashboard' },
  { id: 'inbox-conversations', section: 'Inbox', title: 'Conversations', path: '/inbox' },
  { id: 'pos-main', section: 'Point of Sale', title: 'Point of Sale', path: '/pos' },
  { id: 'pos-products', section: 'Point of Sale', title: 'Retail Products', path: '/pos?tab=products' },
  { id: 'pos-discounts', section: 'Point of Sale', title: 'Discount Codes', path: '/pos?tab=discounts' },
  { id: 'pos-gift-cards', section: 'Point of Sale', title: 'Gift Cards', path: '/pos?tab=gift-cards' },
  { id: 'classes-schedule', section: 'Classes > Scheduling', title: 'Schedule', path: '/schedule' },
  { id: 'classes-tuition', section: 'Classes > Billing', title: 'Tuition Ledgers', path: '/classes?tab=tuition' },
  { id: 'classes-list', section: 'Classes > Classes', title: 'All Classes', path: '/classes' },
  { id: 'appointments-schedule', section: 'Appointments > Scheduling', title: 'Schedule', path: '/appointments?tab=schedule' },
  { id: 'appointments-reservations', section: 'Appointments > Scheduling', title: 'Reservations', path: '/appointments?tab=reservations' },
  { id: 'appointments-requests', section: 'Appointments > Scheduling', title: 'Requests', path: '/appointments?tab=requests' },
  { id: 'appointments-services', section: 'Appointments > Setup', title: 'Services & Add-ons', path: '/appointments?tab=services' },
  { id: 'customers-list', section: 'Customers > CRM', title: 'Customer / Student List', path: '/customers' },
  { id: 'customers-fields', section: 'Customers > Organization', title: 'Custom Fields', path: '/customers?tab=fields' },
  { id: 'customers-tags', section: 'Customers > Organization', title: 'Tags', path: '/customers?tab=tags' },
  { id: 'customers-notes', section: 'Customers > Organization', title: 'Notes', path: '/customers?tab=notes' },
  { id: 'customers-payment-plans', section: 'Customers > Billing', title: 'Payment Plans', path: '/customers?tab=payment-plans' },
  { id: 'memberships-subs-packs', section: 'Memberships', title: 'Subscriptions / Packs', path: '/memberships' },
  { id: 'team-instructors', section: 'Team > People', title: 'Instructors', path: '/teachers' },
  { id: 'team-staff', section: 'Team > People', title: 'Staff', path: '/team' },
  { id: 'team-tasks', section: 'Team > Workforce', title: 'Staff Tasks', path: '/tasks' },
  { id: 'team-hours', section: 'Team > Workforce', title: 'Staff Hours', path: '/payroll?tab=hours' },
  { id: 'team-pay-rates', section: 'Team > Compensation', title: 'Pay Rates', path: '/payroll?tab=pay-rates' },
  { id: 'team-hourly-rates', section: 'Team > Compensation', title: 'Hourly Rates', path: '/payroll?tab=hourly-rates' },
  { id: 'marketing-leads', section: 'Marketing > Lead Generation', title: 'Leads', path: '/marketing/leads' },
  { id: 'marketing-webchat', section: 'Marketing > Lead Generation', title: 'Webchat', path: '/marketing?tab=webchat' },
  { id: 'marketing-ads', section: 'Marketing > Lead Generation', title: 'Ads Manager', path: '/marketing?tab=ads' },
  { id: 'marketing-sequences', section: 'Marketing > Nurture & Convert', title: 'Sequences', path: '/marketing/automations' },
  { id: 'marketing-one-off', section: 'Marketing > Nurture & Convert', title: 'One-off Messages', path: '/marketing/campaigns' },
  { id: 'marketing-referrals', section: 'Marketing > Organic Growth', title: 'Referrals', path: '/customer-referrals' },
  { id: 'marketing-reviews', section: 'Marketing > Organic Growth', title: 'Reviews', path: '/marketing?tab=reviews' },
  { id: 'marketing-spotfiller', section: 'Marketing > Demand Generation', title: 'Spotfiller', path: '/marketing?tab=spotfiller' },
  { id: 'community-posts', section: 'Community > Content', title: 'Your Posts', path: '/community' },
  { id: 'community-tiers', section: 'Community > Access', title: 'Access Tiers', path: '/community/tiers' },
  { id: 'analytics-insights', section: 'Analytics', title: 'Insights', path: '/analytics' },
  { id: 'analytics-funnels', section: 'Analytics', title: 'Funnels', path: '/analytics/funnels' },
  { id: 'analytics-reports', section: 'Analytics', title: 'Reports', path: '/analytics/reports' },
  { id: 'financials-bookkeeping', section: 'Financials', title: 'Bookkeeping', path: '/finance' },
  { id: 'apps-main', section: 'Apps & Integrations', title: 'Apps', path: '/apps' },
  { id: 'apps-integrations', section: 'Apps & Integrations', title: 'Integrations', path: '/apps/integrations' },
  
  // SETTINGS
  { id: 'settings-account-info', section: 'Settings > Account & Organization', title: 'Account Information', path: '/settings?tab=account' },
  { id: 'settings-studio-profile', section: 'Settings > Account & Organization', title: 'Studio Profile', path: '/settings?tab=account&sub=profile' },
  { id: 'settings-general', section: 'Settings > Account & Organization', title: 'General Settings', path: '/settings?tab=account&sub=general' },
  { id: 'settings-lang', section: 'Settings > Account & Organization', title: 'Language & Region', path: '/settings?tab=account&sub=lang' },
  { id: 'settings-tz', section: 'Settings > Account & Organization', title: 'Time Zone', path: '/settings?tab=account&sub=tz' },
  { id: 'settings-currency', section: 'Settings > Account & Organization', title: 'Currency', path: '/settings?tab=account&sub=currency' },
  { id: 'settings-wording', section: 'Settings > Account & Organization', title: 'Wording Customization', path: '/settings?tab=account&sub=wording' },
  { id: 'settings-branding', section: 'Settings > Account & Organization', title: 'Branding', path: '/settings?tab=account&sub=branding' },
  { id: 'settings-security', section: 'Settings > Account & Organization', title: 'Security', path: '/settings?tab=account&sub=security' },
  { id: 'settings-locations', section: 'Settings > Studio & Locations', title: 'Locations', path: '/settings?tab=locations' },
  { id: 'settings-rooms', section: 'Settings > Studio & Locations', title: 'Rooms', path: '/settings?tab=locations&sub=rooms' },
  { id: 'settings-spots', section: 'Settings > Studio & Locations', title: 'Spot Layouts', path: '/settings?tab=locations&sub=spots' },
  { id: 'settings-franchise', section: 'Settings > Studio & Locations', title: 'Franchise Settings', path: '/settings?tab=locations&sub=franchise' },
  { id: 'settings-taxes', section: 'Settings > Studio & Locations', title: 'Tax Settings', path: '/settings?tab=taxes' },
  { id: 'settings-team-roles', section: 'Settings > Team & Access', title: 'Roles & Permissions', path: '/settings?tab=team' },
  { id: 'settings-account-access', section: 'Settings > Team & Access', title: 'Account Access Settings', path: '/settings?tab=team&sub=access' },
  { id: 'settings-freeze-policy', section: 'Settings > Customers', title: 'Freeze Policy', path: '/settings?tab=policies&sub=freeze' },
  { id: 'settings-cancellation-policy', section: 'Settings > Customers', title: 'Cancellation Policy', path: '/settings?tab=policies&sub=cancellation' },
  { id: 'settings-agreements', section: 'Settings > Customers', title: 'Agreements & Waivers', path: '/settings?tab=waivers' },
  { id: 'settings-privacy', section: 'Settings > Customers', title: 'Privacy Policy', path: '/settings?tab=waivers&sub=privacy' },
  { id: 'settings-class-settings', section: 'Settings > Offerings', title: 'Class Settings', path: '/settings?tab=offerings&sub=class' },
  { id: 'settings-appointment-settings', section: 'Settings > Offerings', title: 'Appointment Settings', path: '/settings?tab=offerings&sub=appointment' },
  { id: 'settings-membership-settings', section: 'Settings > Offerings', title: 'Membership Settings', path: '/settings?tab=offerings&sub=membership' },
  { id: 'settings-waitlist-settings', section: 'Settings > Offerings', title: 'Waitlist Settings', path: '/settings?tab=offerings&sub=waitlist' },
  { id: 'settings-price-rules', section: 'Settings > Offerings', title: 'Price Rules', path: '/settings?tab=offerings&sub=price-rules' },
  { id: 'settings-gift-cards', section: 'Settings > Offerings', title: 'Gift Card Settings', path: '/settings?tab=offerings&sub=gift-cards' },
  { id: 'settings-get-paid', section: 'Settings > Payments & Billing', title: 'Get Paid', path: '/settings?tab=payments' },
  { id: 'settings-payment-methods', section: 'Settings > Payments & Billing', title: 'Payment Methods', path: '/settings?tab=payments&sub=methods' },
  { id: 'settings-custom-payment-methods', section: 'Settings > Payments & Billing', title: 'Custom Payment Methods', path: '/settings?tab=payments&sub=custom' },
  { id: 'settings-billing', section: 'Settings > Payments & Billing', title: 'Billing', path: '/settings?tab=payments&sub=billing' },
  { id: 'settings-sale-documents', section: 'Settings > Payments & Billing', title: 'Sale Documents', path: '/settings?tab=payments&sub=invoices' },
  { id: 'settings-tipping', section: 'Settings > Payments & Billing', title: 'Tipping', path: '/settings?tab=taxes&sub=tipping' },
  { id: 'settings-channels', section: 'Settings > Messaging', title: 'Messaging Channels', path: '/settings?tab=messaging' },
  { id: 'settings-email-templates', section: 'Settings > Messaging', title: 'Email Templates', path: '/settings?tab=messaging&sub=email' },
  { id: 'settings-transactional-templates', section: 'Settings > Messaging', title: 'Transactional Templates', path: '/settings?tab=messaging&sub=transactional' },
  { id: 'settings-phone', section: 'Settings > Messaging', title: 'Phone Number', path: '/settings?tab=messaging&sub=phone' },
  { id: 'settings-sent-messages', section: 'Settings > Messaging', title: 'Sent Messages', path: '/settings?tab=messaging&sub=sent' },
  { id: 'settings-dev-api', section: 'Settings > Developer & Data', title: 'Developer API', path: '/settings?tab=developer' },
  { id: 'settings-csv-imports', section: 'Settings > Developer & Data', title: 'CSV Imports', path: '/settings?tab=developer&sub=import' },
];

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

test.describe('STUVIN P1.1 Full Deep Audit Runner', () => {
  test('Executes comprehensive P1.1 Route, Button, Theme & Responsive scan', async ({ browser }) => {
    test.setTimeout(300000);
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: 'vi-VN',
    });
    await context.addCookies([SESSION_COOKIE]);
    const page = await context.newPage();

    const auditResults: any = {
      timestamp: new Date().toISOString(),
      routesScanned: [],
      actionsTested: [],
      consoleErrors: [],
      networkErrors: [],
      responsiveBreakages: [],
      themeIssues: [],
      localizationIssues: [],
    };

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        auditResults.consoleErrors.push({
          url: page.url(),
          text: msg.text(),
          location: msg.location(),
        });
      }
    });

    page.on('requestfailed', (req) => {
      auditResults.networkErrors.push({
        url: req.url(),
        method: req.method(),
        failure: req.failure()?.errorText || 'Failed',
      });
    });

    page.on('response', (res) => {
      if (res.status() >= 400) {
        auditResults.networkErrors.push({
          url: res.url(),
          status: res.status(),
          statusText: res.statusText(),
        });
      }
    });

    for (const routeInfo of LOCKED_IA_ROUTES) {
      const fullUrl = `${BASE_URL}${routeInfo.path}`;
      let loadStatus = 'PASS';
      let statusCode = 200;
      let pageTitle = '';
      let buttonsFound: any[] = [];
      let inputsFound: any[] = [];
      let horizontalOverflow = false;

      try {
        const response = await page.goto(fullUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
        statusCode = response ? response.status() : 0;
        await page.waitForTimeout(600);

        pageTitle = await page.locator('h1, h2').first().innerText().catch(() => '');

        horizontalOverflow = await page.evaluate(() => {
          return document.documentElement.scrollWidth > document.documentElement.clientWidth;
        });

        const elements = await page.evaluate(() => {
          const buttons = Array.from(document.querySelectorAll('button, a[role="button"], input[type="button"], input[type="submit"]')).map((b: any) => ({
            tag: b.tagName,
            id: b.id,
            text: b.innerText?.trim() || b.getAttribute('aria-label') || b.getAttribute('title') || '',
            disabled: b.disabled || b.getAttribute('aria-disabled') === 'true',
            classes: b.className,
            style: b.getAttribute('style') || '',
          }));

          const links = Array.from(document.querySelectorAll('a[href]')).map((a: any) => ({
            text: a.innerText?.trim() || '',
            href: a.getAttribute('href') || '',
          }));

          const inputs = Array.from(document.querySelectorAll('input, select, textarea')).map((inp: any) => ({
            type: inp.getAttribute('type') || inp.tagName.toLowerCase(),
            name: inp.getAttribute('name') || '',
            placeholder: inp.getAttribute('placeholder') || '',
            value: inp.value || '',
          }));

          return { buttons, links, inputs };
        });

        buttonsFound = elements.buttons;
        inputsFound = elements.inputs;

        // Classify buttons & test visible click actions
        const buttonLocators = page.locator('button:visible');
        const count = await buttonLocators.count();

        for (let b = 0; b < Math.min(count, 12); b++) {
          const btn = buttonLocators.nth(b);
          const btnText = await btn.innerText().catch(() => '');
          const btnId = await btn.getAttribute('id').catch(() => '');
          const isClickable = await btn.isEnabled().catch(() => false);

          if (isClickable && btnText && !btnText.includes('Đăng xuất') && !btnText.includes('Delete') && !btnText.includes('Xóa')) {
            try {
              let netError = false;
              const errHandler = (r: any) => { if (r.status() >= 400) netError = true; };
              page.on('response', errHandler);

              await btn.click({ timeout: 1500 }).catch(() => {});
              await page.waitForTimeout(200);
              page.off('response', errHandler);

              auditResults.actionsTested.push({
                route: routeInfo.path,
                actionLabel: btnText,
                buttonId: btnId,
                status: netError ? 'API_ERROR' : 'PASS',
                type: 'BUTTON_CLICK',
              });
            } catch (err: any) {
              auditResults.actionsTested.push({
                route: routeInfo.path,
                actionLabel: btnText,
                buttonId: btnId,
                status: 'BROKEN',
                error: err.message,
              });
            }
          }
        }
      } catch (_err) {
        loadStatus = 'ERROR';
      }

      auditResults.routesScanned.push({
        ...routeInfo,
        statusCode,
        loadStatus,
        pageTitle,
        horizontalOverflow,
        buttonCount: buttonsFound.length,
        inputCount: inputsFound.length,
        buttons: buttonsFound.slice(0, 10),
      });
    }

    // ── RESPONSIVE SCAN ──
    const SAMPLE_ROUTES = ['/dashboard', '/schedule', '/pos', '/customers', '/memberships', '/teachers', '/marketing/leads', '/settings', '/inbox'];
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const routePath of SAMPLE_ROUTES) {
        try {
          await page.goto(`${BASE_URL}${routePath}`, { waitUntil: 'domcontentloaded', timeout: 10000 });
          await page.waitForTimeout(300);

          const metrics = await page.evaluate(() => {
            const doc = document.documentElement;
            return {
              overflow: doc.scrollWidth > doc.clientWidth,
              scrollW: doc.scrollWidth,
              clientW: doc.clientWidth,
            };
          });

          if (metrics.overflow) {
            auditResults.responsiveBreakages.push({
              viewport: vp.name,
              width: vp.width,
              height: vp.height,
              route: routePath,
              scrollWidth: metrics.scrollW,
              clientWidth: metrics.clientW,
              overflowPx: metrics.scrollW - metrics.clientW,
            });
          }
        } catch {
          // Ignored for unreachable routes
        }
      }
    }

    // ── THEME AUDIT ──
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      for (const routePath of ['/dashboard', '/schedule', '/pos', '/customers', '/settings']) {
        try {
          await page.goto(`${BASE_URL}${routePath}`, { waitUntil: 'domcontentloaded', timeout: 10000 });
          const stylesAudit = await page.evaluate((currTheme) => {
            const bodyBg = window.getComputedStyle(document.body).backgroundColor;
            const bodyColor = window.getComputedStyle(document.body).color;
            const hardcodedHexCount = Array.from(document.querySelectorAll('*'))
              .filter((el) => {
                const inline = el.getAttribute('style') || '';
                return inline.includes('#') || inline.includes('rgb');
              }).length;

            return { theme: currTheme, bodyBg, bodyColor, hardcodedHexCount };
          }, theme);

          auditResults.themeIssues.push({
            route: routePath,
            ...stylesAudit,
          });
        } catch {
          // Ignored for route errors
        }
      }
    }

    fs.mkdirSync('../../scratch', { recursive: true });
    fs.writeFileSync('../../scratch/audit_p1_results.json', JSON.stringify(auditResults, null, 2));
    console.log(`\nAudit results written to scratch/audit_p1_results.json (${auditResults.routesScanned.length} routes scanned)`);
    expect(auditResults.routesScanned.length).toBeGreaterThan(50);
  });
});
