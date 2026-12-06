import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    return [admin, app].every((url) =>
      ['127.0.0.1', 'localhost'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    ) && admin.pathname === app.pathname && app.username === 'stuvin_app'
  } catch {
    return false
  }
})()

let currentOrganizationId = ''
let allowed = true
vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(async () => ({ organizationId: currentOrganizationId })),
}))
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@stuvin/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'spotfiller_config_actor' } })) } },
  checkPermission: vi.fn(async () => allowed),
}))

import { GET, POST } from '../app/api/marketing/spotfiller/route'
import { POST as scan } from '../app/api/marketing/spotfiller/scan/route'

describe.skipIf(!isolatedDatabase)('Spotfiller configuration with real PostgreSQL', () => {
  const admin = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const nonce = `${process.pid}_${Date.now()}`
  const orgId = `spotfiller_config_${nonce}`
  const code = `CODE${Date.now().toString(36).toUpperCase()}`

  beforeAll(async () => {
    currentOrganizationId = orgId
    await admin.organization.create({ data: { id: orgId, slug: orgId, name: 'Spotfiller Config' } })
    await admin.discount.create({ data: {
      organizationId: orgId, code, type: 'PERCENTAGE', value: 25,
      isActive: true, eligibleCustomerIds: [], eligibleOfferingIds: [], eligibleLocationIds: [],
    } })
  }, 30_000)

  afterAll(async () => {
    await admin.discount.deleteMany({ where: { organizationId: orgId } })
    await admin.organization.deleteMany({ where: { id: orgId } })
    await admin.$disconnect()
  }, 30_000)

  function save(discountCode: string, discountPercent = 25) {
    return POST(new NextRequest('http://localhost/api/marketing/spotfiller', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ threshold: 40, hoursBefore: 3, discountPercent, discountCode }),
    }))
  }

  it('rejects reading configuration without marketing.read', async () => {
    allowed = false
    try { expect((await GET()).status).toBe(403) } finally { allowed = true }
  })

  it('rejects an absent code or wrong percentage instead of promising a fake offer', async () => {
    expect((await save('MISSING')).status).toBe(400)
    expect((await save(code, 30)).status).toBe(400)
    const org = await admin.organization.findUniqueOrThrow({ where: { id: orgId } })
    expect((org.settings as { spotfiller?: unknown } | null)?.spotfiller).toBeUndefined()
  })

  it('persists and reads the verified code through tenant context', async () => {
    const response = await save(code)
    expect(response.status).toBe(200)
    const saved = await response.json()
    expect(saved.data.discountCode).toBe(code)
    const read = await GET()
    expect(read.status).toBe(200)
    expect((await read.json()).data.discountCode).toBe(code)
  })

  it('scans using saved configuration and reports zero when no sessions exist', async () => {
    const response = await scan(new NextRequest('http://localhost/api/marketing/spotfiller/scan', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ discountCode: 'FORGED', discountPercent: 90 }),
    }))
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result.data.scannedSessionsCount).toBe(0)
    expect(result.data.totalNotified).toBe(0)
  })
})
