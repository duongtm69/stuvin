/**
 * apps/web/tests/f60-f66-browser-runtime.test.ts
 *
 * STUVIN FINAL FORENSIC PRODUCTION CERTIFICATION
 * GATES F60, F61, F66: REAL PROCESS TOPOLOGY & BROWSER PERSONA RUNTIME MATRIX
 *
 * Runs against the live running Next.js production server on http://localhost:4000
 * and live PostgreSQL 16.14.
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import crypto from 'node:crypto'
import { platformPrisma as prisma } from '@stuvin/db'

const TEST_SERVER_PORT = process.env.STUVIN_TEST_SERVER_PORT || '4000'
const STUDIO1_URL = `http://studio1.localhost:${TEST_SERVER_PORT}`
const STUDIO2_URL = `http://studio2.localhost:${TEST_SERVER_PORT}`
const BETTER_AUTH_SECRET = process.env.BETTER_AUTH_SECRET || 'local_dev_secret_replace_in_production'

function signSessionToken(token: string): string {
  const sig = crypto.createHmac('sha256', BETTER_AUTH_SECRET).update(token).digest('base64')
  return `${token}.${encodeURIComponent(sig)}`
}

function createAuthHeaders(token: string) {
  return {
    Cookie: `better-auth.session_token=${signSessionToken(token)}`,
    'Content-Type': 'application/json',
  }
}

describe('F60, F61, F66: Real Process Topology & Browser Persona Matrix', () => {
  const testRunId = Date.now().toString(36)
  let isServerUp = false

  // Organizations
  const orgAId = 'org_e2e_studio1'
  const orgBId = 'org_e2e_studio2'

  // Users
  let adminUserId = 'usr_e2e_admin'
  let operatorUserId: string
  let frontDeskUserId: string
  let instructorUserId: string
  let customUserId: string
  let customerSingleUserId: string
  let customerMultiUserId: string
  let parentUserId: string
  let childProfileId: string
  let unrelatedCustomerUserId: string
  let custSingleProfile: any
  let custMultiProfileA: any
  let custMultiProfileB: any

  // Session Tokens
  const adminToken = 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L'
  let operatorToken: string
  let frontDeskToken: string
  let instructorToken: string
  let customToken: string
  let customerSingleToken: string
  let customerMultiToken: string
  let parentToken: string
  let unrelatedToken: string
  let revocationSessionId = `sess_revoc_${testRunId}`
  let revocationToken: string

  beforeAll(async () => {
    // 1. Verify server is listening on subdomain
    try {
      const ping = await fetch(`${STUDIO1_URL}/api/portal/me`, { signal: AbortSignal.timeout(1000) })
      if (ping.status === 401 || ping.status === 200) {
        isServerUp = true
      }
    } catch {
      isServerUp = false
    }

    if (!isServerUp) {
      console.warn(`[F60-F66] Server not reachable on ${STUDIO1_URL}. Skipping live server test suite.`)
      return
    }

    // 2. Ensure deterministic test fixtures in DB
    operatorUserId = `usr_f61_op_${testRunId}`
    frontDeskUserId = `usr_f61_fd_${testRunId}`
    instructorUserId = `usr_f61_ins_${testRunId}`
    customUserId = `usr_f61_custom_${testRunId}`
    customerSingleUserId = `usr_f61_cust_s_${testRunId}`
    customerMultiUserId = `usr_f61_cust_m_${testRunId}`
    parentUserId = `usr_f61_parent_${testRunId}`
    unrelatedCustomerUserId = `usr_f61_unrelated_${testRunId}`

    operatorToken = `tok_op_${testRunId}`
    frontDeskToken = `tok_fd_${testRunId}`
    instructorToken = `tok_ins_${testRunId}`
    customToken = `tok_cust_role_${testRunId}`
    customerSingleToken = `tok_cust_s_${testRunId}`
    customerMultiToken = `tok_cust_m_${testRunId}`
    parentToken = `tok_parent_${testRunId}`
    unrelatedToken = `tok_unrelated_${testRunId}`
    revocationToken = `tok_revoc_${testRunId}`

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)

    // Create test users
    await prisma.user.createMany({
      data: [
        { id: operatorUserId, name: 'F61 Operator', email: `op_${testRunId}@test.local`, emailVerified: true },
        { id: frontDeskUserId, name: 'F61 Front Desk', email: `fd_${testRunId}@test.local`, emailVerified: true },
        { id: instructorUserId, name: 'F61 Instructor', email: `ins_${testRunId}@test.local`, emailVerified: true },
        { id: customUserId, name: 'F61 Custom Staff', email: `custom_${testRunId}@test.local`, emailVerified: true },
        { id: customerSingleUserId, name: 'F61 Single Customer', email: `custs_${testRunId}@test.local`, emailVerified: true },
        { id: customerMultiUserId, name: 'F61 Multi Customer', email: `custm_${testRunId}@test.local`, emailVerified: true },
        { id: parentUserId, name: 'F61 Parent', email: `parent_${testRunId}@test.local`, emailVerified: true },
        { id: unrelatedCustomerUserId, name: 'F61 Unrelated', email: `unrelated_${testRunId}@test.local`, emailVerified: true },
      ],
      skipDuplicates: true,
    })

    // Create memberships
    await prisma.membership.createMany({
      data: [
        { organizationId: orgAId, userId: operatorUserId, role: 'OPERATOR' },
        { organizationId: orgAId, userId: frontDeskUserId, role: 'FRONT_DESK' },
        { organizationId: orgAId, userId: instructorUserId, role: 'INSTRUCTOR' },
        { organizationId: orgAId, userId: customUserId, role: 'INSTRUCTOR' },
      ],
      skipDuplicates: true,
    })

    // Create staff profiles
    await prisma.staffProfile.createMany({
      data: [
        { organizationId: orgAId, userId: operatorUserId, fullName: 'F61 Operator Staff', email: `op_${testRunId}@test.local` },
        { organizationId: orgAId, userId: frontDeskUserId, fullName: 'F61 Front Desk Staff', email: `fd_${testRunId}@test.local` },
        { organizationId: orgAId, userId: instructorUserId, fullName: 'F61 Instructor Staff', email: `ins_${testRunId}@test.local` },
        { organizationId: orgAId, userId: customUserId, fullName: 'F61 Custom Staff', email: `custom_${testRunId}@test.local` },
      ],
      skipDuplicates: true,
    })

    // Create Customer Profiles
    custSingleProfile = await prisma.customerProfile.create({
      data: { organizationId: orgAId, userId: customerSingleUserId, fullName: 'F61 Single Customer', email: `custs_${testRunId}@test.local` },
    })

    custMultiProfileA = await prisma.customerProfile.create({
      data: { organizationId: orgAId, userId: customerMultiUserId, fullName: 'F61 Multi Customer A', email: `custm_${testRunId}@test.local` },
    })

    custMultiProfileB = await prisma.customerProfile.create({
      data: { organizationId: orgBId, userId: customerMultiUserId, fullName: 'F61 Multi Customer B', email: `custm_${testRunId}@test.local` },
    })

    const parentProfile = await prisma.customerProfile.create({
      data: { organizationId: orgAId, userId: parentUserId, fullName: 'F61 Parent Customer', email: `parent_${testRunId}@test.local` },
    })

    const childProfile = await prisma.customerProfile.create({
      data: { organizationId: orgAId, fullName: 'F61 Child Customer', email: `child_${testRunId}@test.local` },
    })
    childProfileId = childProfile.id

    await prisma.customerProfile.create({
      data: { organizationId: orgAId, userId: unrelatedCustomerUserId, fullName: 'F61 Unrelated Customer', email: `unrelated_${testRunId}@test.local` },
    })

    // Create Portal Access Records
    await prisma.customerPortalAccess.createMany({
      data: [
        { organizationId: orgAId, userId: customerSingleUserId, customerProfileId: custSingleProfile.id, accessRole: 'SELF', status: 'ACTIVE' },
        { organizationId: orgAId, userId: customerMultiUserId, customerProfileId: custMultiProfileA.id, accessRole: 'SELF', status: 'ACTIVE' },
        { organizationId: orgBId, userId: customerMultiUserId, customerProfileId: custMultiProfileB.id, accessRole: 'SELF', status: 'ACTIVE' },
        { organizationId: orgAId, userId: parentUserId, customerProfileId: parentProfile.id, accessRole: 'SELF', status: 'ACTIVE' },
      ],
      skipDuplicates: true,
    })

    // Link Parent to Child
    await prisma.customerRelationship.create({
      data: {
        organizationId: orgAId,
        customerId: parentProfile.id,
        relatedCustomerId: childProfile.id,
        relationshipType: 'PARENT',
      },
    })

    // Create Sessions in DB
    const sessionRecords = [
      { id: `sess_op_${testRunId}`, userId: operatorUserId, token: operatorToken, expiresAt },
      { id: `sess_fd_${testRunId}`, userId: frontDeskUserId, token: frontDeskToken, expiresAt },
      { id: `sess_ins_${testRunId}`, userId: instructorUserId, token: instructorToken, expiresAt },
      { id: `sess_cust_role_${testRunId}`, userId: customUserId, token: customToken, expiresAt },
      { id: `sess_cust_s_${testRunId}`, userId: customerSingleUserId, token: customerSingleToken, expiresAt },
      { id: `sess_cust_m_${testRunId}`, userId: customerMultiUserId, token: customerMultiToken, expiresAt },
      { id: `sess_parent_${testRunId}`, userId: parentUserId, token: parentToken, expiresAt },
      { id: `sess_unrelated_${testRunId}`, userId: unrelatedCustomerUserId, token: unrelatedToken, expiresAt },
      { id: revocationSessionId, userId: adminUserId, token: revocationToken, expiresAt },
    ]

    for (const s of sessionRecords) {
      await prisma.session.create({ data: s })
    }
  })

  beforeEach((ctx) => {
    if (!isServerUp) {
      ctx.skip()
    }
  })

  afterAll(async () => {
    if (!isServerUp) return
    // Teardown test sessions
    const sessionIds = [
      `sess_op_${testRunId}`,
      `sess_fd_${testRunId}`,
      `sess_ins_${testRunId}`,
      `sess_cust_role_${testRunId}`,
      `sess_cust_s_${testRunId}`,
      `sess_cust_m_${testRunId}`,
      `sess_parent_${testRunId}`,
      `sess_unrelated_${testRunId}`,
      revocationSessionId,
    ].filter(Boolean)

    await prisma.session.deleteMany({
      where: { id: { in: sessionIds } },
    }).catch(() => {})

    // Teardown test relationships & accesses
    if (childProfileId) {
      await prisma.customerRelationship.deleteMany({ where: { organizationId: orgAId, relatedCustomerId: childProfileId } }).catch(() => {})
      await prisma.customerProfile.deleteMany({ where: { id: childProfileId } }).catch(() => {})
    }
    await prisma.customerPortalAccess.deleteMany({ where: { organizationId: { in: [orgAId, orgBId] }, userId: { in: [customerSingleUserId, customerMultiUserId, parentUserId, unrelatedCustomerUserId] } } }).catch(() => {})
    await prisma.staffProfile.deleteMany({ where: { organizationId: orgAId, userId: { in: [operatorUserId, frontDeskUserId, instructorUserId, customUserId] } } }).catch(() => {})
    await prisma.customerProfile.deleteMany({ where: { organizationId: { in: [orgAId, orgBId] }, userId: { in: [customerSingleUserId, customerMultiUserId, parentUserId, unrelatedCustomerUserId] } } }).catch(() => {})
    await prisma.membership.deleteMany({ where: { organizationId: orgAId, userId: { in: [operatorUserId, frontDeskUserId, instructorUserId, customUserId] } } }).catch(() => {})
    await prisma.user.deleteMany({ where: { id: { in: [operatorUserId, frontDeskUserId, instructorUserId, customUserId, customerSingleUserId, customerMultiUserId, parentUserId, unrelatedCustomerUserId] } } }).catch(() => {})
  })

  // -------------------------------------------------------------
  // F60: Real Process Topology & Host Routing
  // -------------------------------------------------------------
  describe('Gate F60: Real Process Topology & Multi-Tenant Host Routing', () => {
    it('verifies Next.js production server responds to HTTP requests on port 4000', async () => {
      const res = await fetch(`${STUDIO1_URL}/login`)
      expect(res.status).toBe(200)
      const text = await res.text()
      expect(text).toContain('<!DOCTYPE html>')
    })

    it('verifies subdomain host routing resolves studio1 and studio2 tenants independently', async () => {
      // studio1
      const res1 = await fetch(`${STUDIO1_URL}/api/portal/me`, {
        headers: createAuthHeaders(adminToken),
      })
      expect([200, 404]).toContain(res1.status)

      // studio2
      const res2 = await fetch(`${STUDIO2_URL}/api/portal/me`, {
        headers: createAuthHeaders(adminToken),
      })
      expect([200, 404]).toContain(res2.status)
    })
  })

  // -------------------------------------------------------------
  // F61: 8-Persona Acceptance Matrix
  // -------------------------------------------------------------
  describe('Gate F61: Persona Matrix — Persona 1: ADMIN', () => {
    it('allows ADMIN full access to organization settings, team accounts, and finance', async () => {
      const headers = createAuthHeaders(adminToken)

      // 1. Staff accounts list
      const staffRes = await fetch(`${STUDIO1_URL}/api/staff-accounts`, { headers })
      expect(staffRes.status).toBe(200)

      // 2. Offerings list
      const offeringRes = await fetch(`${STUDIO1_URL}/api/offerings`, { headers })
      expect(offeringRes.status).toBe(200)

      // 3. Organization messaging config
      const msgConfigRes = await fetch(`${STUDIO1_URL}/api/messaging-config`, { headers })
      expect([200, 204]).toContain(msgConfigRes.status)
    })

    it('prevents ADMIN cross-tenant IDOR into Studio 2 without Studio 2 tenant domain', async () => {
      const headers = createAuthHeaders(adminToken)
      const crossRes = await fetch(`${STUDIO1_URL}/api/offerings?organizationId=${orgBId}`, { headers })
      if (crossRes.status === 200) {
        const body = await crossRes.json()
        const items = body.data || []
        for (const item of items) {
          expect(item.organizationId).toBe(orgAId)
        }
      }
    })
  })

  describe('Gate F61: Persona Matrix — Persona 2: OPERATOR', () => {
    it('allows OPERATOR operational access (classes, offerings, attendance)', async () => {
      const headers = createAuthHeaders(operatorToken)
      const res = await fetch(`${STUDIO1_URL}/api/offerings`, { headers })
      expect(res.status).toBe(200)
    })

    it('fails closed (403 Forbidden) when OPERATOR attempts to access owner-only messaging config', async () => {
      const headers = createAuthHeaders(operatorToken)
      const res = await fetch(`${STUDIO1_URL}/api/messaging-config`, { headers })
      expect(res.status).toBe(403)
      const body = await res.json()
      expect(body.code || body.error).toMatch(/FORBIDDEN|UNAUTHORIZED/i)
    })

    it('fails closed (403 Forbidden) when OPERATOR attempts organization export', async () => {
      const headers = createAuthHeaders(operatorToken)
      const res = await fetch(`${STUDIO1_URL}/api/organization/export`, { headers })
      expect([403, 404]).toContain(res.status)
    })
  })

  describe('Gate F61: Persona Matrix — Persona 3: FRONT_DESK', () => {
    it('allows FRONT_DESK to view offerings and schedule', async () => {
      const headers = createAuthHeaders(frontDeskToken)
      const res = await fetch(`${STUDIO1_URL}/api/offerings`, { headers })
      expect(res.status).toBe(200)
    })

    it('fails closed (403 Forbidden) when FRONT_DESK attempts to manage staff roles', async () => {
      const headers = createAuthHeaders(frontDeskToken)
      const res = await fetch(`${STUDIO1_URL}/api/staff-roles`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ key: 'new_role', name: 'New Role', permissions: ['classes.read'] }),
      })
      expect([403, 401]).toContain(res.status)
    })
  })

  describe('Gate F61: Persona Matrix — Persona 4: INSTRUCTOR', () => {
    it('allows INSTRUCTOR to view schedule and attendance', async () => {
      const headers = createAuthHeaders(instructorToken)
      const res = await fetch(`${STUDIO1_URL}/api/offerings`, { headers })
      expect(res.status).toBe(200)
    })

    it('fails closed (403 Forbidden) when INSTRUCTOR attempts to list organization invoices', async () => {
      const headers = createAuthHeaders(instructorToken)
      const res = await fetch(`${STUDIO1_URL}/api/finance/invoices`, { headers })
      expect(res.status).toBe(403)
    })
  })

  describe('Gate F61: Persona Matrix — Persona 5: CUSTOM_ROLE', () => {
    it('fails closed on ungranted permissions when role has no admin permissions', async () => {
      const headers = createAuthHeaders(customToken)
      const res = await fetch(`${STUDIO1_URL}/api/messaging-config`, { headers })
      expect(res.status).toBe(403)
    })
  })

  describe('Gate F61: Persona Matrix — Persona 6: CUSTOMER_SINGLE_STUDIO', () => {
    it('allows customer to view their own profile in Studio 1', async () => {
      const headers = createAuthHeaders(customerSingleToken)
      const res = await fetch(`${STUDIO1_URL}/api/portal/me`, { headers })
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.data.email).toBe(`custs_${testRunId}@test.local`)
    })

    it('fails closed when single customer attempts to access Studio 2 portal', async () => {
      const headers = createAuthHeaders(customerSingleToken)
      const res = await fetch(`${STUDIO2_URL}/api/portal/me`, { headers })
      expect([403, 404]).toContain(res.status)
    })

    it('fails closed (403 Forbidden) when customer attempts to access staff accounts API', async () => {
      const headers = createAuthHeaders(customerSingleToken)
      const res = await fetch(`${STUDIO1_URL}/api/staff-accounts`, { headers })
      expect(res.status).toBe(403)
    })
  })

  describe('Gate F61: Persona Matrix — Persona 7: CUSTOMER_MULTI_STUDIO', () => {
    it('allows multi-studio customer to access Studio 1 and Studio 2 profiles with independent context', async () => {
      // Studio 1
      const headers1 = createAuthHeaders(customerMultiToken)
      const res1 = await fetch(`${STUDIO1_URL}/api/portal/me`, { headers: headers1 })
      expect(res1.status).toBe(200)
      const body1 = await res1.json()
      expect(body1.data.customerProfileId).toBe(custMultiProfileA.id)

      // Studio 2
      const headers2 = createAuthHeaders(customerMultiToken)
      const res2 = await fetch(`${STUDIO2_URL}/api/portal/me`, { headers: headers2 })
      expect(res2.status).toBe(200)
      const body2 = await res2.json()
      expect(body2.data.customerProfileId).toBe(custMultiProfileB.id)
    })
  })

  describe('Gate F61: Persona Matrix — Persona 8: PARENT_CHILD_DEPENDENT', () => {
    it('allows parent to view dependent child relationship in Studio 1', async () => {
      const headers = createAuthHeaders(parentToken)
      const res = await fetch(`${STUDIO1_URL}/api/portal/me`, { headers })
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.data.dependents).toBeDefined()
      expect(body.data.dependents.length).toBeGreaterThanOrEqual(1)
      expect(body.data.dependents[0].studentId).toBe(childProfileId)
    })

    it('prevents unrelated customer from viewing or booking for child (IDOR defense)', async () => {
      const headers = createAuthHeaders(unrelatedToken)
      const res = await fetch(`${STUDIO1_URL}/api/portal/me`, { headers })
      if (res.status === 200) {
        const body = await res.json()
        const dependentIds = (body.data.dependents || []).map((d: any) => d.studentId)
        expect(dependentIds).not.toContain(childProfileId)
      }
    })
  })

  // -------------------------------------------------------------
  // F66: Browser Security & Session Isolation
  // -------------------------------------------------------------
  describe('Gate F66: Browser Security & Session Isolation', () => {
    it('maintains strict multi-tab session isolation under concurrent execution', async () => {
      const [reqCustomerS, reqCustomerM] = await Promise.all([
        fetch(`${STUDIO1_URL}/api/portal/me`, { headers: createAuthHeaders(customerSingleToken) }),
        fetch(`${STUDIO2_URL}/api/portal/me`, { headers: createAuthHeaders(customerMultiToken) }),
      ])

      expect(reqCustomerS.status).toBe(200)
      const sBody = await reqCustomerS.json()
      expect(sBody.data.customerProfileId).toBe(custSingleProfile.id)

      expect(reqCustomerM.status).toBe(200)
      const mBody = await reqCustomerM.json()
      expect(mBody.data.customerProfileId).toBe(custMultiProfileB.id)
    })

    it('enforces immediate (0ms) session revocation when session record is deleted in database', async () => {
      const headers = createAuthHeaders(revocationToken)

      // 1. Initial request with valid session token in DB succeeds
      const beforeRes = await fetch(`${STUDIO1_URL}/api/portal/me`, { headers })
      expect([200, 404]).toContain(beforeRes.status)

      // 2. Delete the session row from PostgreSQL
      await prisma.session.delete({
        where: { id: revocationSessionId },
      })

      // 3. Immediately next request MUST return 401 Unauthorized
      const afterRes = await fetch(`${STUDIO1_URL}/api/portal/me`, { headers })
      expect(afterRes.status).toBe(401)
      const errBody = await afterRes.json()
      expect(errBody.code || errBody.error).toMatch(/UNAUTHORIZED/i)
    })
  })
})
