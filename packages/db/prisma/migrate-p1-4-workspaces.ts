/**
 * migrate-p1-4-workspaces.ts — Backfill & Migration Script for STUVIN P1.4 Unified Identity
 */
import { PrismaClient } from '../src/index'
import bcrypt from 'bcryptjs'

type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MANAGER' | 'STAFF' | 'INSTRUCTOR' | 'CUSTOMER'

const prisma = new PrismaClient()

async function main() {
  console.log('🔄 [P1.4 Migration] Backfilling Workspaces and UserWorkspaces...')

  // 1. Create STUDIO Workspaces for all existing Organizations
  const orgs = await prisma.organization.findMany({
    where: { deletedAt: null },
  })

  console.log(`Found ${orgs.length} organizations to migrate.`)

  for (const org of orgs) {
    await prisma.workspace.upsert({
      where: { id: `ws_${org.id}` },
      update: {
        name: org.name,
        slug: org.slug,
        organizationId: org.id,
        type: 'STUDIO',
      },
      create: {
        id: `ws_${org.id}`,
        type: 'STUDIO',
        name: org.name,
        slug: org.slug,
        organizationId: org.id,
      },
    })
  }

  // 2. Backfill UserWorkspaces from Memberships
  const memberships = await prisma.membership.findMany({
    where: { deletedAt: null },
  })

  const existingWorkspaces = new Set(
    (await prisma.workspace.findMany({ select: { id: true } })).map((w) => w.id)
  )

  for (const m of memberships) {
    const wsId = `ws_${m.organizationId}`
    if (!existingWorkspaces.has(wsId)) continue

    let wsRole: WorkspaceRole = 'STAFF'
    if (m.role === 'ADMIN' || (m.role as any) === 'OWNER') wsRole = 'ADMIN'
    else if (m.role === 'INSTRUCTOR' || (m.role as any) === 'TEACHER') wsRole = 'INSTRUCTOR'
    else if (m.role === 'FRONT_DESK' || (m.role as any) === 'RECEPTIONIST') wsRole = 'STAFF'
    else if (m.role === 'OPERATOR') wsRole = 'MANAGER'
    else if ((m.role as any) === 'STUDENT_GUARDIAN') wsRole = 'CUSTOMER'

    await prisma.userWorkspace.upsert({
      where: {
        userId_workspaceId_role: {
          userId: m.userId,
          workspaceId: wsId,
          role: wsRole,
        },
      },
      update: {
        status: 'ACTIVE',
      },
      create: {
        userId: m.userId,
        workspaceId: wsId,
        role: wsRole,
        status: 'ACTIVE',
      },
    })
  }

  // 3. Backfill UserWorkspaces from CustomerProfiles
  const customerProfiles = await prisma.customerProfile.findMany({
    where: { deletedAt: null },
  })

  console.log(`Found ${customerProfiles.length} customer profiles to convert.`)

  for (const cp of customerProfiles) {
    const wsId = `ws_${cp.organizationId}`
    if (!existingWorkspaces.has(wsId)) continue

    let userId = cp.userId
    if (!userId && cp.email) {
      const user = await prisma.user.findUnique({ where: { email: cp.email } })
      if (user) userId = user.id
    }

    if (userId) {
      await prisma.userWorkspace.upsert({
        where: {
          userId_workspaceId_role: {
            userId,
            workspaceId: wsId,
            role: 'CUSTOMER',
          },
        },
        update: {
          status: 'ACTIVE',
        },
        create: {
          userId,
          workspaceId: wsId,
          role: 'CUSTOMER',
          status: 'ACTIVE',
        },
      })
    }
  }

  // 4. Create Multi-Role Demonstration Accounts
  const passwordHash = await bcrypt.hash('Password123!', 10)

  // Example multi-context user: duong@stuvin.com
  const multiUser = await prisma.user.upsert({
    where: { email: 'duong@stuvin.com' },
    update: { name: 'Dương Trịnh (Multi-Role Lead)', emailVerified: true },
    create: { email: 'duong@stuvin.com', name: 'Dương Trịnh (Multi-Role Lead)', emailVerified: true },
  })

  await prisma.account.upsert({
    where: { id: `account_${multiUser.id}` },
    update: { password: passwordHash },
    create: { id: `account_${multiUser.id}`, userId: multiUser.id, accountId: multiUser.id, providerId: 'credential', password: passwordHash },
  })

  // Create a 2nd studio to test multi-studio workspace switcher
  const org2 = await prisma.organization.upsert({
    where: { id: 'org_saigon_yoga' },
    update: { name: 'Saigon Yoga Flow Center' },
    create: {
      id: 'org_saigon_yoga',
      name: 'Saigon Yoga Flow Center',
      slug: 'saigon-yoga-flow',
      planTier: 'PRO',
    },
  })

  await prisma.workspace.upsert({
    where: { id: `ws_${org2.id}` },
    update: { name: org2.name, slug: org2.slug, organizationId: org2.id, type: 'STUDIO' },
    create: { id: `ws_${org2.id}`, type: 'STUDIO', name: org2.name, slug: org2.slug, organizationId: org2.id },
  })

  // Find pilot studio org
  const pilotOrg = await prisma.organization.findFirst({
    where: { slug: 'pilot-studio' },
  })
  const pilotWsId = pilotOrg ? `ws_${pilotOrg.id}` : 'ws_org_pilot_studio_01'

  // Ensure pilot studio workspace exists
  if (pilotOrg) {
    await prisma.workspace.upsert({
      where: { id: pilotWsId },
      update: { name: pilotOrg.name, slug: pilotOrg.slug, organizationId: pilotOrg.id, type: 'STUDIO' },
      create: { id: pilotWsId, type: 'STUDIO', name: pilotOrg.name, slug: pilotOrg.slug, organizationId: pilotOrg.id },
    })
  }

  // Assign duong@stuvin.com to:
  // 1. OWNER in pilot-studio
  await prisma.userWorkspace.upsert({
    where: {
      userId_workspaceId_role: {
        userId: multiUser.id,
        workspaceId: pilotWsId,
        role: 'OWNER',
      },
    },
    update: { status: 'ACTIVE' },
    create: {
      userId: multiUser.id,
      workspaceId: pilotWsId,
      role: 'OWNER',
      status: 'ACTIVE',
    },
  })

  // 2. INSTRUCTOR in pilot-studio
  await prisma.userWorkspace.upsert({
    where: {
      userId_workspaceId_role: {
        userId: multiUser.id,
        workspaceId: pilotWsId,
        role: 'INSTRUCTOR',
      },
    },
    update: { status: 'ACTIVE' },
    create: {
      userId: multiUser.id,
      workspaceId: pilotWsId,
      role: 'INSTRUCTOR',
      status: 'ACTIVE',
    },
  })

  // 3. CUSTOMER in saigon-yoga-flow
  await prisma.userWorkspace.upsert({
    where: {
      userId_workspaceId_role: {
        userId: multiUser.id,
        workspaceId: `ws_${org2.id}`,
        role: 'CUSTOMER',
      },
    },
    update: { status: 'ACTIVE' },
    create: {
      userId: multiUser.id,
      workspaceId: `ws_${org2.id}`,
      role: 'CUSTOMER',
      status: 'ACTIVE',
    },
  })

  // Also give founder@stuvin.com a CUSTOMER workspace so the founder can toggle between Studio Admin and Customer View!
  const founderUser = await prisma.user.findUnique({ where: { email: 'founder@stuvin.com' } })
  if (founderUser) {
    await prisma.userWorkspace.upsert({
      where: {
        userId_workspaceId_role: {
          userId: founderUser.id,
          workspaceId: pilotWsId,
          role: 'OWNER',
        },
      },
      update: { status: 'ACTIVE' },
      create: {
        userId: founderUser.id,
        workspaceId: pilotWsId,
        role: 'OWNER',
        status: 'ACTIVE',
      },
    })

    await prisma.userWorkspace.upsert({
      where: {
        userId_workspaceId_role: {
          userId: founderUser.id,
          workspaceId: pilotWsId,
          role: 'CUSTOMER',
        },
      },
      update: { status: 'ACTIVE' },
      create: {
        userId: founderUser.id,
        workspaceId: pilotWsId,
        role: 'CUSTOMER',
        status: 'ACTIVE',
      },
    })
  }

  console.log('✅ [P1.4 Migration] Complete! All Workspaces and UserWorkspaces successfully backfilled.')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
