/** Real app-role PostgreSQL, HMAC sessions, permissions and service. Only Next request headers are framework fixtures; this is not network/browser proof. */
import { afterAll, afterEach, beforeAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { prisma } from '@stuvin/db'
import { createNetworkPassFixture, networkC1Selected } from '../../../packages/organization/tests/helpers/network-pass-fixture'

const { requestContext } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks')
  return { requestContext: new AsyncLocalStorage<Headers>() }
})
vi.mock('next/headers', () => ({ headers: async () => requestContext.getStore() ?? new Headers() }))
import { GET as partnerDirectory } from '../app/api/networks/partners/route'
import { GET as list, POST as create } from '../app/api/networks/passes/route'
import { GET as getPass } from '../app/api/networks/passes/[id]/route'
import { GET as preview } from '../app/api/networks/passes/[id]/terms/route'
import { GET as agreements, POST as invite } from '../app/api/networks/passes/[id]/agreements/route'
import { POST as decide } from '../app/api/networks/passes/[id]/agreements/[agreementId]/route'
import { GET as commandStatus } from '../app/api/networks/passes/commands/[commandKey]/route'
import { POST as purchase } from '../app/api/networks/passes/[id]/purchase/route'

describe.skipIf(!networkC1Selected)('Network C1 route boundaries — allocated schema134 native fixture', () => {
  const f = createNetworkPassFixture(), { it } = f
  beforeAll(() => f.afterPending(f.setup), 30000)
  afterEach(f.drain)
  afterAll(async () => { try { await f.cleanup() } finally { await prisma.$disconnect() } }, 30000)
  function request(index: number, path: string, body?: unknown, options: { authenticated?: boolean; origin?: string; tenantIndex?: number } = {}) {
    const org = f.organizationIds[options.tenantIndex ?? index]!
    return new NextRequest(`http://localhost${path}`, { method: body === undefined ? 'GET' : 'POST',
      headers: { host: 'localhost', origin: options.origin ?? 'http://localhost', 'content-type': 'application/json',
        'x-org-id': org, 'x-org-slug': org, ...(options.authenticated === false ? {} : { cookie: f.cookie(index) }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  }
  function invoke<T>(req: NextRequest, action: () => Promise<T>) { return requestContext.run(req.headers, action) }
  async function created() {
    const input = f.createInput(), req = request(0, '/api/networks/passes', input)
    const response = await invoke(req, () => create(req)); expect(response.status).toBe(201)
    return { input, data: (await response.json()).data }
  }
  async function invited() {
    const pass = await created(), id = pass.data.passId
    const params = { params: Promise.resolve({ id }) }
    const req = request(0, `/api/networks/passes/${id}/terms?partnerOrganizationId=${f.organizationIds[1]}`)
    const response = await invoke(req, () => preview(req, params)); expect(response.status).toBe(200)
    const terms = (await response.json()).data
    const body = { commandKey: f.key(), confirmed: true, expectedVersion: 0, partnerOrganizationId: f.organizationIds[1], termsHash: terms.hash }
    const inviteReq = request(0, `/api/networks/passes/${id}/agreements`, body)
    const invitation = await invoke(inviteReq, () => invite(inviteReq, params)); expect(invitation.status).toBe(201)
    return { passId: id, ...(await invitation.json()).data }
  }
  function decisionBody(invitation: { version: number; termsHash: string }) {
    return { commandKey: f.key(), confirmed: true, operation: 'ACCEPT', expectedVersion: invitation.version, termsHash: invitation.termsHash }
  }
  it('rejects unauthenticated catalog and create requests', async () => {
    const req = request(0, '/api/networks/passes', undefined, { authenticated: false })
    expect((await invoke(req, list)).status).toBe(401)
    const post = request(0, '/api/networks/passes', f.createInput(), { authenticated: false })
    expect((await invoke(post, () => create(post))).status).toBe(401)
  })
  it('rejects cross-origin mutation before writing any pass', async () => {
    const req = request(0, '/api/networks/passes', f.createInput(), { origin: 'https://unrelated.example' })
    expect((await invoke(req, () => create(req))).status).toBe(403)
  })
  it('rejects a buyer-selected issuer and missing durable command confirmation', async () => {
    for (const input of [f.createInput({ issuerOrganizationId: f.organizationIds[1] }), f.createInput({ confirmed: false }), { name: 'STUVIN old body', price: '100000' }]) {
      const req = request(0, '/api/networks/passes', input)
      expect((await invoke(req, () => create(req))).status).toBe(400)
    }
  })
  it('creates the recorded issuer from current authority and returns a governance result with checkout disabled', async () => {
    const pass = await created(), req = request(0, `/api/networks/passes/${pass.data.passId}`)
    const response = await invoke(req, () => getPass(req, { params: Promise.resolve({ id: pass.data.passId }) }))
    expect(response.status).toBe(200)
    expect((await response.json()).data).toMatchObject({ issuerOrganizationId: f.organizationIds[0], issuerState: 'RECORDED', checkoutAvailable: false })
  })
  it('replays create responses durably and rejects a changed-price key reuse', async () => {
    const pass = await created(), req = request(0, '/api/networks/passes', pass.input)
    const replay = await invoke(req, () => create(req))
    expect(replay.status).toBe(200)
    expect((await replay.json()).data).toMatchObject({ passId: pass.data.passId, commandId: pass.data.commandId, replayed: true })
    const changed = request(0, '/api/networks/passes', { ...pass.input, price: '200000' })
    expect((await invoke(changed, () => create(changed))).status).toBe(409)
  })
  it('enforces current currency precision through the actual Web Finance callback', async () => {
    const req = request(0, '/api/networks/passes', f.createInput({ currency: 'VND', price: '1.5' }))
    expect((await invoke(req, () => create(req))).status).toBe(422)
  })
  it('does not treat a legacy ACTIVE network member as per-pass consent or reveal holder counts', async () => {
    const req = request(1, '/api/networks/passes'), response = await invoke(req, list)
    expect(response.status).toBe(200)
    expect((await response.json()).data.some((row: { id: string }) => row.id === f.legacyPassId)).toBe(false)
    const ownerReq = request(0, '/api/networks/passes'), ownerResponse = await invoke(ownerReq, list)
    const legacy = (await ownerResponse.json()).data.find((row: { id: string }) => row.id === f.legacyPassId)
    expect(legacy).toMatchObject({ issuerOrganizationId: null, issuerReviewRequired: true, checkoutAvailable: false })
    expect(legacy).not.toHaveProperty('_count'); expect(legacy).not.toHaveProperty('salePolicy')
  })
  it('rejects attempts to invite partners for an unknown legacy issuer', async () => {
    const req = request(0, `/api/networks/passes/${f.legacyPassId}/terms?partnerOrganizationId=${f.organizationIds[1]}`)
    const response = await invoke(req, () => preview(req, { params: Promise.resolve({ id: f.legacyPassId }) }))
    expect(response.status).toBe(422)
  })
  it('makes only the exact invited partner see the pass and agreement', async () => {
    const invitation = await invited()
    const partnerReq = request(1, `/api/networks/passes/${invitation.passId}/agreements`)
    const partnerResponse = await invoke(partnerReq, () => agreements(partnerReq, { params: Promise.resolve({ id: invitation.passId }) }))
    expect(partnerResponse.status).toBe(200)
    expect((await partnerResponse.json()).data.map((row: { id: string }) => row.id)).toContain(invitation.agreementId)
    const outsiderReq = request(2, `/api/networks/passes/${invitation.passId}`)
    expect((await invoke(outsiderReq, () => getPass(outsiderReq, { params: Promise.resolve({ id: invitation.passId }) }))).status).toBe(404)
  })
  it('forbids the issuer accepting on behalf of its partner', async () => {
    const invitation = await invited(), req = request(0, `/api/networks/passes/${invitation.passId}/agreements/${invitation.agreementId}`, decisionBody(invitation))
    const response = await invoke(req, () => decide(req, { params: Promise.resolve({ id: invitation.passId, agreementId: invitation.agreementId }) }))
    expect(response.status).toBe(403)
  })
  it('accepts by the current signed partner session and replays the same decision', async () => {
    const invitation = await invited(), body = decisionBody(invitation)
    const params = { params: Promise.resolve({ id: invitation.passId, agreementId: invitation.agreementId }) }
    const req = request(1, `/api/networks/passes/${invitation.passId}/agreements/${invitation.agreementId}`, body)
    const response = await invoke(req, () => decide(req, params)); expect(response.status).toBe(200)
    expect((await response.json()).data).toMatchObject({ status: 'ACCEPTED', version: 2, checkoutAvailable: false })
    const retry = request(1, req.nextUrl.pathname, body), replay = await invoke(retry, () => decide(retry, params))
    expect(replay.status).toBe(200); expect((await replay.json()).data.replayed).toBe(true)
  })
  it('returns coded conflicts for stale versions and altered terms', async () => {
    const invitation = await invited(), params = { params: Promise.resolve({ id: invitation.passId, agreementId: invitation.agreementId }) }
    for (const delta of [{ expectedVersion: 9 }, { termsHash: 'f'.repeat(64) }]) {
      const req = request(1, `/api/networks/passes/${invitation.passId}/agreements/${invitation.agreementId}`, { ...decisionBody(invitation), ...delta })
      expect((await invoke(req, () => decide(req, params))).status).toBe(409)
    }
  })
  it('binds tenant headers to the actor current membership instead of trusting a foreign org header', async () => {
    const req = request(0, '/api/networks/passes', undefined, { tenantIndex: 2 })
    expect((await invoke(req, list)).status).toBe(403)
  })
  it('rechecks disabled accounts inside the governance transaction', async () => {
    await f.owner.user.update({ where: { id: f.userIds[0]! }, data: { disabledAt: new Date() } })
    try { const req = request(0, '/api/networks/passes'); expect((await invoke(req, list)).status).toBe(401) }
    finally { await f.owner.user.update({ where: { id: f.userIds[0]! }, data: { disabledAt: null } }) }
  })
  it('returns command status only in the acting tenant and excludes session credentials', async () => {
    const pass = await created(), params = { params: Promise.resolve({ commandKey: pass.input.commandKey }) }
    const req = request(0, `/api/networks/passes/commands/${pass.input.commandKey}`)
    const response = await invoke(req, () => commandStatus(req, params)); expect(response.status).toBe(200)
    const data = (await response.json()).data; expect(data.commandId).toBe(pass.data.commandId)
    expect(data).not.toHaveProperty('sessionId'); expect(data).not.toHaveProperty('token')
    const foreign = request(1, req.nextUrl.pathname)
    expect((await invoke(foreign, () => commandStatus(foreign, params))).status).toBe(404)
  })
  it('keeps paid and zero-price purchase unavailable without revealing pass existence or creating rights', async () => {
    const before = await f.owner.customerNetworkPassHolder.count({ where: { customerId: f.customerId } })
    for (const id of [f.legacyPassId, `${f.prefix}_unknown_pass`]) {
      const req = request(0, `/api/networks/passes/${id}/purchase`, {})
      const response = await invoke(req, () => purchase(req, { params: Promise.resolve({ id }) }))
      expect(response.status).toBe(503)
      expect(await response.json()).toMatchObject({ code: 'NETWORK_PASS_CHECKOUT_UNAVAILABLE', checkoutAvailable: false })
    }
    expect(await f.owner.customerNetworkPassHolder.count({ where: { customerId: f.customerId } })).toBe(before)
    expect(await f.owner.invoice.count({ where: { organizationId: { in: f.organizationIds } } })).toBe(0)
    expect(await f.owner.payment.count({ where: { organizationId: { in: f.organizationIds } } })).toBe(0)
  })
  it('rejects tenant-foreign/inactive customer profiles before returning unavailable checkout', async () => {
    const foreign = request(1, `/api/networks/passes/${f.legacyPassId}/purchase`, { customerId: f.customerId })
    expect((await invoke(foreign, () => purchase(foreign, { params: Promise.resolve({ id: f.legacyPassId }) }))).status).toBe(404)
    await f.owner.customerProfile.update({ where: { id: f.customerId }, data: { status: 'INACTIVE' } })
    try { const req = request(0, `/api/networks/passes/${f.legacyPassId}/purchase`, {})
      expect((await invoke(req, () => purchase(req, { params: Promise.resolve({ id: f.legacyPassId }) }))).status).toBe(404) }
    finally { await f.owner.customerProfile.update({ where: { id: f.customerId }, data: { status: 'ACTIVE' } }) }
  })
  it('rejects buyer-supplied seller, amount and successful payment status without database writes', async () => {
    for (const extra of [{ sellerOrganizationId: f.organizationIds[1] }, { price: '0' }, { status: 'PAID' }]) {
      const req = request(0, `/api/networks/passes/${f.legacyPassId}/purchase`, extra)
      expect((await invoke(req, () => purchase(req, { params: Promise.resolve({ id: f.legacyPassId }) }))).status).toBe(400)
    }
  })
  it('lists partner studio identities only and returns the current authenticated catalog context', async () => {
    const req = request(0, `/api/networks/partners?q=${f.prefix}`)
    const response = await invoke(req, () => partnerDirectory(req)); expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.data.map((row: { id: string }) => row.id).sort()).toEqual(f.organizationIds.slice(1).sort())
    for (const row of body.data) expect(Object.keys(row).sort()).toEqual(['id', 'name', 'slug'])
    const catalog = request(0, '/api/networks/passes')
    expect((await (await invoke(catalog, list)).json()).context).toEqual({ organizationId: f.organizationIds[0], actorId: f.userIds[0] })
  })
  it('bounds partner searches, treats wildcards literally and excludes archived studios', async () => {
    for (const query of ['', 'a', 'a'.repeat(101)]) {
      const req = request(0, `/api/networks/partners?q=${query}`)
      expect((await invoke(req, () => partnerDirectory(req))).status).toBe(400)
    }
    const wildcard = request(0, '/api/networks/partners?q=%25%25')
    expect((await (await invoke(wildcard, () => partnerDirectory(wildcard))).json()).data).toEqual([])
    await f.owner.organization.update({ where: { id: f.organizationIds[1]! }, data: { deletedAt: new Date() } })
    try {
      const req = request(0, `/api/networks/partners?q=${f.prefix}`)
      const response = await invoke(req, () => partnerDirectory(req)); expect(response.status).toBe(200)
      expect((await response.json()).data.map((row: { id: string }) => row.id)).toEqual([f.organizationIds[2]])
    } finally { await f.owner.organization.update({ where: { id: f.organizationIds[1]! }, data: { deletedAt: null } }) }
  })
  it('does not allow an unauthenticated partner-directory lookup', async () => {
    const req = request(0, `/api/networks/partners?q=${f.prefix}`, undefined, { authenticated: false })
    expect((await invoke(req, () => partnerDirectory(req))).status).toBe(401)
  })
  it('rejects changed workspace or actor scope before recording a create command', async () => {
    const before = await f.owner.networkPassCommand.count()
    for (const [header, value] of [['x-network-pass-workspace', f.organizationIds[1]!], ['x-network-pass-actor', f.userIds[1]!]]) {
      const req = request(0, '/api/networks/passes', f.createInput()); req.headers.set(header!, value!)
      const response = await invoke(req, () => create(req)); expect(response.status).toBe(409)
      expect((await response.json()).code).toBe('NETWORK_PASS_CONTEXT_CHANGED')
    }
    expect(await f.owner.networkPassCommand.count()).toBe(before)
  })

  it('returns actual party names and slugs for an authorized agreement and its catalog issuer', async () => {
    const invitation = await invited()
    const issuer = await f.owner.organization.findUniqueOrThrow({ where: { id: f.organizationIds[0]! } })
    await f.owner.organization.update({ where: { id: issuer.id }, data: { name: 'STUVIN actual renamed issuer' } })
    try {
      const req = request(1, `/api/networks/passes/${invitation.passId}/agreements`)
      const response = await invoke(req, () => agreements(req, { params: Promise.resolve({ id: invitation.passId }) }))
      expect(response.status).toBe(200)
      const rows = (await response.json()).data
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ issuerOrganizationName: 'STUVIN actual renamed issuer', issuerOrganizationSlug: issuer.slug,
        partnerOrganizationName: 'STUVIN network C1 fixture', partnerOrganizationSlug: f.organizationIds[1] })
      const catalog = request(1, '/api/networks/passes')
      expect((await (await invoke(catalog, list)).json()).data.find((row: { id: string }) => row.id === invitation.passId))
        .toMatchObject({ issuerOrganizationName: 'STUVIN actual renamed issuer', issuerOrganizationSlug: issuer.slug })
    } finally { await f.owner.organization.update({ where: { id: issuer.id }, data: { name: issuer.name } }) }
  })

})
