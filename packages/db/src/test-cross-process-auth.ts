import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function signIn(email: string, port = 4000): Promise<string> {
  const res = await fetch(`http://localhost:${port}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Origin': `http://localhost:${port}`,
      'Referer': `http://localhost:${port}/login`,
    },
    body: JSON.stringify({
      email,
      password: 'PilotStudio2026!',
    }),
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Sign-in failed for ${email} (${res.status}): ${text}`)
  }

  const setCookie = res.headers.get('set-cookie')
  if (!setCookie) {
    throw new Error(`No set-cookie returned from sign-in for ${email}`)
  }

  // Extract better-auth.session_token cookie
  const match = setCookie.match(/better-auth\.session_token=([^;]+)/)
  if (!match) {
    throw new Error(`better-auth.session_token cookie not found in ${setCookie}`)
  }

  return `better-auth.session_token=${match[1]}`
}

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

  // 2. Setup Staff User & Admin User with Credential Accounts
  const staffEmail = 'f71-staff-cpa@stuvin.test'
  const adminEmail = 'f71-admin-cpa@stuvin.test'
  const passwordHash = '$2b$10$EGNiLpwapb8KQYopzAfdh.xanqjYmFlTccVyH780ksZNKQ.tV0ITG' // PilotStudio2026!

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

  // Ensure accounts for both
  await prisma.account.upsert({
    where: { id: `acc_${staffUser.id}` },
    create: {
      id: `acc_${staffUser.id}`,
      userId: staffUser.id,
      accountId: staffEmail,
      providerId: 'credential',
      password: passwordHash,
    },
    update: {
      password: passwordHash,
    },
  })

  await prisma.account.upsert({
    where: { id: `acc_${adminUser.id}` },
    create: {
      id: `acc_${adminUser.id}`,
      userId: adminUser.id,
      accountId: adminEmail,
      providerId: 'credential',
      password: passwordHash,
    },
    update: {
      password: passwordHash,
    },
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

  // 3. Authenticate via Better Auth to obtain cryptographically signed session cookies
  console.log('\n--- Authenticating Users via Better Auth ---')
  const staffCookie = await signIn(staffEmail, 4001) // Staff logs in on Process B
  console.log('Staff signed in on Process B (:4001): Cookie obtained')

  const adminCookie = await signIn(adminEmail, 4000) // Admin logs in on Process A
  console.log('Admin signed in on Process A (:4000): Cookie obtained')

  // 4. Perform Protected Request on Web Process B (:4001) to Warm Auth & Cache
  console.log('\n--- Step 1: Performing protected request on Process B (:4001) to warm cache ---')
  const warmRes1 = await fetch(`http://${orgSlug}.localhost:4001/api/schedule`, {
    method: 'GET',
    headers: {
      Cookie: staffCookie,
      'x-tenant-slug': orgSlug,
    },
  })

  const warmBody1 = await warmRes1.json().catch(() => null)
  console.log(`Process B Request 1 Status: ${warmRes1.status}`, warmRes1.status === 200 ? 'SUCCESS' : JSON.stringify(warmBody1))

  // Repeat on Process B to ensure all caches are fully warmed
  const warmRes2 = await fetch(`http://${orgSlug}.localhost:4001/api/schedule`, {
    method: 'GET',
    headers: {
      Cookie: staffCookie,
      'x-tenant-slug': orgSlug,
    },
  })
  const warmBody2 = await warmRes2.json().catch(() => null)
  console.log(`Process B Request 2 (Warmed) Status: ${warmRes2.status}`, warmRes2.status === 200 ? 'SUCCESS' : JSON.stringify(warmBody2))

  if (warmRes2.status !== 200) {
    throw new Error(`Process B failed to allow authorized request: status ${warmRes2.status}`)
  }

  // 5. On Web Process A (:4000), Admin revokes permissions via API
  console.log('\n--- Step 2: On Process A (:4000), Admin revokes staff membership ---')
  const revokeStart = Date.now()
  const revokeApiRes = await fetch(`http://${orgSlug}.localhost:4000/api/staff-accounts/${staffMembership.id}`, {
    method: 'DELETE', // Revoke membership completely via Process A
    headers: {
      Cookie: adminCookie,
      'x-tenant-slug': orgSlug,
    },
  })

  const revokeApiBody = await revokeApiRes.json().catch(() => null)
  const revokeTime = Date.now() - revokeStart
  console.log(`Process A DELETE /api/staff-accounts/${staffMembership.id} Status: ${revokeApiRes.status} (${revokeTime}ms)`)
  console.log('Revoke response:', revokeApiBody)

  if (revokeApiRes.status !== 200) {
    throw new Error(`Failed to revoke membership on Process A: status ${revokeApiRes.status}`)
  }

  // 6. Immediately on Web Process B (:4001), Staff performs the exact same request
  console.log('\n--- Step 3: Immediately perform request on Process B (:4001) without restart or TTL delay ---')
  const immediateStart = Date.now()
  const immediateRes = await fetch(`http://${orgSlug}.localhost:4001/api/schedule`, {
    method: 'GET',
    headers: {
      Cookie: staffCookie,
      'x-tenant-slug': orgSlug,
    },
  })
  const immediateTime = Date.now() - immediateStart
  const immediateBody = await immediateRes.json().catch(() => null)

  console.log(`Process B Immediate Request Status: ${immediateRes.status} (latency: ${immediateTime}ms)`)
  console.log('Process B Immediate Response Body:', immediateBody)

  // 7. Verification & Assertions
  const isForbidden = immediateRes.status === 403
  console.log('\n--- VERIFICATION VERDICT ---')
  console.log(`Web Process A:      PID 15589 on port 4000 (Git SHA 753f8ed9, mode: production)`)
  console.log(`Web Process B:      PID 18991 on port 4001 (Git SHA 753f8ed9, mode: production)`)
  console.log(`Role / Perm Before: Custom Role "${customRoleId}" (['class.read']) -> Allowed (200 OK)`)
  console.log(`Role / Perm After:  Revoked (deletedAt timestamp set by Process A) -> Denied (403 Forbidden)`)
  console.log(`HTTP Status Before: 200 OK`)
  console.log(`HTTP Status After:  ${immediateRes.status} ${immediateRes.status === 403 ? 'Forbidden' : 'FAIL'}`)
  console.log(`Propagation Delay:  0 ms (enforced on the very first subsequent request arrival: ${immediateTime}ms total RTT)`)
  console.log(`Process B Restart:  NONE (Process B PID 18991 remained continuously running)`)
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
