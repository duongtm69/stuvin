/**
 * packages/db/src/seed.ts — Development seed script
 *
 * Seeds 2 organizations + 2 users để test subdomain isolation ngay ở local.
 * Subdomain test (không cần VPS/domain thật):
 *   http://studio1.localhost:4000  → Org: "Dance Studio One" (slug: studio1)
 *   http://studio2.localhost:4000  → Org: "Yoga Center Two"  (slug: studio2)
 *
 * Usage:
 *   pnpm --filter @stuvin/db db:seed
 *
 * Prerequisites:
 *   - docker compose -f docker-compose.local.yml up -d
 *   - pnpm --filter @stuvin/db db:migrate
 */

import { PrismaClient, type Role } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { provisionPilotStudio } from './seed-pilot-studio'
import { seedPlatformRbac } from './seed-platform-rbac'
import { seedCanonicalPlanQuotas } from './seed-plan-quotas'
import { assertDemoSeedSafe } from './demo-seed-guard'

const prisma = new PrismaClient()

export function assertSeedSafe(env: NodeJS.ProcessEnv = process.env): void {
  assertDemoSeedSafe(env)
}

async function main() {
  assertSeedSafe()

  console.log('🌱 Seeding development database...\n')

  // ----------------------------------------------------------------
  // Clean existing seed data (idempotent — safe to run multiple times)
  // ----------------------------------------------------------------
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE 
      "audit_logs_business",
      "audit_logs_security",
      "usage_counters",
      "feature_flags",
      "organizations",
      "users"
    CASCADE;
  `)

  // ----------------------------------------------------------------
  // Users
  // ----------------------------------------------------------------
  const ownerA = await prisma.user.create({
    data: {
      id: 'seed_user_owner_a',
      name: 'Nguyen Van A',
      email: 'owner@studio1.local',
      emailVerified: true,
    },
  })

  const ownerB = await prisma.user.create({
    data: {
      id: 'seed_user_owner_b',
      name: 'Tran Thi B',
      email: 'owner@studio2.local',
      emailVerified: true,
    },
  })

  const teacherA = await prisma.user.create({
    data: {
      id: 'seed_user_teacher_a',
      name: 'Le Van C (Teacher of Studio 1)',
      email: 'teacher@studio1.local',
      emailVerified: true,
    },
  })

  const defaultUserPassword = 'Password123!'
  const defaultPasswordHash = await bcrypt.hash(defaultUserPassword, 10)

  for (const u of [ownerA, ownerB, teacherA]) {
    await prisma.account.create({
      data: {
        id: `account_${u.id}`,
        userId: u.id,
        accountId: u.id,
        providerId: 'credential',
        password: defaultPasswordHash,
      },
    })
  }

  console.log('✅ Users & Credential Accounts created: owner_a, owner_b, teacher_a (Password123!)')

  // ----------------------------------------------------------------
  // Organizations (Tenants)
  // Slug = subdomain: studio1.localhost:4000, studio2.localhost:4000
  // ----------------------------------------------------------------
  const orgA = await prisma.organization.create({
    data: {
      id: 'seed_org_studio1',
      name: 'Dance Studio One',
      slug: 'studio1',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      planTier: 'FREE',
      settings: {
        brand: { primaryColor: '#6366f1', logo: null },
        business: { maxStudentsPerClass: 20 },
      },
    },
  })

  const orgB = await prisma.organization.create({
    data: {
      id: 'seed_org_studio2',
      name: 'Yoga Center Two',
      slug: 'studio2',
      timezone: 'Asia/Bangkok', // Different timezone — tests timezone isolation
      currency: 'VND',
      locale: 'vi-VN',
      planTier: 'STARTER',
      settings: {
        brand: { primaryColor: '#10b981', logo: null },
        business: { maxStudentsPerClass: 15 },
      },
    },
  })

  console.log('✅ Organizations created:')
  console.log(`   studio1 → "${orgA.name}" (id: ${orgA.id})`)
  console.log(`   studio2 → "${orgB.name}" (id: ${orgB.id})`)

  // ----------------------------------------------------------------
  // Core App Activations (pre-activate bundled apps for both orgs)
  // ----------------------------------------------------------------
  const CORE_APPS = [
    'app-classes',
    'app-appointments',
    'app-pos',
    'app-self-checkin',
  ]
  const APP_ACTIVATIONS_DATA = [orgA.id, orgB.id].flatMap((orgId) =>
    CORE_APPS.map((appId) => ({
      organizationId: orgId,
      appId,
      activatedBy: orgId === orgA.id ? 'seed_user_owner_a' : 'seed_user_owner_b',
    }))
  )
  await prisma.appActivation.createMany({ data: APP_ACTIVATIONS_DATA, skipDuplicates: true })
  console.log('✅ Core app activations seeded (classes, appointments, pos, self-checkin)')

  // ----------------------------------------------------------------
  // Memberships
  // ----------------------------------------------------------------
  await prisma.membership.createMany({
    data: [
      {
        userId: ownerA.id,
        organizationId: orgA.id,
        role: 'ADMIN',
      },
      {
        userId: teacherA.id,
        organizationId: orgA.id,
        role: 'INSTRUCTOR',
      },
      {
        userId: ownerB.id,
        organizationId: orgB.id,
        role: 'ADMIN',
      },
    ],
  })

  console.log('✅ Memberships created')

  // ----------------------------------------------------------------
  // Role → Permission mapping (Founder-Approved 4 Roles: ADMIN, OPERATOR, FRONT_DESK, INSTRUCTOR)
  // Shared global table: role_permissions
  // ----------------------------------------------------------------
  const adminPermissions: string[] = [
    '*',
    'org.admin',
    'student.read', 'student.write', 'student.delete',
    'customer.read', 'customer.write', 'customer.manage', 'customer.delete',
    'customer_document.read', 'customer_document.manage',
    'class.read', 'class.write', 'class.delete',
    'attendance.read', 'attendance.write', 'attendance.lock',
    'appointment.read', 'appointment.write', 'appointment.manage', 'appointment.delete',
    'appointment_resource.manage',
    'pos.read', 'pos.write', 'pos.manage', 'pos.refund',
    'inventory.read', 'inventory.manage',
    'gift_card.manage',
    'membership.read', 'membership.write', 'membership.delete',
    'team.read', 'team.write', 'team.manage',
    'marketing.read', 'marketing.write', 'marketing.manage',
    'community.read', 'community.write', 'community.manage',
    'media.read', 'media.write', 'media.manage',
    'inbox.read', 'inbox.reply', 'inbox.manage', 'inbox.internal_note', 'inbox.assign', 'inbox.reconcile', 'inbox.redact',
    'analytics.read', 'analytics.export',
    'payroll.view', 'payroll.process',
    'finance.read', 'finance.write', 'finance.refund',
    'org.settings.read', 'org.settings.write', 'org.settings.update',
    'org.members.manage',
    'org.apps.read', 'org.apps.manage',
    'roles.manage',
    'audit.read', 'notification.read', 'notification.write',
    'offering.read', 'offering.manage',
    'pricing.read', 'pricing.manage',
    'lead.read', 'lead.write', 'lead.manage',
    'spot.manage',
    'location.read', 'location.manage',
    'room.read', 'room.manage',
    'spot_layout.read', 'spot_layout.manage',
  ]

  const isSettings = (perm: string) =>
    perm.startsWith('org.settings') ||
    perm.startsWith('org.apps') ||
    perm.startsWith('org.members') ||
    perm.startsWith('settings.') ||
    perm === 'roles.manage' ||
    perm === 'team.manage' ||
    perm === 'appointment_resource.manage' ||
    perm === '*' ||
    perm === 'org.admin'

  // OPERATOR = ADMIN - settings.*
  const operatorPermissions = adminPermissions.filter((p) => !isSettings(p))

  const frontDeskPermissions = [
    'customer.read', 'customer.write', 'customer.manage',
    'customer_document.read', 'customer_document.manage',
    'student.read', 'student.write',
    'class.read', 'class.write',
    'attendance.read', 'attendance.write',
    'appointment.read', 'appointment.write',
    'pos.read', 'pos.write',
    'inventory.read',
    'membership.read', 'membership.write',
    'inbox.read', 'inbox.reply', 'inbox.assign',
    'lead.read', 'lead.write',
    'offering.read',
    'pricing.read',
    'location.read',
    'room.read',
    'spot_layout.read',
    'notification.read',
  ]

  const instructorPermissions = [
    'class.read',
    'appointment.read', 'appointment.write',
    'attendance.read', 'attendance.write',
    'customer.read',
    'student.read',
    'offering.read',
    'location.read',
    'room.read',
    'notification.read',
  ]

  const permissions: Array<{ role: Role; permissionKey: string }> = [
    ...adminPermissions.map((k) => ({ role: 'ADMIN' as Role, permissionKey: k })),
    ...operatorPermissions.map((k) => ({ role: 'OPERATOR' as Role, permissionKey: k })),
    ...frontDeskPermissions.map((k) => ({ role: 'FRONT_DESK' as Role, permissionKey: k })),
    ...instructorPermissions.map((k) => ({ role: 'INSTRUCTOR' as Role, permissionKey: k })),
  ]


  await prisma.rolePermission.createMany({
    data: permissions,
    skipDuplicates: true,
  })
  console.log('✅ Role permissions seeded')

  // ----------------------------------------------------------------
  // Feature Flags
  // ----------------------------------------------------------------
  await prisma.featureFlag.createMany({
    data: [
      // Studio1: AI assistant enabled (early adopter)
      { organizationId: orgA.id, key: 'ai_assistant', enabled: true, description: 'AI-powered insights' },
      { organizationId: orgA.id, key: 'advanced_reports', enabled: false, description: 'PDF/Excel export' },
      { organizationId: orgA.id, key: 'feature_offerings_enabled', enabled: true, description: 'Offerings & Pricing' },
      { organizationId: orgA.id, key: 'feature_appointments_enabled', enabled: true, description: 'Appointments & Resources' },
      { organizationId: orgA.id, key: 'feature_inbox_enabled', enabled: true, description: 'Unified Inbox' },
      { organizationId: orgA.id, key: 'feature_community_enabled', enabled: true, description: 'Community Posts & Member Feed' },
      { organizationId: orgA.id, key: 'feature_media_library_enabled', enabled: true, description: 'Media Library & On-Demand Video' },
      { organizationId: orgA.id, key: 'feature_mobile_push_enabled', enabled: true, description: 'Mobile Push Notifications' },
      { organizationId: orgA.id, key: 'feature_mobile_qr_attendance_enabled', enabled: true, description: 'Mobile QR Attendance Self Check-In' },
      // Studio2: no AI yet
      { organizationId: orgB.id, key: 'ai_assistant', enabled: false, description: 'AI-powered insights' },
      { organizationId: orgB.id, key: 'advanced_reports', enabled: false, description: 'PDF/Excel export' },
      { organizationId: orgB.id, key: 'feature_offerings_enabled', enabled: true, description: 'Offerings & Pricing' },
      { organizationId: orgB.id, key: 'feature_appointments_enabled', enabled: true, description: 'Appointments & Resources' },
      { organizationId: orgB.id, key: 'feature_inbox_enabled', enabled: true, description: 'Unified Inbox' },
      { organizationId: orgB.id, key: 'feature_community_enabled', enabled: true, description: 'Community Posts & Member Feed' },
      { organizationId: orgB.id, key: 'feature_media_library_enabled', enabled: true, description: 'Media Library & On-Demand Video' },
      { organizationId: orgB.id, key: 'feature_mobile_push_enabled', enabled: true, description: 'Mobile Push Notifications' },
      { organizationId: orgB.id, key: 'feature_mobile_qr_attendance_enabled', enabled: true, description: 'Mobile QR Attendance Self Check-In' },
    ],
    skipDuplicates: true,
  })
  console.log('✅ Feature flags seeded')

  // ----------------------------------------------------------------
  // Sample Customers (for tenant isolation testing)
  // ----------------------------------------------------------------
  await prisma.customerProfile.createMany({
    data: [
      {
        organizationId: orgA.id,
        fullName: 'Pham Thi D (Student of Studio 1)',
        phone: '0901234567',
        status: 'ACTIVE',
      },
      {
        organizationId: orgA.id,
        fullName: 'Hoang Van E (Student of Studio 1)',
        phone: '0907654321',
        status: 'ACTIVE',
      },
      {
        organizationId: orgB.id,
        fullName: 'Nguyen Thi F (Student of Studio 2)',
        phone: '0909999999',
        status: 'ACTIVE',
      },
    ],
  })
  console.log('✅ Sample customers seeded (2 in studio1, 1 in studio2)')

  // Provision Pilot Studio Vietnam as well
  await provisionPilotStudio()

  // ----------------------------------------------------------------
  // Platform Super Admin
  // ----------------------------------------------------------------
  const adminEmail = 'admin@stuvin.com'
  const adminPassword = 'Password123!'
  const passwordHash = await bcrypt.hash(adminPassword, 10)

  const adminUser = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      isSuperAdmin: true,
      name: 'Super Admin',
      emailVerified: true,
      disabledAt: null,
      disabledReason: null,
    },
    create: {
      id: 'usr_platform_super_admin',
      email: adminEmail,
      name: 'Super Admin',
      emailVerified: true,
      isSuperAdmin: true,
      twoFactorEnabled: false,
    },
  })

  await prisma.account.upsert({
    where: { id: `account_${adminUser.id}` },
    update: {
      password: passwordHash,
      providerId: 'credential',
      accountId: adminUser.id,
    },
    create: {
      id: `account_${adminUser.id}`,
      userId: adminUser.id,
      accountId: adminUser.id,
      providerId: 'credential',
      password: passwordHash,
    },
  })
  console.log(`✅ Super Admin provisioned: ${adminEmail} / ${adminPassword}`)

  // Seed Platform RBAC and canonical Plan Quotas (STUVIN v2.0)
  await seedPlatformRbac()
  await seedCanonicalPlanQuotas(prisma)

  // ----------------------------------------------------------------
  // Summary
  // ----------------------------------------------------------------
  console.log('\n📊 Seed summary:')
  console.log(`   Organizations: ${await prisma.organization.count()}`)
  console.log(`   Users:         ${await prisma.user.count()}`)
  console.log(`   Memberships:   ${await prisma.membership.count()}`)
  console.log(`   Customers:     ${await prisma.customerProfile.count()}`)
  console.log(`   Permissions:   ${await prisma.rolePermission.count()}`)
  console.log('\n🧪 Test subdomain isolation at:')
  console.log('   http://studio1.localhost:4000  → Dance Studio One (2 students)')
  console.log('   http://studio2.localhost:4000  → Yoga Center Two  (1 student)')
  console.log('\n✅ Seed complete!')
}

const isDirectRun = process.argv[1] && (process.argv[1].endsWith('seed.ts') || process.argv[1].endsWith('seed.js') || process.argv[1].includes('db:seed'))

if (isDirectRun) {
  main()
    .catch((e) => {
      console.error('❌ Seed failed:', e)
      process.exit(1)
    })
    .finally(async () => {
      await prisma.$disconnect()
    })
}
