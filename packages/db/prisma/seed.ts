/**
 * seed.ts — Seed Super Admin, Sample Studios, and Initial Quotas
 */
import { PrismaClient } from '../src/index.js'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  console.log('🌱 Seeding database...')

  // 1. Create Super Admin User
  const adminEmail = 'admin@stuvin.com'
  const adminPassword = 'Password123!'
  const passwordHash = await bcrypt.hash(adminPassword, 10)

  const adminUser = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      isSuperAdmin: true,
      name: 'Super Admin',
      emailVerified: true,
    },
    create: {
      email: adminEmail,
      name: 'Super Admin',
      emailVerified: true,
      isSuperAdmin: true,
      twoFactorEnabled: false, // will prompt setup-2fa on first login
    },
  })

  // Upsert credentials account for Better Auth
  await prisma.account.upsert({
    where: { id: `account_${adminUser.id}` },
    update: {
      password: passwordHash,
    },
    create: {
      id: `account_${adminUser.id}`,
      userId: adminUser.id,
      accountId: adminUser.id,
      providerId: 'credential',
      password: passwordHash,
    },
  })

  console.log(`✅ Super Admin created: ${adminEmail} / ${adminPassword}`)

  // 2. Create Sample Studios
  const studios = [
    {
      name: 'Yoga Flow Saigon',
      slug: 'yoga-flow',
      planTier: 'PRO' as const,
      ownerEmail: 'owner@yogaflow.vn',
      ownerName: 'Linh Nguyen',
    },
    {
      name: 'Pilates Pro Studio',
      slug: 'pilates-pro',
      planTier: 'STARTER' as const,
      ownerEmail: 'owner@pilatespro.vn',
      ownerName: 'Minh Tran',
    },
    {
      name: 'Zenith Fitness Club',
      slug: 'zenith-fitness',
      planTier: 'SCALE' as const,
      ownerEmail: 'owner@zenith.vn',
      ownerName: 'Hoang Vu',
    },
  ]

  for (const s of studios) {
    // Create Owner User
    const owner = await prisma.user.upsert({
      where: { email: s.ownerEmail },
      update: { name: s.ownerName },
      create: {
        email: s.ownerEmail,
        name: s.ownerName,
        emailVerified: true,
      },
    })

    await prisma.account.upsert({
      where: { id: `account_${owner.id}` },
      update: { password: passwordHash },
      create: {
        id: `account_${owner.id}`,
        userId: owner.id,
        accountId: owner.id,
        providerId: 'credential',
        password: passwordHash,
      },
    })

    // Create Organization
    const org = await prisma.organization.upsert({
      where: { slug: s.slug },
      update: { name: s.name, planTier: s.planTier },
      create: {
        name: s.name,
        slug: s.slug,
        planTier: s.planTier,
        currency: 'VND',
        locale: 'vi-VN',
        timezone: 'Asia/Ho_Chi_Minh',
      },
    })

    // Create OWNER Membership
    await prisma.membership.upsert({
      where: {
        userId_organizationId: {
          userId: owner.id,
          organizationId: org.id,
        },
      },
      update: { role: 'ADMIN' },
      create: {
        userId: owner.id,
        organizationId: org.id,
        role: 'ADMIN',
      },
    })

    // Create Platform Subscription
    const now = new Date()
    const periodEnd = new Date(now)
    periodEnd.setMonth(periodEnd.getMonth() + 1)

    await prisma.platformSubscription.upsert({
      where: { organizationId: org.id },
      update: {
        planTier: s.planTier,
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
      },
      create: {
        organizationId: org.id,
        planTier: s.planTier,
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
      },
    })

    // Create sample feature flags
    await prisma.featureFlag.upsert({
      where: {
        organizationId_key: {
          organizationId: org.id,
          key: 'ai_assistant',
        },
      },
      update: { enabled: true },
      create: {
        organizationId: org.id,
        key: 'ai_assistant',
        enabled: true,
      },
    })

    console.log(`✅ Studio created: ${s.name} (${s.slug}.stuvin.com) — Owner: ${s.ownerEmail}`)
  }

  // 3. Seed Default Plan Quotas (Canonical STUVIN Open-Core + Cloud v2.0)
  const { seedCanonicalPlanQuotas } = await import('../src/seed-plan-quotas')
  await seedCanonicalPlanQuotas(prisma)
}

main()
  .catch((e) => {
    console.error('❌ Seeding error:', e)
    process.exit(1)
  })
  .finally(() => {
    prisma.$disconnect()
  })
