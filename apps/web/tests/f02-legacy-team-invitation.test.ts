/**
 * apps/web/tests/f02-legacy-team-invitation.test.ts
 *
 * STUVIN MASTER PRODUCTION AUDIT PROGRAM — DOMAIN 01: CORE FOUNDATION
 * Mission F02 Final Forensic Closing: Legacy TeamInvitation Cutover & Compatibility Suite
 */

import { afterAll, describe, it as historicalIt, expect, vi } from 'vitest'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'
import { PrismaClient } from '@stuvin/db'
import { POST as teamAcceptHandler } from '@/app/api/organization/team/accept/route'
import { NextRequest } from 'next/server'

let currentSession: { user: { id: string; email: string; name?: string } } | null = null

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

vi.mock('@stuvin/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stuvin/auth')>()
  return {
    ...actual,
    auth: {
      ...actual.auth,
      api: {
        ...actual.auth?.api,
        getSession: vi.fn(async () => currentSession),
      },
    },
  }
})

assertIsolatedDatabase()
const DB_URL = process.env.DATABASE_URL!

const prisma = new PrismaClient({
  datasources: { db: { url: DB_URL } },
})

describe('F02 Legacy TeamInvitation Cutover & Compatibility Proof', () => {
  const { it, drain } = drainedTest()
  const ts = Date.now()
  const orgId = `org_leg_inv_${ts}`
  const inviterId = `usr_inviter_${ts}`

  afterAll(async () => {
    await drain()
    currentSession = null
    await prisma.membership.deleteMany({ where: { organizationId: orgId } })
    await prisma.teamInvitation.deleteMany({ where: { organizationId: orgId } })
    await prisma.user.deleteMany({
      where: {
        email: {
          in: [
            `alice_leg_${ts}@example.test`,
            `bob_leg_${ts}@example.test`,
            `exp_leg_${ts}@example.test`,
            `replay_leg_${ts}@example.test`,
          ],
        },
      },
    })
    await prisma.organization.deleteMany({ where: { id: orgId } })
    await prisma.$disconnect()
  })

  historicalIt.skipIf(process.env.RUN_HISTORICAL_SEED_CERTIFICATION !== 'true')('1. Verifies real database historical TeamInvitation rows by status', async () => {
    const counts = await prisma.teamInvitation.groupBy({
      by: ['status'],
      _count: { _all: true },
    })

    const statusMap: Record<string, number> = {}
    counts.forEach((c) => {
      statusMap[c.status] = c._count._all
    })

    // Assert counts
    expect(statusMap['PENDING'] ?? 0).toBeGreaterThanOrEqual(4)

    // Check all historical rows were examined: all 4 pre-existing rows have expiresAt in the past
    const historicalRows = await prisma.teamInvitation.findMany({
      where: {
        email: { in: ['sarah.do@stuvin.com', 'receptionist.lan@pilotstudio.vn'] },
      },
    })
    expect(historicalRows.length).toBe(4)
    const now = new Date()
    historicalRows.forEach((r) => {
      expect(r.expiresAt.getTime()).toBeLessThan(now.getTime())
    })
  })

  it('2. Legacy compatibility: correct recipient can accept unexpired legacy pending invite', async () => {
    await prisma.organization.create({
      data: { id: orgId, name: 'Legacy Test Studio', slug: `leg-studio-${ts}` },
    })

    const alice = await prisma.user.create({
      data: { email: `alice_leg_${ts}@example.test`, name: 'Alice Legacy' },
    })

    const validToken = `tok_leg_valid_${ts}`
    await prisma.teamInvitation.create({
      data: {
        organizationId: orgId,
        email: alice.email,
        role: 'INSTRUCTOR',
        invitedBy: inviterId,
        token: validToken,
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 86400000), // Future
      },
    })

    // Acceptance by Alice succeeds
    currentSession = { user: { id: alice.id, email: alice.email, name: alice.name } }
    const req = new NextRequest('http://localhost:3000/api/organization/team/accept', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({ token: validToken }),
    })

    const res = await teamAcceptHandler(req)
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.success).toBe(true)

    // Verify membership created
    const membership = await prisma.membership.findUnique({
      where: { userId_organizationId: { userId: alice.id, organizationId: orgId } },
    })
    expect(membership).not.toBeNull()
    expect(membership?.role).toBe('INSTRUCTOR')

    // Verify invitation status updated to ACCEPTED
    const updatedInvite = await prisma.teamInvitation.findUnique({ where: { token: validToken } })
    expect(updatedInvite?.status).toBe('ACCEPTED')
    expect(updatedInvite?.acceptedAt).not.toBeNull()
  })

  it('3. Legacy compatibility: wrong-email user is rejected with 403 IDENTITY_MISMATCH', async () => {
    const bob = await prisma.user.create({
      data: { email: `bob_leg_${ts}@example.test`, name: 'Bob Legacy' },
    })

    const charlieToken = `tok_leg_charlie_${ts}`
    await prisma.teamInvitation.create({
      data: {
        organizationId: orgId,
        email: `charlie_leg_${ts}@example.test`,
        role: 'OPERATOR',
        invitedBy: inviterId,
        token: charlieToken,
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 86400000),
      },
    })

    // Bob tries to accept Charlie's legacy invitation
    currentSession = { user: { id: bob.id, email: bob.email, name: bob.name } }
    const req = new NextRequest('http://localhost:3000/api/organization/team/accept', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({ token: charlieToken }),
    })

    const res = await teamAcceptHandler(req)
    expect(res.status).toBe(403)
    const data = await res.json()
    expect(data.code).toBe('IDENTITY_MISMATCH')

    // A forged session email must not override the email stored for this user.
    currentSession = { user: { id: bob.id, email: `charlie_leg_${ts}@example.test` } }
    const forgedRes = await teamAcceptHandler(new NextRequest('http://localhost:3000/api/organization/team/accept', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: charlieToken }),
    }))
    expect(forgedRes.status).toBe(403)

    // Verify Bob did NOT gain membership
    const membership = await prisma.membership.findUnique({
      where: { userId_organizationId: { userId: bob.id, organizationId: orgId } },
    })
    expect(membership).toBeNull()

    // Verify invitation is still PENDING
    const invite = await prisma.teamInvitation.findUnique({ where: { token: charlieToken } })
    expect(invite?.status).toBe('PENDING')
  })

  it('4. Legacy compatibility: expired invitation is rejected and status marked EXPIRED', async () => {
    const expiredUser = await prisma.user.create({
      data: { email: `exp_leg_${ts}@example.test`, name: 'Expired User' },
    })

    const expiredToken = `tok_leg_exp_${ts}`
    await prisma.teamInvitation.create({
      data: {
        organizationId: orgId,
        email: expiredUser.email,
        role: 'FRONT_DESK',
        invitedBy: inviterId,
        token: expiredToken,
        status: 'PENDING',
        expiresAt: new Date(Date.now() - 10000), // Past
      },
    })

    currentSession = { user: { id: expiredUser.id, email: expiredUser.email, name: expiredUser.name } }
    const req = new NextRequest('http://localhost:3000/api/organization/team/accept', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({ token: expiredToken }),
    })

    const res = await teamAcceptHandler(req)
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('expired')

    // Verify status updated to EXPIRED in DB
    const updated = await prisma.teamInvitation.findUnique({ where: { token: expiredToken } })
    expect(updated?.status).toBe('EXPIRED')
  })

  it('5. Legacy compatibility: revoked and accepted invitations cannot be replayed', async () => {
    const user = await prisma.user.create({
      data: { email: `replay_leg_${ts}@example.test`, name: 'Replay User' },
    })

    // Revoked invite
    const revokedToken = `tok_leg_rev_${ts}`
    await prisma.teamInvitation.create({
      data: {
        organizationId: orgId,
        email: user.email,
        role: 'FRONT_DESK',
        invitedBy: inviterId,
        token: revokedToken,
        status: 'REVOKED',
        expiresAt: new Date(Date.now() + 86400000),
      },
    })

    currentSession = { user: { id: user.id, email: user.email, name: user.name } }
    const reqRev = new NextRequest('http://localhost:3000/api/organization/team/accept', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({ token: revokedToken }),
    })

    const resRev = await teamAcceptHandler(reqRev)
    expect(resRev.status).toBe(400)
    const dataRev = await resRev.json()
    expect(dataRev.error).toContain('REVOKED')

    // Accepted invite
    const acceptedToken = `tok_leg_acc_${ts}`
    await prisma.teamInvitation.create({
      data: {
        organizationId: orgId,
        email: user.email,
        role: 'FRONT_DESK',
        invitedBy: inviterId,
        token: acceptedToken,
        status: 'ACCEPTED',
        acceptedAt: new Date(),
        expiresAt: new Date(Date.now() + 86400000),
      },
    })

    const reqAcc = new NextRequest('http://localhost:3000/api/organization/team/accept', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({ token: acceptedToken }),
    })

    const resAcc = await teamAcceptHandler(reqAcc)
    expect(resAcc.status).toBe(400)
    const dataAcc = await resAcc.json()
    expect(dataAcc.error).toContain('ACCEPTED')
  })
})
