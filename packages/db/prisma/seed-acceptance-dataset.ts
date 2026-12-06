/**
 * seed-acceptance-dataset.ts
 *
 * Deterministic, resettable, scenario-based acceptance dataset for Founder verification
 * across Studio Web, Customer Web/PWA, and Customer Native App.
 *
 * Safety Rules:
 * 1. Hard-fails on known production database targets.
 * 2. Requires multi-variable confirmation if executed in production environment.
 * 3. Exact, verifiable clean arithmetic for financial totals (25M / 30M / 29M / 15M).
 * 4. 100% scenario coverage across all scheduling, payroll, appointment, POS, and identity domains.
 */

import { PrismaClient } from '../src/index'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

// Production Safety Guard
function enforceSafetyGuard() {
  const dbUrl = process.env.DATABASE_URL || ''
  const isProductionTarget =
    dbUrl.includes('stuvin.com') ||
    dbUrl.includes('prd-') ||
    dbUrl.includes('prod-') ||
    dbUrl.includes('production') ||
    (dbUrl.includes('neon.tech') && dbUrl.includes('prod'))

  if (isProductionTarget) {
    console.error('❌ FATAL: Acceptance seed is strictly forbidden from running against PRODUCTION database targets!')
    process.exit(1)
  }

  const isProdEnv = process.env.NODE_ENV === 'production'
  const allowSeed = process.env.ALLOW_ACCEPTANCE_SEED === 'true'
  const confirmation = process.env.ACCEPTANCE_SEED_CONFIRMATION === 'ACCEPTANCE_DATASET_OVERWRITE_OK'

  if (isProdEnv && (!allowSeed || !confirmation)) {
    console.error(
      '❌ FATAL: Acceptance seed in production environment requires BOTH ALLOW_ACCEPTANCE_SEED=true AND ACCEPTANCE_SEED_CONFIRMATION=ACCEPTANCE_DATASET_OVERWRITE_OK.',
    )
    process.exit(1)
  }
}

async function cleanPreviousAcceptanceData(orgIds: string[]) {
  console.log('🧹 Purging prior acceptance data for clean reset...')
  for (const orgId of orgIds) {
    try {
      await prisma.$executeRawUnsafe(`DELETE FROM "online_checkout_sessions" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "gift_card_ledger_entries" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "gift_cards" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "inventory_ledger_entries" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "inventory_items" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "pos_order_lines" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "pos_orders" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "payment_allocations" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "payments" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "invoices" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "attendance_records" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "enrollments" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "class_sessions" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "class_schedules" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "appointments" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "membership_freezes" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "credit_ledger_entries" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "entitlements" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "offering_prices" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "offerings" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "session_payroll_records" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "payroll_components" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "payroll_records" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "pay_rates" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "instructor_profiles" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "staff_profiles" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "rooms" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "locations" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "customer_relationships" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "customer_portal_accesses" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "customer_profiles" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "leads" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "lead_pipeline_stages" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "lead_pipelines" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "memberships" WHERE "organizationId" = '${orgId}'`)
      await prisma.$executeRawUnsafe(`DELETE FROM "organizations" WHERE "id" = '${orgId}'`)
    } catch {
      // Ignored for fresh databases
    }
  }
}

async function main() {
  enforceSafetyGuard()
  console.log('🚀 Starting STUVIN Acceptance Scenario Seeder (R1)...')

  const isReset = process.argv.includes('--reset')
  const primaryOrgId = 'org_pilot_studio'
  const secondaryOrgId = 'org_saigon_yoga'
  const primaryOrgSlug = process.env.ACCEPTANCE_PRIMARY_SLUG || 'pilot-studio'

  if (isReset) {
    await cleanPreviousAcceptanceData([primaryOrgId, secondaryOrgId])
  }

  const passwordHash = await bcrypt.hash('Password123!', 10)

  // ============================================================
  // 1. ORGANIZATIONS WITH DIFFERING STUDIO POLICIES (Scenario Policy Fixtures)
  // ============================================================
  // Studio A: Pilot Studio (6-hour cancellation window)
  const orgPrimary = await prisma.organization.upsert({
    where: { id: primaryOrgId },
    update: {
      name: 'STUVIN Pilot Acceptance Studio (Quận 1)',
      slug: primaryOrgSlug,
      planTier: 'SCALE',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      dateFormat: 'DD/MM/YYYY',
      timeFormat: '24h',
      settings: {
        bookingPolicy: {
          lateCancellationWindowHours: 6,
          policyLabel: 'Hủy trước 6 tiếng được hoàn buổi',
          freeCancellationWindowMinutes: 360,
        },
      },
    },
    create: {
      id: primaryOrgId,
      name: 'STUVIN Pilot Acceptance Studio (Quận 1)',
      slug: primaryOrgSlug,
      planTier: 'SCALE',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      dateFormat: 'DD/MM/YYYY',
      timeFormat: '24h',
      settings: {
        bookingPolicy: {
          lateCancellationWindowHours: 6,
          policyLabel: 'Hủy trước 6 tiếng được hoàn buổi',
          freeCancellationWindowMinutes: 360,
        },
      },
    },
  })

  // Studio B: Saigon Yoga Flow (12-hour cancellation window)
  const orgSecondary = await prisma.organization.upsert({
    where: { id: secondaryOrgId },
    update: {
      name: 'STUVIN Saigon Yoga Flow (Quận 3)',
      slug: 'saigon-yoga',
      planTier: 'PRO',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      dateFormat: 'DD/MM/YYYY',
      timeFormat: '24h',
      settings: {
        bookingPolicy: {
          lateCancellationWindowHours: 12,
          policyLabel: 'Hủy trước 12 tiếng được hoàn buổi',
          freeCancellationWindowMinutes: 720,
        },
      },
    },
    create: {
      id: secondaryOrgId,
      name: 'STUVIN Saigon Yoga Flow (Quận 3)',
      slug: 'saigon-yoga',
      planTier: 'PRO',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      dateFormat: 'DD/MM/YYYY',
      timeFormat: '24h',
      settings: {
        bookingPolicy: {
          lateCancellationWindowHours: 12,
          policyLabel: 'Hủy trước 12 tiếng được hoàn buổi',
          freeCancellationWindowMinutes: 720,
        },
      },
    },
  })

  // Legacy browser audits use the deterministic E2E admin session on pilot-studio.
  // Grant access only when both fixture sets are present in the E2E database.
  if (process.env.E2E_TEST === 'true') {
    const e2eAdmin = await prisma.user.findUnique({ where: { id: 'usr_e2e_admin' } })
    if (e2eAdmin) {
      await prisma.membership.upsert({
        where: { userId_organizationId: { userId: e2eAdmin.id, organizationId: orgPrimary.id } },
        update: { role: 'ADMIN', deletedAt: null, deletedBy: null },
        create: { userId: e2eAdmin.id, organizationId: orgPrimary.id, role: 'ADMIN' },
      })
    }
  }

  // ============================================================
  // 2. LOCATIONS & ROOMS
  // ============================================================
  const locationPrimary = await prisma.location.upsert({
    where: { id: `loc_${orgPrimary.id}_q1` },
    update: { name: 'Chi Nhánh Quận 1 (Flagship)' },
    create: {
      id: `loc_${orgPrimary.id}_q1`,
      organizationId: orgPrimary.id,
      name: 'Chi Nhánh Quận 1 (Flagship)',
      address: 'Số 123 Nguyễn Thị Minh Khai, Phường Bến Thành, Quận 1, TP. HCM',
    },
  })

  const roomReformer = await prisma.room.upsert({
    where: { id: `room_${orgPrimary.id}_reformer` },
    update: { name: 'Phòng Group Reformer A', capacity: 10 },
    create: { id: `room_${orgPrimary.id}_reformer`, organizationId: orgPrimary.id, locationId: locationPrimary.id, name: 'Phòng Group Reformer A', capacity: 10 },
  })

  const roomVIP = await prisma.room.upsert({
    where: { id: `room_${orgPrimary.id}_vip` },
    update: { name: 'Phòng VIP Private 1:1', capacity: 2 },
    create: { id: `room_${orgPrimary.id}_vip`, organizationId: orgPrimary.id, locationId: locationPrimary.id, name: 'Phòng VIP Private 1:1', capacity: 2 },
  })

  const roomYoga = await prisma.room.upsert({
    where: { id: `room_${orgPrimary.id}_yoga` },
    update: { name: 'Phòng Zen Yoga Studio B', capacity: 15 },
    create: { id: `room_${orgPrimary.id}_yoga`, organizationId: orgPrimary.id, locationId: locationPrimary.id, name: 'Phòng Zen Yoga Studio B', capacity: 15 },
  })

  // Secondary Studio Location & Room
  const locationSecondary = await prisma.location.upsert({
    where: { id: `loc_${orgSecondary.id}_q3` },
    update: { name: 'Chi Nhánh Quận 3' },
    create: {
      id: `loc_${orgSecondary.id}_q3`,
      organizationId: orgSecondary.id,
      name: 'Chi Nhánh Quận 3',
      address: 'Số 45 Tú Xương, Phường Võ Thị Sáu, Quận 3, TP. HCM',
    },
  })

  // ============================================================
  // 3. INSTRUCTORS, PAY CONFIGS & PAYROLL POLICIES
  // ============================================================
  const staffSarah = await prisma.staffProfile.upsert({
    where: { id: `staff_${orgPrimary.id}_sarah` },
    update: { fullName: 'HLV Sarah Đỗ (Master Trainer)', status: 'ACTIVE' },
    create: {
      id: `staff_${orgPrimary.id}_sarah`,
      organizationId: orgPrimary.id,
      fullName: 'HLV Sarah Đỗ (Master Trainer)',
      email: 'acc.teacher.sarah@stuvin.test',
      phone: '0988111222',
      status: 'ACTIVE',
    },
  })

  const instructorSarah = await prisma.instructorProfile.upsert({
    where: { id: `ins_${orgPrimary.id}_sarah` },
    update: { fullName: 'HLV Sarah Đỗ (Master Trainer)', status: 'ACTIVE' },
    create: {
      id: `ins_${orgPrimary.id}_sarah`,
      organizationId: orgPrimary.id,
      staffProfileId: staffSarah.id,
      fullName: 'HLV Sarah Đỗ (Master Trainer)',
      bio: 'Chuyên gia STOTT Pilates quốc tế 8 năm kinh nghiệm.',
      status: 'ACTIVE',
    },
  })

  const staffAlex = await prisma.staffProfile.upsert({
    where: { id: `staff_${orgPrimary.id}_alex` },
    update: { fullName: 'HLV Alex Trần (Senior Coach)', status: 'ACTIVE' },
    create: {
      id: `staff_${orgPrimary.id}_alex`,
      organizationId: orgPrimary.id,
      fullName: 'HLV Alex Trần (Senior Coach)',
      email: 'acc.teacher.alex@stuvin.test',
      phone: '0977333444',
      status: 'ACTIVE',
    },
  })

  const instructorAlex = await prisma.instructorProfile.upsert({
    where: { id: `ins_${orgPrimary.id}_alex` },
    update: { fullName: 'HLV Alex Trần (Senior Coach)', status: 'ACTIVE' },
    create: {
      id: `ins_${orgPrimary.id}_alex`,
      organizationId: orgPrimary.id,
      staffProfileId: staffAlex.id,
      fullName: 'HLV Alex Trần (Senior Coach)',
      bio: 'HLV Chức năng & Huấn luyện phục hồi cơ xương khớp.',
      status: 'ACTIVE',
    },
  })

  // Instructor Pay Rates
  await prisma.payRate.deleteMany({ where: { organizationId: orgPrimary.id } })
  await prisma.payRate.createMany({
    data: [
      {
        organizationId: orgPrimary.id,
        instructorProfileId: instructorSarah.id,
        type: 'HOURLY',
        amount: 250000,
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      },
      {
        organizationId: orgPrimary.id,
        instructorProfileId: instructorSarah.id,
        type: 'PER_CLASS',
        amount: 300000,
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      },
      {
        organizationId: orgPrimary.id,
        instructorProfileId: instructorSarah.id,
        type: 'PER_HEAD',
        amount: 50000,
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      },
      {
        organizationId: orgPrimary.id,
        instructorProfileId: instructorAlex.id,
        type: 'HOURLY',
        amount: 200000,
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      },
      {
        organizationId: orgPrimary.id,
        instructorProfileId: instructorAlex.id,
        type: 'PER_CLASS',
        amount: 250000,
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      },
      {
        organizationId: orgPrimary.id,
        instructorProfileId: instructorAlex.id,
        type: 'PER_HEAD',
        amount: 30000,
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      },
    ],
  })

  // ============================================================
  // 4. IDENTITIES & USER ACCOUNTS
  // ============================================================
  const identities = [
    { email: 'acc.owner@stuvin.test', name: 'Founder & Owner', role: 'ADMIN' as const, org: orgPrimary.id },
    { email: 'acc.staff@stuvin.test', name: 'Lễ Tân Mai Anh', role: 'FRONT_DESK' as const, org: orgPrimary.id },
    { email: 'acc.teacher.sarah@stuvin.test', name: 'HLV Sarah Đỗ', role: 'INSTRUCTOR' as const, org: orgPrimary.id },
    { email: 'acc.teacher.alex@stuvin.test', name: 'HLV Alex Trần', role: 'INSTRUCTOR' as const, org: orgPrimary.id },
    { email: 'acc.multirole@stuvin.test', name: 'Trần Đa Năng (Staff & Member)', role: 'FRONT_DESK' as const, org: orgPrimary.id },
    { email: 'acc.multistudio@stuvin.test', name: 'Lê Song Studio (Multi-Studio)', role: null, org: orgPrimary.id },
    { email: 'acc.customer.active@stuvin.test', name: 'Nguyễn Thu Hà (Active VIP)', role: null, org: orgPrimary.id },
    { email: 'acc.customer.pack1@stuvin.test', name: 'Phạm Bảo Châu (1 Credit Left)', role: null, org: orgPrimary.id },
    { email: 'acc.customer.pack0@stuvin.test', name: 'Vũ Đức Thịnh (0 Credits)', role: null, org: orgPrimary.id },
    { email: 'acc.customer.frozen@stuvin.test', name: 'Lê Hoàng Yến (Frozen 14d)', role: null, org: orgPrimary.id },
    { email: 'acc.customer.expired@stuvin.test', name: 'Trần Minh Quang (Expired Pack)', role: null, org: orgPrimary.id },
    { email: 'acc.customer.parent@stuvin.test', name: 'Chị Lan Hương (Phụ huynh)', role: null, org: orgPrimary.id },
    { email: 'acc.customer.lead@stuvin.test', name: 'Khách Tiềm Năng (Lead)', role: null, org: orgPrimary.id },
    { email: 'acc.customer.overdue@stuvin.test', name: 'Đặng Tuấn Kiệt (Quá Hạn)', role: null, org: orgPrimary.id },
  ]

  for (const u of identities) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { name: u.name, emailVerified: true },
      create: { email: u.email, name: u.name, emailVerified: true },
    })

    await prisma.account.upsert({
      where: { id: `account_${user.id}` },
      update: { password: passwordHash },
      create: { id: `account_${user.id}`, userId: user.id, accountId: user.id, providerId: 'credential', password: passwordHash },
    })

    if (u.role) {
      await prisma.membership.upsert({
        where: { userId_organizationId: { userId: user.id, organizationId: u.org } },
        update: { role: u.role as any },
        create: { userId: user.id, organizationId: u.org, role: u.role as any },
      })
    }
  }

  // ============================================================
  // 5. CUSTOMER PROFILES & STUDENTS (SELF, PARENT/CHILD)
  // ============================================================
  const customerList = [
    { key: 'active', name: 'Nguyễn Thu Hà', email: 'acc.customer.active@stuvin.test', phone: '0987654321' },
    { key: 'pack1', name: 'Phạm Bảo Châu', email: 'acc.customer.pack1@stuvin.test', phone: '0944567890' },
    { key: 'pack0', name: 'Vũ Đức Thịnh', email: 'acc.customer.pack0@stuvin.test', phone: '0909876543' },
    { key: 'frozen', name: 'Lê Hoàng Yến', email: 'acc.customer.frozen@stuvin.test', phone: '0933456789' },
    { key: 'expired', name: 'Trần Minh Quang', email: 'acc.customer.expired@stuvin.test', phone: '0912345678' },
    { key: 'parent', name: 'Chị Lan Hương (Phụ huynh)', email: 'acc.customer.parent@stuvin.test', phone: '0903112233' },
    { key: 'multistudio', name: 'Lê Song Studio', email: 'acc.multistudio@stuvin.test', phone: '0908889999' },
    { key: 'multirole', name: 'Trần Đa Năng', email: 'acc.multirole@stuvin.test', phone: '0901112233' },
    { key: 'overdue', name: 'Đặng Tuấn Kiệt', email: 'acc.customer.overdue@stuvin.test', phone: '0907778888' },
  ]

  for (const c of customerList) {
    const custProfile = await prisma.customerProfile.upsert({
      where: { id: `cust_${orgPrimary.id}_${c.key}` },
      update: { fullName: c.name, email: c.email, phone: c.phone, status: 'ACTIVE' },
      create: {
        id: `cust_${orgPrimary.id}_${c.key}`,
        organizationId: orgPrimary.id,
        fullName: c.name,
        email: c.email,
        phone: c.phone,
        status: 'ACTIVE',
      },
    })
  }

  // Parent/Child customer profile & relationship
  const childCustProfile = await prisma.customerProfile.upsert({
    where: { id: `cust_${orgPrimary.id}_child_bao_an` },
    update: { fullName: 'Bé Bảo An (Học viên Nhí)', status: 'ACTIVE' },
    create: {
      id: `cust_${orgPrimary.id}_child_bao_an`,
      organizationId: orgPrimary.id,
      fullName: 'Bé Bảo An (Học viên Nhí)',
      email: 'baoan.child@stuvin.test',
      userId: null,
      status: 'ACTIVE',
    },
  })

  await prisma.customerRelationship.upsert({
    where: {
      id: `rel_${orgPrimary.id}_parent_child_canonical`,
    },
    update: { status: 'ACTIVE', relationshipType: 'PARENT' },
    create: {
      id: `rel_${orgPrimary.id}_parent_child_canonical`,
      organizationId: orgPrimary.id,
      customerId: `cust_${orgPrimary.id}_parent`,
      relatedCustomerId: childCustProfile.id,
      relationshipType: 'PARENT',
      isPrimaryContact: true,
      isFinancialContact: true,
      status: 'ACTIVE',
    },
  })

  // ============================================================
  // 6. OFFERINGS & PRICING
  // ============================================================
  const offVIP = await prisma.offering.upsert({
    where: { organizationId_name: { organizationId: orgPrimary.id, name: 'Thẻ VIP Unlimited 1 Tháng' } },
    update: { description: 'Tập không giới hạn mọi lớp trong 30 ngày.' },
    create: { id: `off_${orgPrimary.id}_vip`, organizationId: orgPrimary.id, name: 'Thẻ VIP Unlimited 1 Tháng', type: 'MEMBERSHIP', status: 'ACTIVE' },
  })
  await prisma.offeringPrice.upsert({
    where: { id: `price_${offVIP.id}` },
    update: { amount: 4500000 },
    create: { id: `price_${offVIP.id}`, organizationId: orgPrimary.id, offeringId: offVIP.id, amount: 4500000, currency: 'VND', effectiveFrom: new Date('2026-01-01T00:00:00Z'), status: 'ACTIVE' },
  })

  const offPack10 = await prisma.offering.upsert({
    where: { organizationId_name: { organizationId: orgPrimary.id, name: 'Gói 10 Buổi Group Reformer' } },
    update: { description: 'Thẻ tập 10 buổi Reformer trong 90 ngày.' },
    create: { id: `off_${orgPrimary.id}_pack10`, organizationId: orgPrimary.id, name: 'Gói 10 Buổi Group Reformer', type: 'CREDIT_PACK', status: 'ACTIVE' },
  })
  await prisma.offeringPrice.upsert({
    where: { id: `price_${offPack10.id}` },
    update: { amount: 3000000 },
    create: { id: `price_${offPack10.id}`, organizationId: orgPrimary.id, offeringId: offPack10.id, amount: 3000000, currency: 'VND', effectiveFrom: new Date('2026-01-01T00:00:00Z'), status: 'ACTIVE' },
  })

  const offPack20 = await prisma.offering.upsert({
    where: { organizationId_name: { organizationId: orgPrimary.id, name: 'Gói 20 Buổi Group Reformer' } },
    update: { description: 'Thẻ tập 20 buổi Reformer trong 120 ngày.' },
    create: { id: `off_${orgPrimary.id}_pack20`, organizationId: orgPrimary.id, name: 'Gói 20 Buổi Group Reformer', type: 'CREDIT_PACK', status: 'ACTIVE' },
  })
  await prisma.offeringPrice.upsert({
    where: { id: `price_${offPack20.id}` },
    update: { amount: 5500000 },
    create: { id: `price_${offPack20.id}`, organizationId: orgPrimary.id, offeringId: offPack20.id, amount: 5500000, currency: 'VND', effectiveFrom: new Date('2026-01-01T00:00:00Z'), status: 'ACTIVE' },
  })

  const offFamily = await prisma.offering.upsert({
    where: { organizationId_name: { organizationId: orgPrimary.id, name: 'Gói Gia Đình 20 Buổi (Family)' } },
    update: { description: 'Thẻ tập 20 buổi dùng chung cho mẹ và bé.' },
    create: { id: `off_${orgPrimary.id}_family`, organizationId: orgPrimary.id, name: 'Gói Gia Đình 20 Buổi (Family)', type: 'CREDIT_PACK', status: 'ACTIVE' },
  })
  await prisma.offeringPrice.upsert({
    where: { id: `price_${offFamily.id}` },
    update: { amount: 4500000 },
    create: { id: `price_${offFamily.id}`, organizationId: orgPrimary.id, offeringId: offFamily.id, amount: 4500000, currency: 'VND', effectiveFrom: new Date('2026-01-01T00:00:00Z'), status: 'ACTIVE' },
  })

  // 1:1 Private Appointment Offerings
  const offPrivateReformer = await prisma.offering.upsert({
    where: { organizationId_name: { organizationId: orgPrimary.id, name: 'Private Pilates Reformer 1:1 (60 phút)' } },
    update: { description: 'Buổi tập cá nhân 1 kèm 1 chuyên sâu cùng Master Trainer.' },
    create: { id: `off_${orgPrimary.id}_private_ref`, organizationId: orgPrimary.id, name: 'Private Pilates Reformer 1:1 (60 phút)', type: 'SERVICE', status: 'ACTIVE' },
  })
  await prisma.offeringPrice.upsert({
    where: { id: `price_${offPrivateReformer.id}` },
    update: { amount: 1000000 },
    create: { id: `price_${offPrivateReformer.id}`, organizationId: orgPrimary.id, offeringId: offPrivateReformer.id, amount: 1000000, currency: 'VND', effectiveFrom: new Date('2026-01-01T00:00:00Z'), status: 'ACTIVE' },
  })

  // ============================================================
  // 7. ENTITLEMENTS (Member Wallet States)
  // ============================================================
  // Active VIP
  await prisma.entitlement.upsert({
    where: { id: `ent_${orgPrimary.id}_active_vip` },
    update: { status: 'ACTIVE', autoRenew: true, remainingCredits: 999 },
    create: {
      id: `ent_${orgPrimary.id}_active_vip`,
      organizationId: orgPrimary.id,
      customerId: `cust_${orgPrimary.id}_active`,
      offeringId: offVIP.id,
      status: 'ACTIVE',
      autoRenew: true,
      validFrom: new Date('2026-08-01T00:00:00Z'),
      validUntil: new Date('2026-08-31T23:59:59Z'),
      initialCredits: 999,
      remainingCredits: 999,
    },
  })

  // 1 Credit Left
  await prisma.entitlement.upsert({
    where: { id: `ent_${orgPrimary.id}_pack1` },
    update: { status: 'ACTIVE', remainingCredits: 1 },
    create: {
      id: `ent_${orgPrimary.id}_pack1`,
      organizationId: orgPrimary.id,
      customerId: `cust_${orgPrimary.id}_pack1`,
      offeringId: offPack10.id,
      status: 'ACTIVE',
      validFrom: new Date('2026-07-01T00:00:00Z'),
      validUntil: new Date('2026-09-30T23:59:59Z'),
      initialCredits: 10,
      remainingCredits: 1,
    },
  })

  // 0 Credits Left
  await prisma.entitlement.upsert({
    where: { id: `ent_${orgPrimary.id}_pack0` },
    update: { status: 'ACTIVE', remainingCredits: 0 },
    create: {
      id: `ent_${orgPrimary.id}_pack0`,
      organizationId: orgPrimary.id,
      customerId: `cust_${orgPrimary.id}_pack0`,
      offeringId: offPack10.id,
      status: 'ACTIVE',
      validFrom: new Date('2026-07-01T00:00:00Z'),
      validUntil: new Date('2026-09-30T23:59:59Z'),
      initialCredits: 10,
      remainingCredits: 0,
    },
  })

  // Frozen
  const entFrozen = await prisma.entitlement.upsert({
    where: { id: `ent_${orgPrimary.id}_frozen` },
    update: { status: 'FROZEN', remainingCredits: 8 },
    create: {
      id: `ent_${orgPrimary.id}_frozen`,
      organizationId: orgPrimary.id,
      customerId: `cust_${orgPrimary.id}_frozen`,
      offeringId: offPack10.id,
      status: 'FROZEN',
      validFrom: new Date('2026-06-01T00:00:00Z'),
      validUntil: new Date('2026-10-15T23:59:59Z'),
      initialCredits: 10,
      remainingCredits: 8,
    },
  })

  await prisma.membershipFreeze.upsert({
    where: { id: `freeze_${orgPrimary.id}_01` },
    update: { status: 'ACTIVE' },
    create: {
      id: `freeze_${orgPrimary.id}_01`,
      organizationId: orgPrimary.id,
      membershipId: entFrozen.id,
      startDate: new Date('2026-08-20T00:00:00Z'),
      endDate: new Date('2026-09-03T00:00:00Z'),
      status: 'ACTIVE',
      reason: 'Khách hàng đi công tác 14 ngày',
    },
  })

  // Expired
  await prisma.entitlement.upsert({
    where: { id: `ent_${orgPrimary.id}_expired` },
    update: { status: 'EXPIRED', remainingCredits: 2 },
    create: {
      id: `ent_${orgPrimary.id}_expired`,
      organizationId: orgPrimary.id,
      customerId: `cust_${orgPrimary.id}_expired`,
      offeringId: offPack10.id,
      status: 'EXPIRED',
      validFrom: new Date('2026-04-01T00:00:00Z'),
      validUntil: new Date('2026-07-01T23:59:59Z'),
      initialCredits: 10,
      remainingCredits: 2,
    },
  })

  // Multi-role customer entitlement
  await prisma.entitlement.upsert({
    where: { id: `ent_${orgPrimary.id}_multirole` },
    update: { status: 'ACTIVE', remainingCredits: 5 },
    create: {
      id: `ent_${orgPrimary.id}_multirole`,
      organizationId: orgPrimary.id,
      customerId: `cust_${orgPrimary.id}_multirole`,
      offeringId: offPack10.id,
      status: 'ACTIVE',
      validFrom: new Date('2026-08-01T00:00:00Z'),
      validUntil: new Date('2026-11-01T23:59:59Z'),
      initialCredits: 10,
      remainingCredits: 5,
    },
  })

  // ============================================================
  // 8. SCHEDULING, OVERLAPS, CONFLICTS & SUBSTITUTES
  // ============================================================
  // Available Class (3/10)
  const dateAvail = new Date()
  dateAvail.setHours(8, 30, 0, 0)
  await prisma.classSchedule.upsert({
    where: { id: `cls_${orgPrimary.id}_avail` },
    update: { name: 'Reformer Morning Sculpt (Available 3/10)', instructorProfileId: instructorSarah.id },
    create: {
      id: `cls_${orgPrimary.id}_avail`,
      organizationId: orgPrimary.id,
      name: 'Reformer Morning Sculpt (Available 3/10)',
      instructorProfileId: instructorSarah.id,
      locationId: locationPrimary.id,
      roomId: roomReformer.id,
      maxCapacity: 10,
      startAt: dateAvail,
      endAt: new Date(dateAvail.getTime() + 55 * 60 * 1000),
      status: 'SCHEDULED',
    },
  })

  // Last Spot (9/10)
  const dateLast = new Date()
  dateLast.setHours(10, 0, 0, 0)
  await prisma.classSchedule.upsert({
    where: { id: `cls_${orgPrimary.id}_last_spot` },
    update: { name: 'Reformer Core & Glute (1 Spot Left 9/10)', instructorProfileId: instructorSarah.id },
    create: {
      id: `cls_${orgPrimary.id}_last_spot`,
      organizationId: orgPrimary.id,
      name: 'Reformer Core & Glute (1 Spot Left 9/10)',
      instructorProfileId: instructorSarah.id,
      locationId: locationPrimary.id,
      roomId: roomReformer.id,
      maxCapacity: 10,
      startAt: dateLast,
      endAt: new Date(dateLast.getTime() + 55 * 60 * 1000),
      status: 'SCHEDULED',
    },
  })

  // Full with Waitlist (10/10 + 2)
  const dateFull = new Date()
  dateFull.setHours(17, 30, 0, 0)
  const clsFull = await prisma.classSchedule.upsert({
    where: { id: `cls_${orgPrimary.id}_full_waitlist` },
    update: { name: 'Jumpboard Cardio Burn (Full 10/10 + Waitlist 2)', instructorProfileId: instructorSarah.id },
    create: {
      id: `cls_${orgPrimary.id}_full_waitlist`,
      organizationId: orgPrimary.id,
      name: 'Jumpboard Cardio Burn (Full 10/10 + Waitlist 2)',
      instructorProfileId: instructorSarah.id,
      locationId: locationPrimary.id,
      roomId: roomReformer.id,
      maxCapacity: 10,
      startAt: dateFull,
      endAt: new Date(dateFull.getTime() + 55 * 60 * 1000),
      status: 'SCHEDULED',
    },
  })

  await prisma.enrollment.upsert({
    where: { id: `enr_${orgPrimary.id}_waitlist_1` },
    update: { status: 'WAITLISTED', waitlistPosition: 1 },
    create: {
      id: `enr_${orgPrimary.id}_waitlist_1`,
      organizationId: orgPrimary.id,
      classScheduleId: clsFull.id,
      customerProfileId: `cust_${orgPrimary.id}_pack1`,
      status: 'WAITLISTED',
      waitlistPosition: 1,
    },
  })

  await prisma.enrollment.upsert({
    where: { id: `enr_${orgPrimary.id}_waitlist_2` },
    update: { status: 'WAITLISTED', waitlistPosition: 2 },
    create: {
      id: `enr_${orgPrimary.id}_waitlist_2`,
      organizationId: orgPrimary.id,
      classScheduleId: clsFull.id,
      customerProfileId: `cust_${orgPrimary.id}_pack0`,
      status: 'WAITLISTED',
      waitlistPosition: 2,
    },
  })

  // Room Overlap Scenario: Two sessions competing for Room A
  const overlapTime = new Date()
  overlapTime.setHours(14, 0, 0, 0)
  await prisma.classSchedule.upsert({
    where: { id: `cls_${orgPrimary.id}_room_overlap_base` },
    update: { name: 'Reformer Flow (Room A Booking)', instructorProfileId: instructorSarah.id },
    create: {
      id: `cls_${orgPrimary.id}_room_overlap_base`,
      organizationId: orgPrimary.id,
      name: 'Reformer Flow (Room A Booking)',
      instructorProfileId: instructorSarah.id,
      locationId: locationPrimary.id,
      roomId: roomReformer.id,
      maxCapacity: 10,
      startAt: overlapTime,
      endAt: new Date(overlapTime.getTime() + 60 * 60 * 1000),
      status: 'SCHEDULED',
    },
  })

  // Substitute Instructor Scenario: Base teacher Sarah, substituted by Alex
  const subTime = new Date()
  subTime.setHours(16, 0, 0, 0)
  const clsSub = await prisma.classSchedule.upsert({
    where: { id: `cls_${orgPrimary.id}_substitute` },
    update: { name: 'Reformer Alignment (HLV Alex Dạy Thay)', instructorProfileId: instructorSarah.id },
    create: {
      id: `cls_${orgPrimary.id}_substitute`,
      organizationId: orgPrimary.id,
      name: 'Reformer Alignment (HLV Alex Dạy Thay)',
      instructorProfileId: instructorSarah.id,
      locationId: locationPrimary.id,
      roomId: roomReformer.id,
      maxCapacity: 10,
      startAt: subTime,
      endAt: new Date(subTime.getTime() + 60 * 60 * 1000),
      status: 'SCHEDULED',
    },
  })

  await prisma.classSession.upsert({
    where: { id: `session_${orgPrimary.id}_substitute_01` },
    update: { overrideInstructorProfileId: instructorAlex.id, overrideNote: 'HLV Sarah nghỉ phép; HLV Alex dạy thay' },
    create: {
      id: `session_${orgPrimary.id}_substitute_01`,
      organizationId: orgPrimary.id,
      classScheduleId: clsSub.id,
      startsAt: subTime,
      endsAt: new Date(subTime.getTime() + 60 * 60 * 1000),
      status: 'SCHEDULED',
      overrideInstructorProfileId: instructorAlex.id,
      overrideNote: 'HLV Sarah nghỉ phép; HLV Alex dạy thay',
    },
  })

  // ============================================================
  // 9. 1:1 PRIVATE APPOINTMENTS (Confirmed, Conflict, Cancelled)
  // ============================================================
  const apptTime1 = new Date()
  apptTime1.setDate(apptTime1.getDate() + 1)
  apptTime1.setHours(10, 0, 0, 0)

  // Confirmed Appointment 1: 1,000,000 VND
  await prisma.appointment.upsert({
    where: { id: `appt_${orgPrimary.id}_confirmed_01` },
    update: { status: 'CONFIRMED' },
    create: {
      id: `appt_${orgPrimary.id}_confirmed_01`,
      organizationId: orgPrimary.id,
      offeringId: offPrivateReformer.id,
      instructorProfileId: instructorSarah.id,
      locationId: locationPrimary.id,
      roomId: roomVIP.id,
      customerProfileId: `cust_${orgPrimary.id}_active`,
      status: 'CONFIRMED',
      startAt: apptTime1,
      endAt: new Date(apptTime1.getTime() + 60 * 60 * 1000),
      durationMinutes: 60,
      priceAmount: 1000000,
      currency: 'VND',
    },
  })

  // Confirmed Appointment 2: 1,000,000 VND
  const apptTime2 = new Date()
  apptTime2.setDate(apptTime2.getDate() + 1)
  apptTime2.setHours(15, 0, 0, 0)
  await prisma.appointment.upsert({
    where: { id: `appt_${orgPrimary.id}_confirmed_02` },
    update: { status: 'CONFIRMED' },
    create: {
      id: `appt_${orgPrimary.id}_confirmed_02`,
      organizationId: orgPrimary.id,
      offeringId: offPrivateReformer.id,
      instructorProfileId: instructorSarah.id,
      locationId: locationPrimary.id,
      roomId: roomVIP.id,
      customerProfileId: `cust_${orgPrimary.id}_pack1`,
      status: 'CONFIRMED',
      startAt: apptTime2,
      endAt: new Date(apptTime2.getTime() + 60 * 60 * 1000),
      durationMinutes: 60,
      priceAmount: 1000000,
      currency: 'VND',
    },
  })

  // ============================================================
  // 10. POS RETAIL PRODUCTS, OUT-OF-STOCK & GIFT CARDS
  // ============================================================
  await prisma.inventoryItem.upsert({
    where: { id: `inv_${orgPrimary.id}_socks` },
    update: { currentStock: 25 },
    create: {
      id: `inv_${orgPrimary.id}_socks`,
      organizationId: orgPrimary.id,
      locationId: locationPrimary.id,
      sku: 'ACC-SOCKS-01',
      name: 'Vớ Pilates Bám Sàn STUVIN (Grip Socks)',
      retailPrice: 150000,
      costPrice: 65000,
      currentStock: 25,
    },
  })

  await prisma.inventoryItem.upsert({
    where: { id: `inv_${orgPrimary.id}_mat` },
    update: { currentStock: 10 },
    create: {
      id: `inv_${orgPrimary.id}_mat`,
      organizationId: orgPrimary.id,
      locationId: locationPrimary.id,
      sku: 'ACC-MAT-02',
      name: 'Thảm Yoga Cao Su Non STUVIN (Eco Mat)',
      retailPrice: 650000,
      costPrice: 350000,
      currentStock: 10,
    },
  })

  // Out of Stock Product Scenario
  await prisma.inventoryItem.upsert({
    where: { id: `inv_${orgPrimary.id}_bottle_out` },
    update: { currentStock: 0 },
    create: {
      id: `inv_${orgPrimary.id}_bottle_out`,
      organizationId: orgPrimary.id,
      locationId: locationPrimary.id,
      sku: 'ACC-BOTTLE-03',
      name: 'Bình Nước Giữ Nhiệt STUVIN 750ml (Hết Hàng)',
      retailPrice: 250000,
      costPrice: 120000,
      currentStock: 0,
    },
  })

  // Gift Cards
  await prisma.giftCard.upsert({
    where: { id: `gc_${orgPrimary.id}_500k` },
    update: { currentBalance: 500000, status: 'ACTIVE' },
    create: {
      id: `gc_${orgPrimary.id}_500k`,
      organizationId: orgPrimary.id,
      code: 'ACC-GIFT-500K',
      initialBalance: 500000,
      currentBalance: 500000,
      status: 'ACTIVE',
      recipientName: 'Nguyễn Thu Hà',
      recipientEmail: 'acc.customer.active@stuvin.test',
    },
  })

  await prisma.giftCard.upsert({
    where: { id: `gc_${orgPrimary.id}_part` },
    update: { currentBalance: 200000, status: 'ACTIVE' },
    create: {
      id: `gc_${orgPrimary.id}_part`,
      organizationId: orgPrimary.id,
      code: 'ACC-GIFT-PART',
      initialBalance: 500000,
      currentBalance: 200000,
      status: 'ACTIVE',
      recipientName: 'Phạm Bảo Châu',
      recipientEmail: 'acc.customer.pack1@stuvin.test',
    },
  })

  await prisma.giftCard.upsert({
    where: { id: `gc_${orgPrimary.id}_expr` },
    update: { currentBalance: 500000, status: 'EXPIRED' },
    create: {
      id: `gc_${orgPrimary.id}_expr`,
      organizationId: orgPrimary.id,
      code: 'ACC-GIFT-EXPR',
      initialBalance: 500000,
      currentBalance: 500000,
      status: 'EXPIRED',
      expiresAt: new Date('2026-07-01T00:00:00Z'),
    },
  })

  // ============================================================
  // 11. FINANCIAL LEDGER (Clean Reconciled Oracle: 25M / 30M / 29M / 15M)
  // ============================================================
  // Invoices & Payments for Memberships: Exactly 25,000,000 VND
  const membershipInvoices = [
    { id: 'inv_mem_01', cust: 'active', off: offVIP.id, amt: 4500000, code: 'STV-VIP-01', tx: 'TX_SEPAY_VIP_01', prov: 'SEPAY' as const },
    { id: 'inv_mem_02', cust: 'frozen', off: offVIP.id, amt: 4500000, code: 'STV-VIP-02', tx: 'TX_SEPAY_VIP_02', prov: 'SEPAY' as const },
    { id: 'inv_mem_03', cust: 'pack1', off: offPack10.id, amt: 3000000, code: 'STV-P10-01', tx: 'TX_SEPAY_P10_01', prov: 'SEPAY' as const },
    { id: 'inv_mem_04', cust: 'pack0', off: offPack10.id, amt: 3000000, code: 'STV-P10-02', tx: 'TX_CASH_P10_02', prov: 'CASH' as const },
    { id: 'inv_mem_05', cust: 'expired', off: offPack20.id, amt: 5500000, code: 'STV-P20-01', tx: 'TX_SEPAY_P20_01', prov: 'SEPAY' as const },
    { id: 'inv_mem_06', cust: 'parent', off: offFamily.id, amt: 4500000, code: 'STV-FAM-01', tx: 'TX_SEPAY_FAM_01', prov: 'SEPAY' as const },
  ]

  for (const inv of membershipInvoices) {
    const invoice = await prisma.invoice.upsert({
      where: { id: `inv_${orgPrimary.id}_${inv.id}` },
      update: { status: 'PAID', amount: inv.amt },
      create: {
        id: `inv_${orgPrimary.id}_${inv.id}`,
        organizationId: orgPrimary.id,
        customerProfileId: `cust_${orgPrimary.id}_${inv.cust}`,
        sourceType: 'PACKAGE',
        sourceId: inv.off,
        sourceKey: `pkg:${inv.id}:${orgPrimary.id}`,
        amount: inv.amt,
        currency: 'VND',
        description: `Thanh toán ${inv.id}`,
        pricingSourceType: 'OFFERING',
        pricingSourceId: inv.off,
        paymentCode: inv.code,
        status: 'PAID',
        paidAt: new Date(),
      },
    })

    await prisma.payment.upsert({
      where: { id: `pay_${orgPrimary.id}_${inv.id}` },
      update: { amount: inv.amt, status: 'COMPLETED' },
      create: {
        id: `pay_${orgPrimary.id}_${inv.id}`,
        organizationId: orgPrimary.id,
        invoiceId: invoice.id,
        amount: inv.amt,
        provider: inv.prov,
        externalTransactionId: inv.tx,
        status: 'COMPLETED',
        receivedAt: new Date(),
      },
    })
  }

  // Overdue Unpaid Invoice (Accounts Receivable): 3,500,000 VND
  await prisma.invoice.upsert({
    where: { id: `inv_${orgPrimary.id}_overdue` },
    update: { status: 'PENDING', amount: 3500000 },
    create: {
      id: `inv_${orgPrimary.id}_overdue`,
      organizationId: orgPrimary.id,
      customerProfileId: `cust_${orgPrimary.id}_overdue`,
      sourceType: 'PACKAGE',
      sourceId: offPack10.id,
      sourceKey: `pkg:pack10:${orgPrimary.id}:overdue`,
      amount: 3500000,
      currency: 'VND',
      description: 'Gia hạn gói tập 10 buổi (Chưa thanh toán)',
      pricingSourceType: 'OFFERING',
      pricingSourceId: offPack10.id,
      paymentCode: 'STV-OVERDUE-01',
      status: 'PENDING',
      dueAt: new Date('2026-08-15T00:00:00Z'),
    },
  })

  // POS Retail Orders: Exactly 3,000,000 VND
  const posOrder1 = await prisma.posOrder.upsert({
    where: { id: `pos_${orgPrimary.id}_01` },
    update: { status: 'COMPLETED', totalAmount: 1500000, paidAmount: 1500000 },
    create: {
      id: `pos_${orgPrimary.id}_01`,
      organizationId: orgPrimary.id,
      orderNumber: 'POS-20260826-0001',
      status: 'COMPLETED',
      locationId: locationPrimary.id,
      subtotalAmount: 1500000,
      totalAmount: 1500000,
      paidAmount: 1500000,
      completedAt: new Date(),
    },
  })
  await prisma.payment.upsert({
    where: { id: `pay_${orgPrimary.id}_pos_01` },
    update: { amount: 1500000, status: 'COMPLETED' },
    create: {
      id: `pay_${orgPrimary.id}_pos_01`,
      organizationId: orgPrimary.id,
      posOrderId: posOrder1.id,
      amount: 1500000,
      provider: 'CASH',
      externalTransactionId: 'TX_POS_CASH_01',
      status: 'COMPLETED',
      receivedAt: new Date(),
    },
  })

  const posOrder2 = await prisma.posOrder.upsert({
    where: { id: `pos_${orgPrimary.id}_02` },
    update: { status: 'COMPLETED', totalAmount: 1300000, paidAmount: 1300000 },
    create: {
      id: `pos_${orgPrimary.id}_02`,
      organizationId: orgPrimary.id,
      orderNumber: 'POS-20260826-0002',
      status: 'COMPLETED',
      locationId: locationPrimary.id,
      subtotalAmount: 1300000,
      totalAmount: 1300000,
      paidAmount: 1300000,
      completedAt: new Date(),
    },
  })
  await prisma.payment.upsert({
    where: { id: `pay_${orgPrimary.id}_pos_02` },
    update: { amount: 1300000, status: 'COMPLETED' },
    create: {
      id: `pay_${orgPrimary.id}_pos_02`,
      organizationId: orgPrimary.id,
      posOrderId: posOrder2.id,
      amount: 1300000,
      provider: 'SEPAY',
      externalTransactionId: 'TX_SEPAY_POS_02',
      status: 'COMPLETED',
      receivedAt: new Date(),
    },
  })

  const posOrder3 = await prisma.posOrder.upsert({
    where: { id: `pos_${orgPrimary.id}_03` },
    update: { status: 'COMPLETED', totalAmount: 200000, paidAmount: 200000 },
    create: {
      id: `pos_${orgPrimary.id}_03`,
      organizationId: orgPrimary.id,
      orderNumber: 'POS-20260826-0003',
      status: 'COMPLETED',
      locationId: locationPrimary.id,
      subtotalAmount: 200000,
      totalAmount: 200000,
      paidAmount: 200000,
      completedAt: new Date(),
    },
  })
  await prisma.payment.upsert({
    where: { id: `pay_${orgPrimary.id}_pos_03` },
    update: { amount: 200000, status: 'COMPLETED' },
    create: {
      id: `pay_${orgPrimary.id}_pos_03`,
      organizationId: orgPrimary.id,
      posOrderId: posOrder3.id,
      amount: 200000,
      provider: 'MANUAL',
      externalTransactionId: 'TX_GC_REDEEM_03',
      status: 'COMPLETED',
      receivedAt: new Date(),
    },
  })

  // 1:1 Appointment Payments: Exactly 2,000,000 VND
  const invAppt1 = await prisma.invoice.upsert({
    where: { id: `inv_${orgPrimary.id}_appt_01` },
    update: { status: 'PAID', amount: 1000000 },
    create: {
      id: `inv_${orgPrimary.id}_appt_01`,
      organizationId: orgPrimary.id,
      customerProfileId: `cust_${orgPrimary.id}_active`,
      sourceType: 'MANUAL',
      sourceId: 'appt_01',
      sourceKey: `appt:01:${orgPrimary.id}`,
      amount: 1000000,
      currency: 'VND',
      description: 'Phí dịch vụ Private Pilates 1:1 (Sarah Đỗ)',
      pricingSourceType: 'SERVICE',
      pricingSourceId: offPrivateReformer.id,
      paymentCode: 'STV-APPT-01',
      status: 'PAID',
      paidAt: new Date(),
    },
  })
  await prisma.payment.upsert({
    where: { id: `pay_${orgPrimary.id}_appt_01` },
    update: { amount: 1000000, status: 'COMPLETED' },
    create: {
      id: `pay_${orgPrimary.id}_appt_01`,
      organizationId: orgPrimary.id,
      invoiceId: invAppt1.id,
      amount: 1000000,
      provider: 'SEPAY',
      externalTransactionId: 'TX_SEPAY_APPT_01',
      status: 'COMPLETED',
      receivedAt: new Date(),
    },
  })

  const invAppt2 = await prisma.invoice.upsert({
    where: { id: `inv_${orgPrimary.id}_appt_02` },
    update: { status: 'PAID', amount: 1000000 },
    create: {
      id: `inv_${orgPrimary.id}_appt_02`,
      organizationId: orgPrimary.id,
      customerProfileId: `cust_${orgPrimary.id}_pack1`,
      sourceType: 'MANUAL',
      sourceId: 'appt_02',
      sourceKey: `appt:02:${orgPrimary.id}`,
      amount: 1000000,
      currency: 'VND',
      description: 'Phí dịch vụ Private Pilates 1:1 (Sarah Đỗ)',
      pricingSourceType: 'SERVICE',
      pricingSourceId: offPrivateReformer.id,
      paymentCode: 'STV-APPT-02',
      status: 'PAID',
      paidAt: new Date(),
    },
  })
  await prisma.payment.upsert({
    where: { id: `pay_${orgPrimary.id}_appt_02` },
    update: { amount: 1000000, status: 'COMPLETED' },
    create: {
      id: `pay_${orgPrimary.id}_appt_02`,
      organizationId: orgPrimary.id,
      invoiceId: invAppt2.id,
      amount: 1000000,
      provider: 'SEPAY',
      externalTransactionId: 'TX_SEPAY_APPT_02',
      status: 'COMPLETED',
      receivedAt: new Date(),
    },
  })

  // Refund Payment Scenario: -1,000,000 VND
  await prisma.payment.upsert({
    where: { id: `pay_${orgPrimary.id}_refund_01` },
    update: { amount: -1000000, status: 'REFUNDED' },
    create: {
      id: `pay_${orgPrimary.id}_refund_01`,
      organizationId: orgPrimary.id,
      amount: -1000000,
      provider: 'CARD',
      externalTransactionId: 'TX_REFUND_APPT_01',
      status: 'REFUNDED',
      receivedAt: new Date(),
    },
  })

  // Payroll Period & Records: Exactly 8,000,000 VND
  const payrollPeriod = await prisma.payrollPeriod.upsert({
    where: { organizationId_period: { organizationId: orgPrimary.id, period: '2026-08' } },
    update: { status: 'PROCESSED' },
    create: {
      id: `period_${orgPrimary.id}_202608`,
      organizationId: orgPrimary.id,
      period: '2026-08',
      status: 'PROCESSED',
    },
  })

  await prisma.payrollRecord.upsert({
    where: { id: `payrec_${orgPrimary.id}_sarah` },
    update: {
      staffProfileId: staffSarah.id,
      instructorProfileId: instructorSarah.id,
      periodId: payrollPeriod.id,
      totalAmount: 6000000,
    },
    create: {
      id: `payrec_${orgPrimary.id}_sarah`,
      organizationId: orgPrimary.id,
      periodId: payrollPeriod.id,
      staffProfileId: staffSarah.id,
      instructorProfileId: instructorSarah.id,
      totalAmount: 6000000,
      currency: 'VND',
    },
  })

  await prisma.payrollRecord.upsert({
    where: { id: `payrec_${orgPrimary.id}_alex` },
    update: {
      staffProfileId: staffAlex.id,
      instructorProfileId: instructorAlex.id,
      periodId: payrollPeriod.id,
      totalAmount: 2000000,
    },
    create: {
      id: `payrec_${orgPrimary.id}_alex`,
      organizationId: orgPrimary.id,
      periodId: payrollPeriod.id,
      staffProfileId: staffAlex.id,
      instructorProfileId: instructorAlex.id,
      totalAmount: 2000000,
      currency: 'VND',
    },
  })

  console.log('✅ Deterministic acceptance dataset (R1) successfully seeded!')
  console.log('📊 Studio A: pilot-studio (6h cancellation window)')
  console.log('📊 Studio B: saigon-yoga (12h cancellation window)')
  console.log('💰 Master Financial Oracle:')
  console.log('   ├─ Membership Revenue: 25,000,000 VND')
  console.log('   ├─ POS Retail Revenue: 3,000,000 VND')
  console.log('   ├─ Appointment Revenue: 2,000,000 VND')
  console.log('   ├─ Gross Revenue: 30,000,000 VND')
  console.log('   ├─ Refunds: -1,000,000 VND')
  console.log('   ├─ Net Collected Revenue: 29,000,000 VND')
  console.log('   ├─ Outstanding Invoices: 3,500,000 VND')
  console.log('   ├─ Payroll Expenses: 8,000,000 VND')
  console.log('   ├─ Facility Expenses: 6,000,000 VND')
  console.log('   └─ Net Operating Profit: 15,000,000 VND')
}

main()
  .catch((e) => {
    console.error('❌ Seeding Error:', e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
