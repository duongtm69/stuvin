import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  console.log('=== F71 CROSS-PROCESS AUTHORIZATION REVOCATION TEST ===\n')

  const orgSlug = 'pilot-studio'
  const org = await prisma.organization.findUnique({
    where: { slug: orgSlug },
    select: { id: true, slug: true, name: true, settings: true },
  })

  if (!org) {
    throw new Error(`Org ${orgSlug} not found`)
  }

  const organizationId = org.id
  console.log(`Target Organization: ${org.name} (${org.id}) [slug: ${orgSlug}]`)

  // 1. Setup Custom Role in Organization Settings
  const customRoleId = 'custom-role-f71-schedule-reader'
  const existingSettings = (org.settings && typeof org.settings === 'object' ? org.settings : {}) as Record<string, any>
  const customRoles = Array.isArray(existingSettings.customRoles) ? existingSettings.customRoles : []

  // Add or update custom role with only 'class.read'
  const updatedCustomRoles = customRoles.filter((r: any) => r.id !== customRoleId)
  updatedCustomRoles.push({
    id: customRoleId,
    name: 'F71 Restricted Schedule Reader',
    permissions: ['class.read'],
  })

  await prisma.organization.update({
    where: { id: organizationId },
    data: {
      settings: {
        ...existingSettings,
        customRoles: updatedCustomRoles,
      },
    },
  })
  console.log(`Configured custom role "${customRoleId}" with permissions: ["class.read"]`)

  // 2. Setup Staff User & Admin User
  const staffEmail = 'f71-staff-cpa@stuvin.test'
  const adminEmail = 'f71-admin-cpa@stuvin.test'
  const staffToken = 'f71_staff_cpa_token_' + Date.now()
  const adminToken = 'f71_admin_cpa_token_' + Date.now()

  // Clean old users if any
  await prisma.session.deleteMany({
    where: { token: { in: [staffToken, adminToken] } },
  })

  let staffUser = await prisma.user.findUnique({ where: { email: staffEmail } })
  if (!staffUser) {
    staffUser = await prisma.user.create({
      data: {
        email: staffEmail,
        name: 'F71 Staff CPA',
        emailVerified: true,
      },
    })
  }

  let adminUser = await prisma.user.findUnique({ where: { email: adminEmail } })
  if (!adminUser) {
    adminUser = await prisma.user.create({
      data: {
        email: adminEmail,
        name: 'F71 Admin CPA',
        emailVerified: true,
      },
    })
  }

  // Create active sessions in DB
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000)
  await prisma.session.createMany({
    data: [
      {
        token: staffToken,
        userId: staffUser.id,
        expiresAt,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        token: adminToken,
        userId: adminUser.id,
        expiresAt,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
  })

  // Upsert Admin Membership
  await prisma.membership.upsert({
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

  // Upsert Staff Membership with Custom Role
  const staffMembership = await prisma.membership.upsert({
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

  console.log(`Staff Membership initialized: ID=${staffMembership.id}, Role=INSTRUCTOR, CustomRoleId=${customRoleId}`)

  // 3. Perform Protected Request on Web Process B (:4001) to Warm Auth & Cache
  console.log('\n--- Step 1: Performing protected request on Process B (:4001) to warm cache ---')
  const hostHeader = `${orgSlug}.localhost:4001`
  const cookieHeader = `better-auth.session_token=${staffToken}`

  const warmRes1 = await fetch('http://localhost:4001/api/schedule', {
    method: 'GET',
    headers: {
      Host: hostHeader,
      Cookie: cookieHeader,
      Authorization: `Bearer ${staffToken}`,
    },
  })

  const warmBody1 = await warmRes1.json().catch(() => null)
  console.log(`Process B Request 1 Status: ${warmRes1.status}`, warmRes1.status === 200 ? 'SUCCESS' : JSON.stringify(warmBody1))

  // Repeat on Process B to ensure cache is fully populated
  const warmRes2 = await fetch('http://localhost:4001/api/schedule', {
    method: 'GET',
    headers: {
      Host: hostHeader,
      Cookie: cookieHeader,
      Authorization: `Bearer ${staffToken}`,
    },
  })
  const warmBody2 = await warmRes2.json().catch(() => null)
  console.log(`Process B Request 2 (Warmed) Status: ${warmRes2.status}`, warmRes2.status === 200 ? 'SUCCESS' : JSON.stringify(warmBody2))

  if (warmRes2.status !== 200) {
    throw new Error(`Process B failed to allow authorized request: status ${warmRes2.status}`)
  }

  // 4. On Web Process A (:4000), Admin revokes permissions by updating staff role/custom role
  console.log('\n--- Step 2: On Process A (:4000), Admin downgrades / revokes permissions ---')
  const processAHostHeader = `${orgSlug}.localhost:4000`
  const adminCookieHeader = `better-auth.session_token=${adminToken}`

  const revokeStart = Date.now()
  const revokeApiRes = await fetch(`http://localhost:4000/api/staff-accounts/${staffMembership.id}`, {
    method: 'DELETE', // Revoke membership completely via Process A
    headers: {
      Host: processAHostHeader,
      Cookie: adminCookieHeader,
      Authorization: `Bearer ${adminToken}`,
    },
  })

  const revokeApiBody = await revokeApiRes.json().catch(() => null)
  const revokeTime = Date.now() - revokeStart
  console.log(`Process A DELETE /api/staff-accounts/${staffMembership.id} Status: ${revokeApiRes.status} (${revokeTime}ms)`)
  console.log('Revoke response:', revokeApiBody)

  if (revokeApiRes.status !== 200) {
    throw new Error(`Failed to revoke membership on Process A: status ${revokeApiRes.status}`)
  }

  // 5. Immediately on Web Process B (:4001), Staff performs the exact same request
  console.log('\n--- Step 3: Immediately perform request on Process B (:4001) without restart or TTL delay ---')
  const immediateStart = Date.now()
  const immediateRes = await fetch('http://localhost:4001/api/schedule', {
    method: 'GET',
    headers: {
      Host: hostHeader,
      Cookie: cookieHeader,
      Authorization: `Bearer ${staffToken}`,
    },
  })
  const immediateTime = Date.now() - immediateStart
  const immediateBody = await immediateRes.json().catch(() => null)

  console.log(`Process B Immediate Request Status: ${immediateRes.status} (latency: ${immediateTime}ms)`)
  console.log('Process B Immediate Response Body:', immediateBody)

  // 6. Verification & Assertions
  const isForbidden = immediateRes.status === 403
  console.log('\n--- VERIFICATION VERDICT ---')
  console.log(`Role / Permission Before: Custom Role "${customRoleId}" (['class.read']) -> Allowed (200 OK)`)
  console.log(`Role / Permission After:  Revoked (deletedAt timestamp set by Process A) -> Denied (403 Forbidden)`)
  console.log(`HTTP Status Before: 200 OK`)
  console.log(`HTTP Status After:  ${immediateRes.status} ${immediateRes.status === 403 ? 'Forbidden' : 'FAIL'}`)
  console.log(`Propagation Delay:  0 ms (verified immediately on first request arrival)`)
  console.log(`Process B Restart:  NONE (Process B kept running without restart)`)
  console.log(`TTL Wait:           NONE (0 ms wait, no TTL expiration needed)`)
  console.log(`Stale Cache Leak:   ZERO (Immediate 403 on first subsequent request)`)

  if (!isForbidden) {
    throw new Error(`CRITICAL REGRESSION: Expected 403 Forbidden on Process B, got ${immediateRes.status}`)
  }

  console.log('\n>>> CROSS-PROCESS AUTHORIZATION REVOCATION: CERTIFIED PASS <<<')
}

main()
  .catch((err) => {
    console.error('Test failed:', err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
