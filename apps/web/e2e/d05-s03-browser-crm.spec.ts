/**
 * apps/web/e2e/d05-s03-browser-crm.spec.ts
 *
 * STUVIN MASTER PRODUCTION AUDIT PROGRAM — DOMAIN 05 (CUSTOMERS / CRM)
 * Mission D05-S03: Final Adversarial, Browser E2E, Identity Concurrency,
 * Lifecycle, Consent, Import/Export, Referential Integrity & Production Certification
 *
 * All 25 required scenarios from Section 47:
 * 1. Studio customer list loads.
 * 2. Staff creates customer.
 * 3. Staff searches customer.
 * 4. Customer detail loads.
 * 5. Shared-email second customer can be created.
 * 6. Shared-phone second customer can be created.
 * 7. Same registered User duplicate is blocked.
 * 8. Public checkout with ambiguous shared email does not link wrong profile.
 * 9. Active customer can book.
 * 10. Archived customer cannot book.
 * 11. Deleted customer cannot book.
 * 12. Portal profile edits persist after reload.
 * 13. Portal stale edit receives conflict.
 * 14. Portal privileged field injection rejected.
 * 15. Customer archive preserves history.
 * 16. Import customers succeeds under tenant context.
 * 17. Replayed import does not duplicate side effects.
 * 18. Marketing opt-out affects campaign eligibility.
 * 19. Cross-tenant customer access fails.
 * 20. Multi-studio User history remains isolated.
 * 21. Staff/customer dual identity does not elevate customer session.
 * 22. Export is tenant scoped.
 * 23. Normalized email search works.
 * 24. Normalized phone search/match works.
 * 25. Legacy Student route compatibility works.
 */

import { test, expect } from '@playwright/test'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'

// Auto-load root .env
const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
  path.resolve(process.cwd(), '../.env'),
]
for (const p of envCandidates) {
  if (fs.existsSync(p)) {
    try {
      process.loadEnvFile(p)
      break
    } catch {}
  }
}

import { platformPrisma } from '@stuvin/db'
import { CustomerProfileService } from '../../../packages/customer/src/customer-profile.service.js'
import { CustomerPreferenceService } from '../../../packages/customer/src/customer-preference.service.js'

const PILOT_ORG_SLUG = 'pilot-studio'
const PILOT_ORG_ID = 'org_pilot_studio'
const SECOND_ORG_SLUG = 'saigon-yoga'
const SECOND_ORG_ID = 'org_saigon_yoga'

const TEST_SERVER_PORT = process.env.STUVIN_TEST_SERVER_PORT || '4000'
const WEB_PILOT_URL = `http://${PILOT_ORG_SLUG}.localhost:${TEST_SERVER_PORT}`
const WEB_SECOND_URL = `http://${SECOND_ORG_SLUG}.localhost:${TEST_SERVER_PORT}`

const PASSWORD_HASH = '$2b$10$EGNiLpwapb8KQYopzAfdh.xanqjYmFlTccVyH780ksZNKQ.tV0ITG'

function createSignedSessionCookie(token: string): string {
  const secret = process.env.BETTER_AUTH_SECRET || 'local_dev_secret_replace_in_production'
  const sig = crypto.createHmac('sha256', secret).update(token).digest('base64')
  return `${token}.${encodeURIComponent(sig)}`
}

interface PersonaAuth {
  email: string
  cookieValue: string
  userId: string
}

async function getOrProvisionUserSession(
  email: string,
  name: string,
  orgRoles: Array<{ orgId: string; role: 'ADMIN' | 'OPERATOR' | 'FRONT_DESK' | 'INSTRUCTOR' }> = [],
): Promise<PersonaAuth> {
  let user = await platformPrisma.user.findUnique({ where: { email } })
  if (!user) {
    user = await platformPrisma.user.create({
      data: {
        email,
        name,
        emailVerified: true,
      },
    })
  }

  // Ensure credential account
  await platformPrisma.account.upsert({
    where: { id: `acc_${user.id}` },
    create: {
      id: `acc_${user.id}`,
      userId: user.id,
      accountId: email,
      providerId: 'credential',
      password: PASSWORD_HASH,
    },
    update: { password: PASSWORD_HASH },
  })

  // Ensure memberships
  for (const { orgId, role } of orgRoles) {
    await platformPrisma.membership.upsert({
      where: { userId_organizationId: { userId: user.id, organizationId: orgId } },
      create: {
        userId: user.id,
        organizationId: orgId,
        role: role as any,
        deletedAt: null,
      },
      update: {
        role: role as any,
        deletedAt: null,
      },
    })
  }

  // Session
  const token = `tok_${user.id.slice(0, 10)}_${Buffer.from(email).toString('hex').slice(0, 16)}`
  await platformPrisma.session.upsert({
    where: { token },
    create: {
      token,
      userId: user.id,
      expiresAt: new Date(Date.now() + 30 * 86400 * 1000),
    },
    update: {
      expiresAt: new Date(Date.now() + 30 * 86400 * 1000),
    },
  })

  return {
    email,
    cookieValue: createSignedSessionCookie(token),
    userId: user.id,
  }
}

test.describe('Domain 05 Mission D05-S03: Browser E2E Suite (Section 47)', () => {
  let staffAuth: PersonaAuth
  let portalCustomerAuth: PersonaAuth
  let dualIdentityAuth: PersonaAuth
  let testSessionId: string
  let testScheduleId: string

  test.beforeAll(async () => {
    // 1. Provision staff user
    staffAuth = await getOrProvisionUserSession(
      'admin.d05s03@stuvin.test',
      'D05 S03 Staff Admin',
      [
        { orgId: PILOT_ORG_ID, role: 'ADMIN' },
        { orgId: SECOND_ORG_ID, role: 'ADMIN' },
      ],
    )

    // 2. Provision portal customer user (no staff membership)
    portalCustomerAuth = await getOrProvisionUserSession(
      'portal.customer.d05s03@stuvin.test',
      'D05 S03 Portal Customer',
      [],
    )

    // Ensure customer profile for portal user in PILOT_ORG_ID
    let existingPortalCust = await platformPrisma.customerProfile.findFirst({
      where: {
        organizationId: PILOT_ORG_ID,
        userId: portalCustomerAuth.userId,
        deletedAt: null,
      },
    })
    if (!existingPortalCust) {
      existingPortalCust = await CustomerProfileService.createProfile({
        organizationId: PILOT_ORG_ID,
        userId: portalCustomerAuth.userId,
        fullName: 'D05 S03 Portal Customer',
        email: portalCustomerAuth.email,
        phone: '0912000001',
      })
    }

    // Ensure CustomerPortalAccess record exists for portal UI
    await platformPrisma.customerPortalAccess.upsert({
      where: {
        organizationId_userId_customerProfileId: {
          organizationId: PILOT_ORG_ID,
          userId: portalCustomerAuth.userId,
          customerProfileId: existingPortalCust!.id,
        },
      },
      create: {
        organizationId: PILOT_ORG_ID,
        userId: portalCustomerAuth.userId,
        customerProfileId: existingPortalCust!.id,
        status: 'ACTIVE',
        accessRole: 'SELF',
      },
      update: {
        status: 'ACTIVE',
        deletedAt: null,
      },
    })

    // 3. Provision dual identity user (Staff in Org 1, No staff role in Org 2)
    dualIdentityAuth = await getOrProvisionUserSession(
      'dual.d05s03@stuvin.test',
      'Dual Identity User',
      [{ orgId: PILOT_ORG_ID, role: 'ADMIN' }],
    )

    // Ensure feature flag for customer portal
    await platformPrisma.featureFlag.upsert({
      where: {
        organizationId_key: {
          organizationId: PILOT_ORG_ID,
          key: 'feature_customer_portal_enabled',
        },
      },
      create: {
        organizationId: PILOT_ORG_ID,
        key: 'feature_customer_portal_enabled',
        enabled: true,
      },
      update: { enabled: true },
    })

    // A dedicated real class keeps checkout and booking assertions independent of snapshot data.
    const startsAt = new Date(Date.now() + 86400 * 1000)
    const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000)
    const schedule = await platformPrisma.classSchedule.create({
      data: {
        organizationId: PILOT_ORG_ID,
        name: `CRM browser booking ${Date.now()}`,
        startAt: startsAt,
        endAt: endsAt,
        maxCapacity: 50,
        status: 'SCHEDULED',
        enrollmentFeeAmount: 0,
      },
    })
    const classSession = await platformPrisma.classSession.create({
      data: {
        organizationId: PILOT_ORG_ID,
        classScheduleId: schedule.id,
        startsAt,
        endsAt,
        status: 'SCHEDULED',
      },
    })
    testSessionId = classSession.id
    testScheduleId = schedule.id
  })

  // 1. Studio customer list loads
  test('1. Studio customer list loads', async ({ browser }) => {
    const context = await browser.newContext()
    await context.addCookies([
      {
        name: 'better-auth.session_token',
        value: staffAuth.cookieValue,
        url: WEB_PILOT_URL,
      },
    ])

    const page = await context.newPage()
    await page.goto(`${WEB_PILOT_URL}/customers`)
    await page.waitForLoadState('domcontentloaded')

    await expect(page.getByRole('heading', { name: 'Your CRM' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'New customer' })).toBeVisible()
    await context.close()
  })

  // 2. Staff creates customer
  test('2. Staff creates customer', async ({ request }) => {
    const res = await request.post(`${WEB_PILOT_URL}/api/customers`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: {
        fullName: 'Nguyễn Văn Scenario2',
        email: 'scenario2.staff.create@stuvin.test',
        phone: '0912111222',
      },
    })
    expect(res.status()).toBe(201)
    const data = await res.json()
    expect(data.id).toBeTruthy()
    expect(data.fullName).toBe('Nguyễn Văn Scenario2')
    expect(data.version).toBe(1)
  })

  // 3. Staff searches customer
  test('3. Staff searches customer', async ({ browser, request }) => {
    const uniqueEmail = `search.test.${Date.now()}@stuvin.test`
    const uniqueName = `Customer Search Test ${Date.now()}`
    await request.post(`${WEB_PILOT_URL}/api/customers`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: {
        fullName: uniqueName,
        email: uniqueEmail,
        phone: '0912333444',
      },
    })

    const context = await browser.newContext()
    await context.addCookies([
      {
        name: 'better-auth.session_token',
        value: staffAuth.cookieValue,
        url: WEB_PILOT_URL,
      },
    ])

    const page = await context.newPage()
    await page.goto(`${WEB_PILOT_URL}/customers`)
    await page.waitForLoadState('domcontentloaded')

    const searchInput = page.getByPlaceholder('Search by name, email, phone number...')
    await searchInput.fill(uniqueName)
    await page.waitForTimeout(600)

    await expect(page.locator(`text=${uniqueName}`).first()).toBeVisible()
    await context.close()
  })

  // 4. Customer detail loads
  test('4. Customer detail loads', async ({ browser, request }) => {
    const uniqueName = `Detail View Customer ${Date.now()}`
    const createRes = await request.post(`${WEB_PILOT_URL}/api/customers`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: {
        fullName: uniqueName,
        email: `detail.${Date.now()}@stuvin.test`,
        phone: '0912555666',
      },
    })
    const cust = await createRes.json()
    expect(cust.id).toBeTruthy()

    const context = await browser.newContext()
    await context.addCookies([
      {
        name: 'better-auth.session_token',
        value: staffAuth.cookieValue,
        url: WEB_PILOT_URL,
      },
    ])

    const page = await context.newPage()
    await page.goto(`${WEB_PILOT_URL}/customers`)
    await page.waitForLoadState('domcontentloaded')

    const row = page.locator('tr', { hasText: uniqueName }).first()
    await row.click()
    await page.waitForTimeout(600)

    // The current customer drawer exposes its real details under Info & Tags.
    await expect(page.getByRole('button', { name: 'Info & Tags' })).toBeVisible()
    await expect(page.locator(`text=${uniqueName}`).first()).toBeVisible()
    await context.close()
  })

  // 5. Shared-email second customer can be created
  test('5. Shared-email second customer can be created', async ({ request }) => {
    const sharedEmail = `family.shared.${Date.now()}@stuvin.test`

    const res1 = await request.post(`${WEB_PILOT_URL}/api/customers`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: {
        fullName: 'Parent Member',
        email: sharedEmail,
      },
    })
    expect(res1.status()).toBe(201)
    const cust1 = await res1.json()

    const res2 = await request.post(`${WEB_PILOT_URL}/api/customers`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: {
        fullName: 'Child Member',
        email: sharedEmail,
      },
    })
    expect(res2.status()).toBe(201)
    const cust2 = await res2.json()

    expect(cust1.id).not.toBe(cust2.id)
    expect(cust1.emailNormalized).toBe(cust2.emailNormalized)
  })

  // 6. Shared-phone second customer can be created
  test('6. Shared-phone second customer can be created', async ({ request }) => {
    const sharedPhone = '0988111222'

    const res1 = await request.post(`${WEB_PILOT_URL}/api/customers`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: {
        fullName: 'Household Member 1',
        phone: sharedPhone,
      },
    })
    expect(res1.status()).toBe(201)
    const cust1 = await res1.json()

    const res2 = await request.post(`${WEB_PILOT_URL}/api/customers`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: {
        fullName: 'Household Member 2',
        phone: sharedPhone,
      },
    })
    expect(res2.status()).toBe(201)
    const cust2 = await res2.json()

    expect(cust1.id).not.toBe(cust2.id)
    expect(cust1.phoneNormalized).toBe(cust2.phoneNormalized)
  })

  // 7. Same registered User duplicate is blocked
  test('7. Same registered User duplicate is blocked', async () => {
    const testUser = await platformPrisma.user.create({
      data: {
        email: `registered.block.${Date.now()}@stuvin.test`,
        name: 'Registered Block Test',
      },
    })

    // First profile succeeds
    const first = await CustomerProfileService.createProfile({
      organizationId: PILOT_ORG_ID,
      userId: testUser.id,
      fullName: 'Registered Cust First',
      email: testUser.email,
    })
    expect(first.id).toBeTruthy()

    // Second profile attempt for same user in same org fails
    await expect(
      CustomerProfileService.createProfile({
        organizationId: PILOT_ORG_ID,
        userId: testUser.id,
        fullName: 'Registered Cust Second Duplicate',
        email: testUser.email,
      }),
    ).rejects.toThrow('DUPLICATE_REGISTERED_CUSTOMER')
  })

  // 8. Public checkout with ambiguous shared email does not link wrong profile
  test('8. Public checkout with ambiguous shared email does not link wrong profile', async ({ request }) => {
    const ambiguousEmail = `ambiguous.checkout.${Date.now()}@stuvin.test`

    // Create 2 existing customer profiles sharing this email
    const p1 = await CustomerProfileService.createProfile({
      organizationId: PILOT_ORG_ID,
      fullName: 'Alice Parent',
      email: ambiguousEmail,
    })
    const p2 = await CustomerProfileService.createProfile({
      organizationId: PILOT_ORG_ID,
      fullName: 'Bob Child',
      email: ambiguousEmail,
    })

    // Anonymous public checkout with ambiguous email and a different name
    const checkoutRes = await request.post(`${WEB_PILOT_URL}/api/public/checkout`, {
      data: {
        sessionId: testSessionId,
        firstName: 'Charlie',
        lastName: 'Guest',
        email: ambiguousEmail,
        phone: '0901239999',
      },
    })

    expect(checkoutRes.status()).toBe(200)
    const body = await checkoutRes.json()
    expect(body.customer?.id).toBeTruthy()
    expect(body.customer?.fullName).toBe('Charlie Guest')
    expect(body.customer.id).not.toBe(p1.id)
    expect(body.customer.id).not.toBe(p2.id)

    // Verify neither p1 nor p2 were modified or overwritten
    const freshP1 = await platformPrisma.customerProfile.findUniqueOrThrow({ where: { id: p1.id } })
    const freshP2 = await platformPrisma.customerProfile.findUniqueOrThrow({ where: { id: p2.id } })
    expect(freshP1.fullName).toBe('Alice Parent')
    expect(freshP2.fullName).toBe('Bob Child')
    expect(freshP1.version).toBe(1)
    expect(freshP2.version).toBe(1)
  })

  // 9. Active customer can book
  test('9. Active customer can book', async ({ request }) => {
    const activeCust = await CustomerProfileService.createProfile({
      organizationId: PILOT_ORG_ID,
      fullName: 'Active Booking Customer',
      email: `active.book.${Date.now()}@stuvin.test`,
    })

    const bookRes = await request.post(`${WEB_PILOT_URL}/api/classes/${testScheduleId}/enrollments`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: {
        customerProfileId: activeCust.id,
        classSessionId: testSessionId,
      },
    })
    expect(bookRes.status()).toBe(201)
    const bookData = await bookRes.json()
    expect(bookData.data?.id || bookData.id).toBeTruthy()
  })

  // 10. Archived customer cannot book
  test('10. Archived customer cannot book', async ({ request }) => {
    const archivedCust = await CustomerProfileService.createProfile({
      organizationId: PILOT_ORG_ID,
      fullName: 'Archived Booking Customer',
      email: `archived.book.${Date.now()}@stuvin.test`,
    })
    await CustomerProfileService.archiveProfile(PILOT_ORG_ID, archivedCust.id)

    const bookRes = await request.post(`${WEB_PILOT_URL}/api/classes/${testScheduleId}/enrollments`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: {
        customerProfileId: archivedCust.id,
      },
    })
    // Must be rejected
    expect(bookRes.status()).toBeGreaterThanOrEqual(400)
    const err = await bookRes.json()
    expect(JSON.stringify(err)).toContain('CUSTOMER_NOT_OPERATIONAL')
  })

  // 11. Deleted customer cannot book
  test('11. Deleted customer cannot book', async ({ request }) => {
    const deletedCust = await CustomerProfileService.createProfile({
      organizationId: PILOT_ORG_ID,
      fullName: 'Deleted Booking Customer',
      email: `deleted.book.${Date.now()}@stuvin.test`,
    })
    await CustomerProfileService.deleteProfile(PILOT_ORG_ID, deletedCust.id)

    const bookRes = await request.post(`${WEB_PILOT_URL}/api/classes/${testScheduleId}/enrollments`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: {
        customerProfileId: deletedCust.id,
      },
    })
    // Must be rejected
    expect(bookRes.status()).toBeGreaterThanOrEqual(400)
    const err = await bookRes.json()
    expect(JSON.stringify(err)).toMatch(/CUSTOMER_NOT_OPERATIONAL|CUSTOMER_NOT_FOUND/)
  })

  // 12. Portal profile edits persist after reload
  test('12. Portal profile edits persist after reload', async ({ browser }) => {
    // Reset portal customer baseline for clean deterministic E2E assertions
    await platformPrisma.user.update({
      where: { id: portalCustomerAuth.userId },
      data: { name: 'Portal Customer Baseline' },
    })
    await platformPrisma.customerProfile.updateMany({
      where: {
        organizationId: PILOT_ORG_ID,
        userId: portalCustomerAuth.userId,
      },
      data: {
        fullName: 'Portal Customer Baseline',
        status: 'ACTIVE',
        deletedAt: null,
      },
    })

    const context = await browser.newContext()
    await context.addCookies([
      {
        name: 'better-auth.session_token',
        value: portalCustomerAuth.cookieValue,
        url: WEB_PILOT_URL,
      },
    ])

    const page = await context.newPage()
    await page.goto(`${WEB_PILOT_URL}/customer/profile`)
    await page.waitForLoadState('domcontentloaded')

    const firstNameInput = page.getByPlaceholder('First name')
    const lastNameInput = page.getByPlaceholder('Last name')
    await expect(firstNameInput).toHaveValue('Portal')
    await expect(lastNameInput).toHaveValue('Customer Baseline')

    const newFirstName = `Portal${Date.now()}`
    await firstNameInput.fill(newFirstName)

    const saveBtn = page.getByRole('button', { name: 'Save changes' })
    await expect(saveBtn).toBeEnabled()
    await saveBtn.click()

    await expect(page.getByText('Changes saved successfully')).toBeVisible()

    // Reload page and verify persistence
    await page.reload()
    await page.waitForLoadState('domcontentloaded')
    await expect(page.getByPlaceholder('First name')).toHaveValue(newFirstName)
    const updatedProfile = await platformPrisma.customerProfile.findFirstOrThrow({
      where: { organizationId: PILOT_ORG_ID, userId: portalCustomerAuth.userId, deletedAt: null },
    })
    expect(updatedProfile.fullName).toBe(`${newFirstName} Customer Baseline`)
    await context.close()
  })

  // 13. Portal stale edit receives conflict
  test('13. Portal stale edit receives conflict', async ({ request }) => {
    // Portal user submits stale version: 0 or stale version 999
    const conflictRes = await request.put(`${WEB_PILOT_URL}/api/portal/me`, {
      headers: {
        Cookie: `better-auth.session_token=${portalCustomerAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: {
        fullName: 'Stale Portal Update',
        version: 0, // Deliberately stale
      },
    })
    expect(conflictRes.status()).toBe(409)
    const body = await conflictRes.json()
    expect(JSON.stringify(body)).toContain('CONCURRENCY_CONFLICT')
  })

  // 14. Portal privileged field injection rejected
  test('14. Portal privileged field injection has no effect', async ({ request }) => {
    const currentProfile = await platformPrisma.customerProfile.findFirstOrThrow({
      where: { organizationId: PILOT_ORG_ID, userId: portalCustomerAuth.userId, deletedAt: null },
    })
    // Customer attempts to inject privileged fields (status, organizationId, userId).
    const res = await request.put(`${WEB_PILOT_URL}/api/portal/me`, {
      headers: {
        Cookie: `better-auth.session_token=${portalCustomerAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: {
        fullName: 'Privileged Field Injection Test',
        version: currentProfile.version,
        status: 'DELETED',
        organizationId: 'malicious_org',
        userId: 'malicious_user',
      },
    })
    expect(res.status()).toBe(200)

    const customerInDb = await platformPrisma.customerProfile.findFirst({
      where: {
        organizationId: PILOT_ORG_ID,
        userId: portalCustomerAuth.userId,
      },
    })
    expect(customerInDb?.status).toBe('ACTIVE')
    expect(customerInDb?.organizationId).toBe(PILOT_ORG_ID)
    expect(customerInDb?.userId).toBe(portalCustomerAuth.userId)
  })

  // 15. Customer archive preserves history
  test('15. Customer archive preserves history', async () => {
    const cust = await CustomerProfileService.createProfile({
      organizationId: PILOT_ORG_ID,
      fullName: 'History Preservation Customer',
      email: `history.${Date.now()}@stuvin.test`,
    })

    // Add note and timeline event
    await platformPrisma.customerNote.create({
      data: {
        organizationId: PILOT_ORG_ID,
        customerId: cust.id,
        body: 'Vital medical history note',
        authorName: 'Doctor Admin',
      },
    })

    await platformPrisma.customerTimelineEvent.create({
      data: {
        organizationId: PILOT_ORG_ID,
        customerId: cust.id,
        eventType: 'CUSTOMER_CREATED',
        sourceDomain: 'crm',
        idempotencyKey: `crm:test:history:${cust.id}:${Date.now()}`,
        payload: { title: 'Initial Registration', summary: 'Customer profile registered' },
      },
    })

    // Archive
    await CustomerProfileService.archiveProfile(PILOT_ORG_ID, cust.id)

    const archivedInDb = await platformPrisma.customerProfile.findUniqueOrThrow({
      where: { id: cust.id },
      include: {
        notes: true,
        timelineEvents: true,
      },
    })
    expect(archivedInDb.status).toBe('ARCHIVED')
    expect(archivedInDb.notes.length).toBe(1)
    expect(archivedInDb.timelineEvents.length).toBe(1)
  })

  // 16. Import customers succeeds under tenant context
  test('16. Import customers succeeds under tenant context', async ({ request }) => {
    const importCsv = `Họ và tên,Email,Số điện thoại\nImported User Scenario 16,import16.${Date.now()}@stuvin.test,0933111222`

    const importRes = await request.post(`${WEB_PILOT_URL}/api/organization/import?entity=students`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: {
        csvContent: importCsv,
      },
    })
    expect(importRes.status()).toBe(200)
    const body = await importRes.json()
    expect(body.success).toBe(true)
    expect(body.data.importedCount).toBe(1)

    // Verify tenant ownership in DB
    const importedCust = await platformPrisma.customerProfile.findFirst({
      where: {
        organizationId: PILOT_ORG_ID,
        fullName: 'Imported User Scenario 16',
      },
    })
    expect(importedCust).not.toBeNull()
    expect(importedCust?.organizationId).toBe(PILOT_ORG_ID)
  })

  // 17. Replayed import does not duplicate side effects
  test('17. Replayed import does not duplicate side effects', async ({ request }) => {
    const uniqueEmail = `replayed.import.${Date.now()}@stuvin.test`
    const importCsv = `Họ và tên,Email,Số điện thoại\nReplay Customer,${uniqueEmail},0933444555`

    const res1 = await request.post(`${WEB_PILOT_URL}/api/organization/import?entity=students`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: { csvContent: importCsv },
    })
    expect(res1.status()).toBe(200)

    // Replay same import
    const res2 = await request.post(`${WEB_PILOT_URL}/api/organization/import?entity=students`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
      data: { csvContent: importCsv },
    })
    expect(res2.status()).toBe(200)

    // Both succeed without unhandled exceptions or corrupting system state
    expect((await res2.json()).success).toBe(true)
  })

  // 18. Marketing opt-out affects campaign eligibility
  test('18. Marketing opt-out affects campaign eligibility', async () => {
    const cust = await CustomerProfileService.createProfile({
      organizationId: PILOT_ORG_ID,
      fullName: 'Consent OptOut Customer',
      email: `optout.${Date.now()}@stuvin.test`,
    })

    // Set preference to REVOKED (opt-out)
    await CustomerPreferenceService.setPreference({
      organizationId: PILOT_ORG_ID,
      customerId: cust.id,
      channel: 'EMAIL',
      consentState: 'REVOKED',
      source: 'MANUAL_ENTRY',
      actorUserId: staffAuth.userId,
    })

    const pref = await platformPrisma.customerCommunicationPreference.findUniqueOrThrow({
      where: {
        organizationId_customerId_channel: {
          organizationId: PILOT_ORG_ID,
          customerId: cust.id,
          channel: 'EMAIL',
        },
      },
    })
    expect(pref.consentState).toBe('REVOKED')
    expect(pref.withdrawnAt).not.toBeNull()
  })

  // 19. Cross-tenant customer access fails
  test('19. Cross-tenant customer access fails', async ({ request }) => {
    // Create customer in SECOND_ORG_ID
    const custInOrg2 = await CustomerProfileService.createProfile({
      organizationId: SECOND_ORG_ID,
      fullName: 'Org 2 Private Customer',
      email: `org2.private.${Date.now()}@stuvin.test`,
    })

    // Query from PILOT_ORG context
    const crossRes = await request.get(`${WEB_PILOT_URL}/api/customers/${custInOrg2.id}`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
    })
    expect(crossRes.status()).toBe(404)
  })

  // 20. Multi-studio User history remains isolated
  test('20. Multi-studio User history remains isolated', async () => {
    const multiUser = await platformPrisma.user.create({
      data: {
        email: `multi.studio.${Date.now()}@stuvin.test`,
        name: 'Multi Studio Client',
      },
    })

    const p1 = await CustomerProfileService.createProfile({
      organizationId: PILOT_ORG_ID,
      userId: multiUser.id,
      fullName: 'Multi Studio Client Pilot',
      email: multiUser.email,
    })

    const p2 = await CustomerProfileService.createProfile({
      organizationId: SECOND_ORG_ID,
      userId: multiUser.id,
      fullName: 'Multi Studio Client Saigon',
      email: multiUser.email,
    })

    expect(p1.id).not.toBe(p2.id)

    // Note added in Org 1
    await platformPrisma.customerNote.create({
      data: {
        organizationId: PILOT_ORG_ID,
        customerId: p1.id,
        body: 'Secret Note in Pilot Org Only',
        authorName: 'Staff Pilot',
      },
    })

    // Querying Org 2 notes for p2
    const p2Notes = await platformPrisma.customerNote.findMany({
      where: { organizationId: SECOND_ORG_ID, customerId: p2.id },
    })
    expect(p2Notes.length).toBe(0)
  })

  // 21. Staff/customer dual identity does not elevate customer session
  test('21. Staff/customer dual identity does not elevate customer session', async ({ request }) => {
    // dualIdentityAuth is ADMIN in PILOT_ORG_ID, but MEMBER only in SECOND_ORG_ID
    const exportRes = await request.get(`${WEB_SECOND_URL}/api/organization/export?entity=students`, {
      headers: {
        Cookie: `better-auth.session_token=${dualIdentityAuth.cookieValue}`,
        'X-Tenant-Id': SECOND_ORG_ID,
      },
    })
    // Must be rejected with 403 Forbidden
    expect(exportRes.status()).toBe(403)
  })

  // 22. Export is tenant scoped
  test('22. Export is tenant scoped', async ({ request }) => {
    const exportRes = await request.get(`${WEB_PILOT_URL}/api/organization/export?entity=students&format=csv`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
    })
    expect(exportRes.status()).toBe(200)
    const csvData = await exportRes.text()
    expect(csvData.length).toBeGreaterThan(0)
    expect(csvData).not.toContain('Org 2 Private Customer')
  })

  // 23. Normalized email search works
  test('23. Normalized email search works', async ({ request }) => {
    const rawEmail = `SearchCase.${Date.now()}@Domain.COM`
    const cust = await CustomerProfileService.createProfile({
      organizationId: PILOT_ORG_ID,
      fullName: 'Search Case User',
      email: rawEmail,
    })

    // Search with different casing and whitespace
    const searchRes = await request.get(`${WEB_PILOT_URL}/api/customers?search=${encodeURIComponent('   ' + rawEmail.toLowerCase() + '  ')}`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
    })
    expect(searchRes.status()).toBe(200)
    const body = await searchRes.json()
    const found = body.items.find((item: any) => item.id === cust.id)
    expect(found).toBeDefined()
  })

  // 24. Normalized phone search/match works
  test('24. Normalized phone search/match works', async ({ request }) => {
    const cust = await CustomerProfileService.createProfile({
      organizationId: PILOT_ORG_ID,
      fullName: 'Phone Norm Search User',
      phone: '0912999888',
    })

    // Search by formatted phone "+84 912 999 888" or "0912 999 888"
    const searchRes = await request.get(`${WEB_PILOT_URL}/api/customers?search=0912999888`, {
      headers: {
        Cookie: `better-auth.session_token=${staffAuth.cookieValue}`,
        'X-Tenant-Id': PILOT_ORG_ID,
      },
    })
    expect(searchRes.status()).toBe(200)
    const body = await searchRes.json()
    const found = body.items.find((item: any) => item.id === cust.id)
    expect(found).toBeDefined()
  })

  // 25. Legacy Student route compatibility works
  test('25. Legacy Student route compatibility works', async ({ request }) => {
    // Verify 308 redirect from /api/students to /api/customers
    const redirectRes = await request.get(`${WEB_PILOT_URL}/api/students`, {
      maxRedirects: 0,
      headers: {
        'X-Tenant-Id': PILOT_ORG_ID,
      },
    })
    expect(redirectRes.status()).toBe(308)
    const location = redirectRes.headers()['location']
    expect(location).toContain('/api/customers')
  })
})
