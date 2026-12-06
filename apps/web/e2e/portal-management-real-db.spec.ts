import { test, expect } from '@playwright/test'
import { createHmac, randomUUID } from 'node:crypto'
import { platformPrisma } from '@stuvin/db'

const port = process.env.STUVIN_TEST_SERVER_PORT || '4100'
const baseURL = `http://pilot-studio.localhost:${port}`
const organizationId = 'org_pilot_studio'

test('Portal settings persist and real metrics render for the studio', async ({ browser, request }) => {
  test.setTimeout(120_000)
  test.skip(
    !process.env.DATABASE_URL?.includes('stuvin_web_gate_'),
    'Requires an isolated stuvin_web_gate_* PostgreSQL clone',
  )

  const id = randomUUID()
  const email = `portal-management-${id}@stuvin.test`
  const user = await platformPrisma.user.create({
    data: { email, name: 'Portal Management Test', emailVerified: true },
  })
  const token = `portal_management_${id}`
  await platformPrisma.membership.create({
    data: { userId: user.id, organizationId, role: 'ADMIN' },
  })
  await platformPrisma.session.create({
    data: { token, userId: user.id, expiresAt: new Date(Date.now() + 3_600_000) },
  })
  const originalFlag = await platformPrisma.featureFlag.findUnique({
    where: { organizationId_key: { organizationId, key: 'feature_customer_portal_enabled' } },
    select: { enabled: true },
  })
  await platformPrisma.featureFlag.upsert({
    where: { organizationId_key: { organizationId, key: 'feature_customer_portal_enabled' } },
    create: { organizationId, key: 'feature_customer_portal_enabled', enabled: true },
    update: { enabled: true },
  })
  const signature = createHmac('sha256', process.env.BETTER_AUTH_SECRET || 'local_dev_secret_replace_in_production')
    .update(token).digest('base64')
  const cookie = `${token}.${encodeURIComponent(signature)}`
  const authHeaders = { Cookie: `better-auth.session_token=${cookie}` }
  const originalSettings = await platformPrisma.organization.findUniqueOrThrow({
    where: { id: organizationId }, select: { settings: true },
  })

  try {
    const before = await request.get(`${baseURL}/api/portal/management`, { headers: authHeaders })
    expect(before.status()).toBe(200)
    const beforeData = (await before.json()).data
    expect(beforeData.name).toBeTruthy()
    expect(beforeData.enabled).toBe(true)
    expect(beforeData.metrics.activeCustomers).toBeGreaterThanOrEqual(0)
    const forbidden = await request.get(`http://saigon-yoga.localhost:${port}/api/portal/management`, { headers: authHeaders })
    expect(forbidden.status()).toBe(403)

    const integrations = await request.get(`${baseURL}/api/apps/integrations`, { headers: authHeaders })
    expect(integrations.status()).toBe(200)

    const welcomeMessage = `Welcome to STUVIN Portal ${id}`
    const save = await request.patch(`${baseURL}/api/portal/management`, {
      headers: authHeaders,
      data: { welcomeMessage, primaryColor: '#126A53' },
    })
    expect(save.status()).toBe(200)

    const branding = await request.get(`${baseURL}/api/portal/branding`)
    expect(branding.status()).toBe(200)
    expect(await branding.json()).toMatchObject({ welcomeMessage, primaryColor: '#126A53' })

    const context = await browser.newContext({ baseURL })
    await context.addCookies([{ name: 'better-auth.session_token', value: cookie, domain: 'pilot-studio.localhost', path: '/' }])
    const page = await context.newPage()
    await page.goto('/portal')
    await expect(page.locator('textarea')).toHaveValue(welcomeMessage, { timeout: 60_000 })
    await expect(page.getByText(`${baseURL}/customer/feed`)).toBeVisible()
    await expect(page.getByText('ONLINE', { exact: true })).toHaveCount(0)
    await context.close()
  } finally {
    await platformPrisma.organization.update({
      where: { id: organizationId }, data: { settings: originalSettings.settings as object },
    })
    if (originalFlag) {
      await platformPrisma.featureFlag.update({
        where: { organizationId_key: { organizationId, key: 'feature_customer_portal_enabled' } },
        data: { enabled: originalFlag.enabled },
      })
    } else {
      await platformPrisma.featureFlag.deleteMany({
        where: { organizationId, key: 'feature_customer_portal_enabled' },
      })
    }
    await platformPrisma.session.deleteMany({ where: { userId: user.id } })
    await platformPrisma.membership.deleteMany({ where: { userId: user.id } })
    await platformPrisma.user.delete({ where: { id: user.id } })
  }
})
