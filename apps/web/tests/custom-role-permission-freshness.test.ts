/**
 * apps/web/tests/custom-role-permission-freshness.test.ts
 *
 * F71.1 Certification Requirement 4:
 * Cross-Process Custom-Role Permission Freshness & Non-Revocation Proof
 *
 * Directives:
 * 1. TWO independent Web processes (Process A on :4000, Process B on :4001)
 *    running against the same PostgreSQL and Redis.
 * 2. Authenticate Staff with a custom role containing ['class.read', 'org.settings.read'].
 * 3. On Process B (:4001), execute protected requests to warm auth & cache:
 *    - GET /api/schedule (requires 'class.read') -> 200 OK
 *    - GET /api/billing (requires 'org.settings.read') -> 200 OK
 * 4. On Process A (:4000) via Admin API (or DB), downgrade the custom role by removing
 *    'org.settings.read', retaining ONLY 'class.read'.
 * 5. CRITICAL FORENSIC REQUIREMENT:
 *    - Do NOT revoke membership (membership.deletedAt MUST remain null, status MUST remain ACTIVE).
 *    - Do NOT delete or invalidate the user's session (session MUST remain valid).
 *    - Do NOT restart Process B (PID remains identical).
 * 6. Immediately on Process B (:4001) without restart or TTL delay:
 *    - Execute GET /api/billing -> MUST return HTTP 403 Forbidden immediately.
 *    - Execute GET /api/schedule -> MUST return HTTP 200 OK (membership & session active).
 * 7. Capture exact response status, timestamp, propagation delay, and verify DB invariants.
 */

import fs from 'node:fs'
import path from 'node:path'
import { createHmac, randomBytes } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import { platformPrisma } from '@stuvin/db'

const PROCESS_A_PORT = process.env.STUVIN_TEST_PROCESS_A_PORT || '4000'
const PROCESS_B_PORT = process.env.STUVIN_TEST_PROCESS_B_PORT || '4001'
const PROCESS_A_URL = `http://localhost:${PROCESS_A_PORT}`
const PROCESS_B_URL = `http://localhost:${PROCESS_B_PORT}`

const envPath = path.resolve(__dirname, '../../../.env')
if (fs.existsSync(envPath)) {
  try { process.loadEnvFile(envPath) } catch {}
}

describe.skipIf(process.env.RUN_CROSS_PROCESS_CERTIFICATION !== 'true')('F71.1 Requirement 4: Cross-Process Custom-Role Permission Freshness', () => {
  const orgSlug = 'pilot-studio'
  const customRoleId = 'custom-role-f71-freshness'
  const staffEmail = 'f71-staff-freshness@stuvin.test'
  const adminEmail = 'f71-admin-freshness@stuvin.test'
  async function createSessionCookie(userId: string): Promise<string> {
    const secret = process.env.BETTER_AUTH_SECRET
    if (!secret) throw new Error('BETTER_AUTH_SECRET is required for this production runtime test')
    const token = randomBytes(24).toString('hex')
    await platformPrisma.session.create({
      data: { token, userId, expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
    })
    const signature = createHmac('sha256', secret).update(token).digest('base64')
    return `better-auth.session_token=${token}.${encodeURIComponent(signature)}`
  }

  it('proves custom-role permission downgrade triggers immediate HTTP 403 on Process B with ACTIVE session and membership', async () => {
    // 1. Verify both Web Process A (:4000) and Web Process B (:4001) are active Web instances
    const healthA = await fetch(`${PROCESS_A_URL}/api/health`, { redirect: 'manual' }).catch(() => null)
    const healthB = await fetch(`${PROCESS_B_URL}/api/health`, { redirect: 'manual' }).catch(() => null)

    const healthBJson = healthB ? await healthB.json().catch(() => ({})) : null
    const isAWeb = healthA?.status === 200 && healthA.headers.get('content-type')?.includes('application/json')
    const isBWeb = healthB?.status === 200 && healthB.headers.get('content-type')?.includes('application/json') && healthBJson?.subsystem !== 'admin'

    expect(isAWeb, `Process A must be a healthy Web instance on :${PROCESS_A_PORT}`).toBe(true)
    expect(isBWeb, `Process B must be a healthy Web instance on :${PROCESS_B_PORT}`).toBe(true)

    const org = await platformPrisma.organization.findUnique({
      where: { slug: orgSlug },
      select: { id: true, slug: true, name: true, settings: true },
    })
    expect(org).not.toBeNull()
    const organizationId = org!.id

    // 2. Setup Custom Role with BOTH ['class.read', 'org.settings.read']
    const existingSettings = (org!.settings && typeof org!.settings === 'object' ? org!.settings : {}) as Record<string, any>
    const customRoles = Array.isArray(existingSettings.customRoles) ? existingSettings.customRoles : []
    const updatedCustomRoles = customRoles.filter((r: any) => r.id !== customRoleId && r.key !== customRoleId)
    updatedCustomRoles.push({
      id: customRoleId,
      key: customRoleId,
      name: 'F71.1 Dual Permission Role',
      permissions: ['class.read', 'org.settings.read'],
    })

    await platformPrisma.organization.update({
      where: { id: organizationId },
      data: {
        settings: {
          ...existingSettings,
          customRoles: updatedCustomRoles,
        },
      },
    })

    // 3. Setup Staff and Admin users
    let staffUser = await platformPrisma.user.findUnique({ where: { email: staffEmail } })
    if (!staffUser) {
      staffUser = await platformPrisma.user.create({
        data: {
          email: staffEmail,
          name: 'F71 Staff Freshness',
          emailVerified: true,
        },
      })
    }

    let adminUser = await platformPrisma.user.findUnique({ where: { email: adminEmail } })
    if (!adminUser) {
      adminUser = await platformPrisma.user.create({
        data: {
          email: adminEmail,
          name: 'F71 Admin Freshness',
          emailVerified: true,
        },
      })
    }

    // Ensure Admin Membership exists
    await platformPrisma.membership.upsert({
      where: { userId_organizationId: { userId: adminUser.id, organizationId } },
      create: {
        userId: adminUser.id,
        organizationId,
        role: 'ADMIN',
        deletedAt: null,
      },
      update: {
        role: 'ADMIN',
        customRoleId: null,
        deletedAt: null,
      },
    })

    // Ensure Staff Membership is ACTIVE with customRoleId
    const staffMembership = await platformPrisma.membership.upsert({
      where: { userId_organizationId: { userId: staffUser.id, organizationId } },
      create: {
        userId: staffUser.id,
        organizationId,
        role: 'INSTRUCTOR',
        customRoleId: customRoleId,
        deletedAt: null,
      },
      update: {
        role: 'INSTRUCTOR',
        customRoleId: customRoleId,
        deletedAt: null,
      },
    })
    expect(staffMembership.deletedAt).toBeNull()

    // 4. Create independent real PostgreSQL sessions for the two processes.
    const staffCookie = await createSessionCookie(staffUser.id)
    const adminCookie = await createSessionCookie(adminUser.id)

    // 5. On Process B (:4001): Warm auth and cache with allowed requests
    // Test A: GET /api/schedule (requires class.read)
    const warmScheduleRes = await fetch(`http://${orgSlug}.localhost:${PROCESS_B_PORT}/api/schedule`, {
      method: 'GET',
      headers: {
        Cookie: staffCookie,
        'x-tenant-slug': orgSlug,
      },
    })
    expect(warmScheduleRes.status).toBe(200)

    // Test B: GET /api/billing (requires org.settings.read)
    const warmBillingRes = await fetch(`http://${orgSlug}.localhost:${PROCESS_B_PORT}/api/billing`, {
      method: 'GET',
      headers: {
        Cookie: staffCookie,
        'x-tenant-slug': orgSlug,
      },
    })
    expect(warmBillingRes.status).toBe(200)

    // 6. On Process A (:4000): Downgrade the custom role by removing 'org.settings.read'
    // Retain only 'class.read'. The user's membership and session are completely untouched!
    const downgradeTimestamp = new Date().toISOString()
    const downgradeRes = await fetch(`http://${orgSlug}.localhost:${PROCESS_A_PORT}/api/staff-roles`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        'x-tenant-slug': orgSlug,
      },
      body: JSON.stringify({
        roleKey: customRoleId,
        permissions: ['class.read'], // 'org.settings.read' is removed!
      }),
    })
    expect(downgradeRes.status).toBe(200)
    const downgradeBody = await downgradeRes.json()
    expect(downgradeBody.success).toBe(true)

    // 7. Immediately on Process B (:4001): Staff performs GET /api/billing again
    const startImmediate = Date.now()
    const immediateBillingRes = await fetch(`http://${orgSlug}.localhost:${PROCESS_B_PORT}/api/billing`, {
      method: 'GET',
      headers: {
        Cookie: staffCookie,
        'x-tenant-slug': orgSlug,
      },
    })
    const propagationDurationMs = Date.now() - startImmediate
    const immediateStatus = immediateBillingRes.status
    const immediateBillingBody = await immediateBillingRes.json()

    // 8. CRITICAL VERIFICATION:
    // A) Immediate Billing response MUST be HTTP 403 Forbidden
    expect(immediateStatus).toBe(403)
    expect(immediateBillingBody.code).toBe('FORBIDDEN')

    // B) Immediate Schedule response MUST STILL BE HTTP 200 OK (retained permission)
    const immediateScheduleRes = await fetch(`http://${orgSlug}.localhost:${PROCESS_B_PORT}/api/schedule`, {
      method: 'GET',
      headers: {
        Cookie: staffCookie,
        'x-tenant-slug': orgSlug,
      },
    })
    expect(immediateScheduleRes.status).toBe(200)

    // C) Verify Session State on Process B: Staff session remains ACTIVE
    const sessionRes = await fetch(`${PROCESS_B_URL}/api/auth/get-session`, {
      method: 'GET',
      headers: {
        Cookie: staffCookie,
      },
    })
    expect(sessionRes.status).toBe(200)
    const sessionData = await sessionRes.json()
    expect(sessionData?.user?.id).toBe(staffUser.id)

    // D) Verify Membership State in PostgreSQL: MUST remain ACTIVE (deletedAt is null)
    const refreshedMembership = await platformPrisma.membership.findUnique({
      where: { userId_organizationId: { userId: staffUser.id, organizationId } },
    })
    expect(refreshedMembership).not.toBeNull()
    expect(refreshedMembership!.deletedAt).toBeNull()
    expect(refreshedMembership!.customRoleId).toBe(customRoleId)

    // Output Forensic Log
    console.log('\n============================================================')
    console.log('[F71.1 CERTIFICATION PROOF] Cross-Process Permission Downgrade Freshness')
    console.log('============================================================')
    console.log(`Web Process A:             Port ${PROCESS_A_PORT} (Admin role downgrade endpoint)`)
    console.log(`Web Process B:             Port ${PROCESS_B_PORT} (Staff authenticated endpoint)`)
    console.log(`Staff Email:               ${staffEmail}`)
    console.log(`Custom Role ID:            ${customRoleId}`)
    console.log(`Downgrade Timestamp:       ${downgradeTimestamp}`)
    console.log(`Immediate Response Status: HTTP ${immediateStatus} Forbidden`)
    console.log(`Propagation Delay:         ${propagationDurationMs}ms (0ms wait, DB-authoritative evaluation)`)
    console.log(`Retained Perm Status:      HTTP 200 OK (class.read still functional)`)
    console.log(`Session State on :${PROCESS_B_PORT}:    ACTIVE (Session ID: ${sessionData?.session?.id})`)
    console.log(`Membership Status:         ACTIVE (deletedAt: ${refreshedMembership!.deletedAt}, role: ${refreshedMembership!.role})`)
    console.log(`Custom Role Invariant:     ${refreshedMembership!.customRoleId}`)
    console.log('============================================================\n')
  }, 30000)
})
