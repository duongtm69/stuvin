/**
 * packages/db/src/seed-production-system.ts
 *
 * ISOLATED DEMO SYSTEM SEEDER
 *
 * Comprehensive, realistic, 100% production-standard seed data across:
 * 1. Platform Admin (5 personas: SuperAdmin, Ops, Finance, Support, SecOps)
 * 2. Primary Studio "PUSW Yoga & Pilates Boutique" (slug: pusw)
 *    - All 4 Internal Studio Roles: ADMIN, OPERATOR, FRONT_DESK, INSTRUCTOR
 *    - Multi-location (Q.1 Bitexco, Q.2 Thao Dien), Rooms, Spot Layouts
 *    - Real Class Catalog: Pilates Reformer, Vinyasa, Yin & Sound Bath, Barre, Hatha
 *    - Sessions across Past (with Attendance), Today (Morning, Noon, Evening), Future
 *    - Offerings & Pricing (Unlimited, 10-Class Pack, Trial Pass, Drop-in)
 *    - Real Customers with Portals & Entitlements (VIP, Credit Pack, Trial, Expired)
 *    - Front-desk POS Catalog, Orders, Inventory, VietQR Invoices
 *    - Instructor Pay Rates & Payroll Periods
 *    - CRM Leads Pipeline & Conversations
 * 3. Secondary Studio "Saigon Yoga Flow" (slug: saigon-yoga)
 *    - Verifies zero-leakage multi-tenant RLS isolation
 *
 * Usage:
 *   STUVIN_DEMO_SEED_CONFIRM=<isolated-db-name> pnpm --filter @stuvin/db db:seed:demo
 */

import {
  PrismaClient,
  Prisma,
  type Role,
  type WorkspaceRole,
  type PosOrderStatus,
  type AttendanceStatus,
  type ClassSessionStatus,
  type ClassScheduleStatus,
  type OfferingType,
  type OfferingStatus,
  type PricingModel,
  type OfferingPriceStatus,
  type EntitlementStatus,
  type PayRateType,
  type LeadStatus,
  type LeadLifecycleStatus,
  type StageTerminalType,
  type PipelineStatus,
  type InventoryStatus,
  type AppointmentStatus,
} from '@prisma/client'
import bcrypt from 'bcryptjs'
import crypto from 'node:crypto'
import { seedPlatformRbac } from './seed-platform-rbac'
import { seedCanonicalPlanQuotas } from './seed-plan-quotas'
import { assertDemoSeedSafe } from './demo-seed-guard'

const prisma = new PrismaClient()

// Per-run credentials for isolated demo personas only.
const MASTER_TEST_PASSWORD = process.env.STUVIN_DEMO_SEED_PASSWORD || crypto.randomBytes(24).toString('base64url')

export function assertSeedSafe(env: NodeJS.ProcessEnv = process.env): void {
  assertDemoSeedSafe(env)
}

async function ensureCredentialAccount(userId: string, email: string, passwordHash: string) {
  const existing = await prisma.account.findFirst({
    where: { userId, providerId: 'credential' },
  })
  if (existing) {
    await prisma.account.update({
      where: { id: existing.id },
      data: { password: passwordHash, accountId: email, updatedAt: new Date() },
    })
  } else {
    await prisma.account.create({
      data: {
        id: `acc_${userId}`,
        userId,
        accountId: email,
        providerId: 'credential',
        password: passwordHash,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    })
  }
}

async function upsertUser(id: string, email: string, name: string, isSuperAdmin: boolean = false) {
  const existingByEmail = await prisma.user.findUnique({ where: { email } })
  if (existingByEmail) {
    return prisma.user.update({
      where: { id: existingByEmail.id },
      data: { name, isSuperAdmin, emailVerified: true },
    })
  }

  const existingById = await prisma.user.findUnique({ where: { id } })
  if (existingById) {
    return prisma.user.update({
      where: { id },
      data: { email, name, isSuperAdmin, emailVerified: true },
    })
  }

  return prisma.user.create({
    data: { id, email, name, isSuperAdmin, emailVerified: true },
  })
}

export async function seedProductionSystem() {
  assertSeedSafe()
  console.log('🚀 Starting STUVIN isolated demo seeding...\n')

  const passwordHash = await bcrypt.hash(MASTER_TEST_PASSWORD, 10)

  // =========================================================================
  // 1. PLATFORM RBAC & PLATFORM ADMIN PERSONAS
  // =========================================================================
  console.log('📦 1. Seeding Platform RBAC and Platform Admin personas...')
  await seedPlatformRbac()
  await seedCanonicalPlanQuotas(prisma)

  const platformRoles = await prisma.platformRole.findMany()
  const roleMap = new Map(platformRoles.map((r) => [r.name, r.id]))

  const platformAdmins = [
    {
      id: 'usr_plt_super_admin',
      email: 'admin@stuvin.com',
      name: 'Trần Quốc Tuấn (Founder & Super Admin)',
      isSuperAdmin: true,
      roleName: 'SUPER_ADMIN',
    },
    {
      id: 'usr_plt_ops_admin',
      email: 'ops.admin@stuvin.com',
      name: 'Lê Thị Thảo (Operations Lead)',
      isSuperAdmin: false,
      roleName: 'OPERATIONS_ADMIN',
    },
    {
      id: 'usr_plt_finance_admin',
      email: 'finance.admin@stuvin.com',
      name: 'Nguyễn Đình Dũng (Finance Director)',
      isSuperAdmin: false,
      roleName: 'FINANCE_ADMIN',
    },
    {
      id: 'usr_plt_support_admin',
      email: 'support.admin@stuvin.com',
      name: 'Phạm Minh Hùng (Customer Support Specialist)',
      isSuperAdmin: false,
      roleName: 'SUPPORT_ADMIN',
    },
    {
      id: 'usr_plt_security_admin',
      email: 'security.admin@stuvin.com',
      name: 'Đặng Văn Long (Chief Information Security Officer)',
      isSuperAdmin: false,
      roleName: 'SECURITY_ADMIN',
    },
  ]

  for (const adm of platformAdmins) {
    const user = await upsertUser(adm.id, adm.email, adm.name, adm.isSuperAdmin)

    await ensureCredentialAccount(user.id, adm.email, passwordHash)

    const targetRoleId = roleMap.get(adm.roleName)
    if (targetRoleId) {
      await prisma.platformRoleAssignment.upsert({
        where: {
          userId_roleId: {
            userId: user.id,
            roleId: targetRoleId,
          },
        },
        update: {},
        create: {
          userId: user.id,
          roleId: targetRoleId,
          assignedBy: 'system-seed',
        },
      })
    }
  }
  console.log('  ✅ 5 Platform Admin accounts ready (admin@stuvin.com, ops, finance, support, security)')

  // =========================================================================
  // 2. PRIMARY STUDIO "PUSW YOGA & PILATES BOUTIQUE" (slug: pusw)
  // =========================================================================
  console.log('\n🏢 2. Provisioning Primary Studio "PUSW Yoga & Pilates Boutique"...')

  const PUSW_ORG_ID = 'cmuxknj6c0000i1ww2vd2eq6z'
  const PUSW_SLUG = 'pusw'

  const puswOrg = await prisma.organization.upsert({
    where: { slug: PUSW_SLUG },
    update: {
      name: 'PUSW Yoga & Pilates Boutique',
      planTier: 'ENTERPRISE',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      settings: {
        business: {
          name: 'PUSW Yoga & Pilates Boutique',
          legalName: 'Công Ty TNHH PUSW Fitness and Wellness',
          taxId: '0317899888',
          phone: '0909123456',
          hotline: '02838229988',
          email: 'pusw@stuvin.com',
          address: 'Tầng 3, Tòa nhà Bitexco Financial, 02 Hải Triều, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh',
          openingHours: 'Thứ 2 - Chủ Nhật: 06:00 - 21:30',
          website: 'https://pusw.vn',
          instagram: '@pusw.boutique',
          facebook: 'fb.com/puswboutique',
          bio: 'Không gian luyện tập Yoga & Pilates Reformer chuẩn quốc tế tọa lạc ngay trung tâm Quận 1. Với trang thiết bị cao cấp, không gian tĩnh lặng tràn ngập ánh sáng tự nhiên và đội ngũ huấn luyện viên chứng chỉ quốc tế, PUSW là nơi đánh thức năng lượng và phục hồi thân tâm toàn diện.',
          amenities: [
            'Phòng tập chuẩn quốc tế',
            'Máy Pilates Reformer cao cấp',
            'Thảm tập Manduka chuyên dụng',
            'Phòng tắm nước nóng & khăn tắm miễn phí',
            'Tủ locker khóa từ thông minh',
            'Quầy Detox bar & nước ion kiềm',
            'Bãi đỗ xe ô tô & xe máy an toàn',
          ],
        },
        brand: {
          primaryColor: '#6366f1',
          logo: 'https://pub-7f62d99a9e4a4498baa254d75be64807.r2.dev/logos/pusw/logo-1790428543787-8l3x1x.webp',
          coverImage: 'https://images.unsplash.com/photo-1545205597-3d9d02c29597?auto=format&fit=crop&w=1200&q=80',
        },
        vietqr: {
          bankCode: 'MB',
          bankName: 'Ngân hàng TMCP Quân Đội (MB Bank)',
          accountNumber: '9999088888',
          accountHolder: 'CTY TNHH PUSW FITNESS AND WELLNESS',
          template: 'compact2',
        },
        policies: {
          cancellationHours: 2,
          lateCancelFee: 50000,
          noShowFee: 100000,
          waiverRequired: true,
        },
        appointmentBoards: [
          {
            id: 'board_pusw_rental',
            name: 'Room rental',
            slotInterval: 30,
            color: '#4F46E5',
            serviceIds: [
              'off_pusw_space_rental_1hr',
              'off_pusw_space_rental_2hr',
              'off_pusw_space_rental_3hr',
              'off_pusw_space_rental_3hr_plus',
            ],
          },
          {
            id: 'board_pusw_private_yoga',
            name: 'Private Yoga',
            slotInterval: 60,
            color: '#059669',
            serviceIds: ['off_pusw_priv_yoga_1on1'],
          },
          {
            id: 'board_pusw_reformer_vip',
            name: 'Reformer 1:1 VIP',
            slotInterval: 60,
            color: '#D97706',
            serviceIds: [
              'cmv197a86000bi11blxm04x2p',
              'cmv197a8o000ei11bm1i9zr2v',
            ],
          },
          {
            id: 'board_pusw_corporate',
            name: 'Corporate Event',
            slotInterval: 60,
            color: '#7C3AED',
            serviceIds: ['off_pusw_corp_wellness'],
          },
        ],
      },
    },
    create: {
      id: PUSW_ORG_ID,
      name: 'PUSW Yoga & Pilates Boutique',
      slug: PUSW_SLUG,
      planTier: 'ENTERPRISE',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      settings: {
        business: {
          name: 'PUSW Yoga & Pilates Boutique',
          legalName: 'Công Ty TNHH PUSW Fitness and Wellness',
          taxId: '0317899888',
          phone: '0909123456',
          hotline: '02838229988',
          email: 'pusw@stuvin.com',
          address: 'Tầng 3, Tòa nhà Bitexco Financial, 02 Hải Triều, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh',
          openingHours: 'Thứ 2 - Chủ Nhật: 06:00 - 21:30',
          website: 'https://pusw.vn',
          instagram: '@pusw.boutique',
          facebook: 'fb.com/puswboutique',
          bio: 'Không gian luyện tập Yoga & Pilates Reformer chuẩn quốc tế tọa lạc ngay trung tâm Quận 1. Với trang thiết bị cao cấp, không gian tĩnh lặng tràn ngập ánh sáng tự nhiên và đội ngũ huấn luyện viên chứng chỉ quốc tế, PUSW là nơi đánh thức năng lượng và phục hồi thân tâm toàn diện.',
          amenities: [
            'Phòng tập chuẩn quốc tế',
            'Máy Pilates Reformer cao cấp',
            'Thảm tập Manduka chuyên dụng',
            'Phòng tắm nước nóng & khăn tắm miễn phí',
            'Tủ locker khóa từ thông minh',
            'Quầy Detox bar & nước ion kiềm',
            'Bãi đỗ xe ô tô & xe máy an toàn',
          ],
        },
        brand: {
          primaryColor: '#6366f1',
          logo: 'https://pub-7f62d99a9e4a4498baa254d75be64807.r2.dev/logos/pusw/logo-1790428543787-8l3x1x.webp',
        },
        vietqr: {
          bankCode: 'MB',
          bankName: 'Ngân hàng TMCP Quân Đội (MB Bank)',
          accountNumber: '9999088888',
          accountHolder: 'CTY TNHH PUSW FITNESS AND WELLNESS',
          template: 'compact2',
        },
        appointmentBoards: [
          {
            id: 'board_pusw_rental',
            name: 'Room rental',
            slotInterval: 30,
            color: '#4F46E5',
            serviceIds: [
              'off_pusw_space_rental_1hr',
              'off_pusw_space_rental_2hr',
              'off_pusw_space_rental_3hr',
              'off_pusw_space_rental_3hr_plus',
            ],
          },
          {
            id: 'board_pusw_private_yoga',
            name: 'Private Yoga',
            slotInterval: 60,
            color: '#059669',
            serviceIds: ['off_pusw_priv_yoga_1on1'],
          },
          {
            id: 'board_pusw_reformer_vip',
            name: 'Reformer 1:1 VIP',
            slotInterval: 60,
            color: '#D97706',
            serviceIds: [
              'cmv197a86000bi11blxm04x2p',
              'cmv197a8o000ei11bm1i9zr2v',
            ],
          },
          {
            id: 'board_pusw_corporate',
            name: 'Corporate Event',
            slotInterval: 60,
            color: '#7C3AED',
            serviceIds: ['off_pusw_corp_wellness'],
          },
        ],
      },
    },
  })

  // Activate core apps & feature flags for pusw
  const CORE_APPS = [
    'app-classes',
    'app-appointments',
    'app-pos',
    'app-self-checkin',
    'app-payroll',
    'app-inbox',
    'app-marketing',
    'app-community',
    'app-media',
    'app-loyalty',
  ]
  for (const appId of CORE_APPS) {
    await prisma.appActivation.upsert({
      where: {
        organizationId_appId: {
          organizationId: puswOrg.id,
          appId,
        },
      },
      update: {},
      create: {
        organizationId: puswOrg.id,
        appId,
        activatedBy: 'seed',
      },
    })
  }

  const FLAGS = [
    'feature_offerings_enabled',
    'feature_appointments_enabled',
    'feature_inbox_enabled',
    'feature_community_enabled',
    'feature_media_library_enabled',
    'feature_mobile_push_enabled',
    'feature_mobile_qr_attendance_enabled',
    'ai_assistant',
    'advanced_reports',
  ]
  for (const key of FLAGS) {
    await prisma.featureFlag.upsert({
      where: {
        organizationId_key: {
          organizationId: puswOrg.id,
          key,
        },
      },
      update: { enabled: true },
      create: {
        organizationId: puswOrg.id,
        key,
        enabled: true,
      },
    })
  }

  // Workspace for pusw
  const puswWorkspace = await prisma.workspace.upsert({
    where: { id: `ws_${puswOrg.id}` },
    update: {
      name: puswOrg.name,
      slug: puswOrg.slug,
      avatarUrl: 'https://pub-7f62d99a9e4a4498baa254d75be64807.r2.dev/logos/pusw/logo-1790428543787-8l3x1x.webp',
    },
    create: {
      id: `ws_${puswOrg.id}`,
      type: 'STUDIO',
      name: puswOrg.name,
      slug: puswOrg.slug,
      organizationId: puswOrg.id,
      avatarUrl: 'https://pub-7f62d99a9e4a4498baa254d75be64807.r2.dev/logos/pusw/logo-1790428543787-8l3x1x.webp',
    },
  })

  // Role permissions for Studio
  const adminPermissions = [
    '*',
    'org.admin',
    'student.read', 'student.write', 'student.delete',
    'customer.read', 'customer.write', 'customer.manage', 'customer.delete',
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
    'inbox.read', 'inbox.reply', 'inbox.manage', 'inbox.internal_note', 'inbox.assign',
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

  const operatorPermissions = adminPermissions.filter((p) => !isSettings(p))
  const frontDeskPermissions = [
    'customer.read', 'customer.write', 'customer.manage',
    'student.read', 'student.write',
    'class.read', 'class.write',
    'attendance.read', 'attendance.write',
    'appointment.read', 'appointment.write',
    'pos.read', 'pos.write',
    'inventory.read',
    'membership.read', 'membership.write',
    'inbox.read', 'inbox.reply', 'inbox.assign',
    'lead.read', 'lead.write',
    'offering.read', 'pricing.read',
    'location.read', 'room.read', 'spot_layout.read',
    'notification.read',
  ]
  const instructorPermissions = [
    'class.read',
    'appointment.read', 'appointment.write',
    'attendance.read', 'attendance.write',
    'customer.read', 'student.read',
    'offering.read', 'location.read', 'room.read',
    'notification.read',
  ]

  const permissions: Array<{ role: Role; permissionKey: string }> = [
    ...adminPermissions.map((k) => ({ role: 'ADMIN' as Role, permissionKey: k })),
    ...operatorPermissions.map((k) => ({ role: 'OPERATOR' as Role, permissionKey: k })),
    ...frontDeskPermissions.map((k) => ({ role: 'FRONT_DESK' as Role, permissionKey: k })),
    ...instructorPermissions.map((k) => ({ role: 'INSTRUCTOR' as Role, permissionKey: k })),
  ]
  await prisma.rolePermission.createMany({ data: permissions, skipDuplicates: true })

  // =========================================================================
  // 3. STUDIO TEAM PERSONAS & ROLES (ADMIN, OPERATOR, FRONT_DESK, INSTRUCTORS)
  // =========================================================================
  console.log('👥 3. Seeding Studio Staff, Instructors, and Role Memberships...')

  const studioPersonas = [
    {
      id: 'usr_pusw_owner',
      email: 'pusw@stuvin.com',
      name: 'Trịnh Văn Dương (Chủ Studio)',
      role: 'ADMIN' as Role,
      workspaceRole: 'OWNER' as WorkspaceRole,
      staffId: 'stf_pusw_owner',
      phone: '0909123456',
    },
    {
      id: 'usr_pusw_operator',
      email: 'operator@stuvin.com',
      name: 'Nguyễn Lan Anh (Quản Lý Vận Hành)',
      role: 'OPERATOR' as Role,
      workspaceRole: 'MANAGER' as WorkspaceRole,
      staffId: 'stf_pusw_operator',
      phone: '0909876543',
    },
    {
      id: 'usr_pusw_frontdesk',
      email: 'frontdesk@stuvin.com',
      name: 'Võ Thị Mai (Lễ Tân Tiếp Đón)',
      role: 'FRONT_DESK' as Role,
      workspaceRole: 'STAFF' as WorkspaceRole,
      staffId: 'stf_pusw_frontdesk',
      phone: '0909333444',
    },
    {
      id: 'usr_pusw_ins_huong',
      email: 'huong.tran@stuvin.com',
      name: 'Trần Mai Hương (HLV Trưởng Pilates)',
      role: 'INSTRUCTOR' as Role,
      workspaceRole: 'INSTRUCTOR' as WorkspaceRole,
      staffId: 'stf_pusw_huong',
      instructorId: 'ins_pusw_huong',
      phone: '0909654321',
      specialties: ['Pilates Reformer', 'Cadillac', 'Core Strength', 'Rehabilitation'],
      bio: 'HLV chứng chỉ Quốc tế PMA Pilates & Merrithew STOTT Pilates với hơn 7 năm kinh nghiệm giảng dạy chuyên sâu về chỉnh vóc dáng và phục hồi cột sống.',
      avatarUrl: 'https://images.unsplash.com/photo-1594381898411-846e7d193883?auto=format&fit=crop&w=400&q=80',
    },
    {
      id: 'usr_pusw_ins_nam',
      email: 'nam.le@stuvin.com',
      name: 'Lê Hoàng Nam (Master HLV Yoga)',
      role: 'INSTRUCTOR' as Role,
      workspaceRole: 'INSTRUCTOR' as WorkspaceRole,
      staffId: 'stf_pusw_nam',
      instructorId: 'ins_pusw_nam',
      phone: '0909988776',
      specialties: ['Vinyasa Flow', 'Power Yoga', 'Sound Bath', 'Pranayama'],
      bio: 'Bậc thầy Yoga RYT-500 Yoga Alliance. Tốt nghiệp khóa tu tập chuyên sâu tại Rishikesh (Ấn Độ), chuyên gia trị liệu chuông xoay Himalaya giúp thư giãn sâu.',
      avatarUrl: 'https://images.unsplash.com/photo-1545205597-3d9d02c29597?auto=format&fit=crop&w=400&q=80',
    },
    {
      id: 'usr_pusw_ins_chau',
      email: 'chau.do@stuvin.com',
      name: 'Đỗ Minh Châu (HLV Barre & Dance)',
      role: 'INSTRUCTOR' as Role,
      workspaceRole: 'INSTRUCTOR' as WorkspaceRole,
      staffId: 'stf_pusw_chau',
      instructorId: 'ins_pusw_chau',
      phone: '0909555666',
      specialties: ['Barre Burn', 'Hatha Yoga', 'Contemporary Dance', 'Yin Yoga'],
      bio: 'Tốt nghiệp Học viện Múa TP.HCM và Chứng chỉ Huấn luyện viên Barre Quốc tế. Phong cách giảng dạy trẻ trung, truyền cảm hứng và giàu năng lượng tích cực.',
      avatarUrl: 'https://images.unsplash.com/photo-1518611012118-696072aa579a?auto=format&fit=crop&w=400&q=80',
    },
  ]

  for (const p of studioPersonas) {
    const user = await upsertUser(p.id, p.email, p.name, false)

    await ensureCredentialAccount(user.id, p.email, passwordHash)

    await prisma.membership.upsert({
      where: {
        userId_organizationId: {
          userId: user.id,
          organizationId: puswOrg.id,
        },
      },
      update: { role: p.role },
      create: {
        organizationId: puswOrg.id,
        userId: user.id,
        role: p.role,
      },
    })

    await prisma.userWorkspace.upsert({
      where: {
        userId_workspaceId_role: {
          userId: user.id,
          workspaceId: puswWorkspace.id,
          role: p.workspaceRole,
        },
      },
      update: { status: 'ACTIVE' },
      create: {
        userId: user.id,
        workspaceId: puswWorkspace.id,
        role: p.workspaceRole,
        status: 'ACTIVE',
      },
    })

    const staff = await prisma.staffProfile.upsert({
      where: { id: p.staffId },
      update: { fullName: p.name, email: p.email, phone: p.phone, status: 'ACTIVE', userId: user.id },
      create: {
        id: p.staffId,
        organizationId: puswOrg.id,
        userId: user.id,
        fullName: p.name,
        email: p.email,
        phone: p.phone,
        status: 'ACTIVE',
      },
    })

    if (p.instructorId) {
      await prisma.instructorProfile.upsert({
        where: { id: p.instructorId },
        update: {
          fullName: p.name,
          bio: p.bio,
          specialties: p.specialties || [],
          status: 'ACTIVE',
          userId: user.id,
          staffProfileId: staff.id,
        },
        create: {
          id: p.instructorId,
          organizationId: puswOrg.id,
          userId: user.id,
          staffProfileId: staff.id,
          fullName: p.name,
          bio: p.bio,
          specialties: p.specialties || [],
          status: 'ACTIVE',
        },
      })
    }
  }
  console.log('  ✅ 6 Studio Team accounts created (Owner, Operator, FrontDesk, 3 Instructors)')

  // =========================================================================
  // 4. LOCATIONS, ROOMS & SPOT LAYOUTS
  // =========================================================================
  console.log('📍 4. Seeding Locations, Rooms and Spot Layouts...')

  // Location 1: District 1
  const locQ1 = await prisma.location.upsert({
    where: { id: 'loc_pusw_q1' },
    update: {
      name: 'Cơ Sở 1 - Bến Nghé (Quận 1)',
      address: '02 Hải Triều, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh',
    },
    create: {
      id: 'loc_pusw_q1',
      organizationId: puswOrg.id,
      name: 'Cơ Sở 1 - Bến Nghé (Quận 1)',
      address: '02 Hải Triều, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh',
    },
  })

  // Location 2: District 2
  const locQ2 = await prisma.location.upsert({
    where: { id: 'loc_pusw_q2' },
    update: {
      name: 'Cơ Sở 2 - Thảo Điền (Quận 2)',
      address: '28 Xuân Thủy, P. Thảo Điền, TP. Thủ Đức, TP. Hồ Chí Minh',
    },
    create: {
      id: 'loc_pusw_q2',
      organizationId: puswOrg.id,
      name: 'Cơ Sở 2 - Thảo Điền (Quận 2)',
      address: '28 Xuân Thủy, P. Thảo Điền, TP. Thủ Đức, TP. Hồ Chí Minh',
    },
  })

  // Rooms
  const roomLotus = await prisma.room.upsert({
    where: { id: 'room_pusw_lotus' },
    update: { name: 'Phòng Lotus - Yoga & Dance', capacity: 15, locationId: locQ1.id },
    create: {
      id: 'room_pusw_lotus',
      organizationId: puswOrg.id,
      locationId: locQ1.id,
      name: 'Phòng Lotus - Yoga & Dance',
      capacity: 15,
    },
  })

  const roomReformer = await prisma.room.upsert({
    where: { id: 'room_pusw_reformer' },
    update: { name: 'Phòng Core - Pilates Reformer', capacity: 8, locationId: locQ1.id },
    create: {
      id: 'room_pusw_reformer',
      organizationId: puswOrg.id,
      locationId: locQ1.id,
      name: 'Phòng Core - Pilates Reformer',
      capacity: 8,
    },
  })

  const roomVip = await prisma.room.upsert({
    where: { id: 'room_pusw_vip' },
    update: { name: 'Phòng VIP Suite - Kèm 1:1', capacity: 2, locationId: locQ1.id },
    create: {
      id: 'room_pusw_vip',
      organizationId: puswOrg.id,
      locationId: locQ1.id,
      name: 'Phòng VIP Suite - Kèm 1:1',
      capacity: 2,
    },
  })

  const roomZen = await prisma.room.upsert({
    where: { id: 'room_pusw_zen' },
    update: { name: 'Phòng Zen Flow - Garden Studio', capacity: 12, locationId: locQ2.id },
    create: {
      id: 'room_pusw_zen',
      organizationId: puswOrg.id,
      locationId: locQ2.id,
      name: 'Phòng Zen Flow - Garden Studio',
      capacity: 12,
    },
  })

  // Spot layout for Reformer Room (8 spots, 2 rows x 4 columns)
  const spotLayoutReformer = await prisma.spotLayout.upsert({
    where: { id: 'spt_lay_pusw_reformer' },
    update: { name: 'Sơ Đồ Máy Reformer (8 Máy)', version: 1, status: 'ACTIVE' },
    create: {
      id: 'spt_lay_pusw_reformer',
      organizationId: puswOrg.id,
      roomId: roomReformer.id,
      name: 'Sơ Đồ Máy Reformer (8 Máy)',
      version: 1,
      status: 'ACTIVE',
    },
  })

  for (let i = 1; i <= 8; i++) {
    const row = Math.ceil(i / 4)
    const col = ((i - 1) % 4) + 1
    await prisma.spot.upsert({
      where: { id: `spot_pusw_ref_${i}` },
      update: { label: `Máy ${i}`, ordering: i, x: col, y: row },
      create: {
        id: `spot_pusw_ref_${i}`,
        organizationId: puswOrg.id,
        spotLayoutId: spotLayoutReformer.id,
        label: `Máy ${i}`,
        ordering: i,
        x: col,
        y: row,
      },
    })
  }

  // Spot layout for Lotus Room (15 mats, 3 rows x 5 columns)
  const spotLayoutLotus = await prisma.spotLayout.upsert({
    where: { id: 'spt_lay_pusw_lotus' },
    update: { name: 'Sơ Đồ Thảm Yoga (15 Thảm)', version: 1, status: 'ACTIVE' },
    create: {
      id: 'spt_lay_pusw_lotus',
      organizationId: puswOrg.id,
      roomId: roomLotus.id,
      name: 'Sơ Đồ Thảm Yoga (15 Thảm)',
      version: 1,
      status: 'ACTIVE',
    },
  })

  for (let i = 1; i <= 15; i++) {
    const row = Math.ceil(i / 5)
    const col = ((i - 1) % 5) + 1
    await prisma.spot.upsert({
      where: { id: `spot_pusw_mat_${i}` },
      update: { label: `Thảm ${i}`, ordering: i, x: col, y: row },
      create: {
        id: `spot_pusw_mat_${i}`,
        organizationId: puswOrg.id,
        spotLayoutId: spotLayoutLotus.id,
        label: `Thảm ${i}`,
        ordering: i,
        x: col,
        y: row,
      },
    })
  }
  console.log('  ✅ Locations, Rooms and Spot Grids successfully seeded')

  // =========================================================================
  // 5. OFFERINGS & PRICING
  // =========================================================================
  console.log('💳 5. Seeding Authentic Offerings and Pricing...')

  const offeringsData = [
    {
      id: 'off_pusw_gold_unlimited',
      name: 'Gói Hội Viên Vàng - Unlimited 1 Tháng',
      description: 'Tập không giới hạn tất cả các lớp Yoga, Barre và Dance trong vòng 30 ngày. Miễn phí nước detox và khăn tắm.',
      type: 'MEMBERSHIP' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 2500000,
      days: 30,
    },
    {
      id: 'off_pusw_platinum_all_access',
      name: 'Gói Hội Viên Bạch Kim - All Access 3 Tháng',
      description: 'Đặc quyền luyện tập toàn diện cả Yoga và Pilates Reformer trong 90 ngày. Tặng kèm 2 buổi Private 1:1 cùng Master HLV.',
      type: 'MEMBERSHIP' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 6500000,
      days: 90,
    },
    {
      id: 'off_pusw_pack_10_yoga',
      name: 'Thẻ 10 Buổi Yoga & Mat Pilates',
      description: 'Thẻ tập 10 buổi linh hoạt thời gian, hạn sử dụng 60 ngày. Trừ 1 credit cho mỗi buổi tham gia.',
      type: 'CREDIT_PACK' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 1800000,
      days: 60,
    },
    {
      id: 'off_pusw_pack_20_reformer',
      name: 'Thẻ 20 Buổi Pilates Reformer Cao Cấp',
      description: 'Thẻ tập 20 buổi chuyên sâu máy Reformer cùng HLV chứng chỉ Quốc tế. Hạn sử dụng 90 ngày.',
      type: 'CREDIT_PACK' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 5600000,
      days: 90,
    },
    {
      id: 'off_pusw_trial_3_passes',
      name: 'Gói Trải Nghiệm Khách Mới - 3 Buổi Thử Sức',
      description: 'Gói ưu đãi đặc biệt dành cho khách hàng lần đầu làm quen với STUVIN. Trải nghiệm 3 buổi bất kỳ trong 14 ngày.',
      type: 'INTRO_OFFER' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 299000,
      days: 14,
    },
    {
      id: 'off_pusw_dropin_yoga',
      name: 'Vé Tập Lẻ 1 Buổi Yoga (Single Class)',
      description: 'Vé tập 1 buổi đơn lẻ lớp Yoga bất kỳ trong ngày.',
      type: 'CLASS' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 220000,
      days: 1,
    },
    {
      id: 'off_pusw_dropin_reformer',
      name: 'Vé Tập Lẻ 1 Buổi Pilates Reformer',
      description: 'Vé tập 1 buổi đơn lẻ lớp Pilates Reformer 60 phút.',
      type: 'CLASS' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 350000,
      days: 1,
    },
    // Authentic STUVIN Appointment Services (100% Production Parity)
    {
      id: 'off_pusw_space_rental_3hr_plus',
      name: '3hr+ Private Rental',
      description: '[Space Rental] Please contact us for more information!\n\nThank you,\nThe Green Room Team 🌿\nhello@thegreenroomyoga.com',
      type: 'SERVICE' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 6000000,
      days: 1,
    },
    {
      id: 'off_pusw_space_rental_1hr',
      name: '1hr Private Rental',
      description: '[Space Rental] Rent the space for your private event, practice',
      type: 'SERVICE' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 2500000,
      days: 1,
    },
    {
      id: 'off_pusw_space_rental_2hr',
      name: '2hr Private Rental',
      description: '[Space Rental] Rent the space for your private event, practice',
      type: 'SERVICE' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 5000000,
      days: 1,
    },
    {
      id: 'off_pusw_space_rental_3hr',
      name: '3hr Private Rental',
      description: '[Space Rental] Rent the space for your private event, practice',
      type: 'SERVICE' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 6000000,
      days: 1,
    },
    {
      id: 'off_pusw_corp_wellness',
      name: 'Corporate Event',
      description: '[Corporate Event] Customized wellness session for corporate teams and organizations.',
      type: 'SERVICE' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 5000000,
      days: 1,
    },
    {
      id: 'off_pusw_priv_yoga_1on1',
      name: 'Private Yoga (1-on-1 or group)',
      description: '[Private Yoga (1-on-1 or group)] Personalized alignment, posture therapy and individual sequence.',
      type: 'SERVICE' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 1800000,
      days: 1,
    },
  ]

  for (const off of offeringsData) {
    const offering = await prisma.offering.upsert({
      where: { id: off.id },
      update: {
        name: off.name,
        description: off.description,
        type: off.type,
        status: off.status,
      },
      create: {
        id: off.id,
        organizationId: puswOrg.id,
        name: off.name,
        description: off.description,
        type: off.type,
        status: off.status,
      },
    })

    await prisma.offeringPrice.upsert({
      where: { id: `prc_${off.id}` },
      update: {
        amount: off.price,
        currency: 'VND',
        status: 'ACTIVE' as OfferingPriceStatus,
      },
      create: {
        id: `prc_${off.id}`,
        organizationId: puswOrg.id,
        offeringId: offering.id,
        amount: off.price,
        currency: 'VND',
        pricingModel: 'FLAT_FEE' as PricingModel,
        status: 'ACTIVE' as OfferingPriceStatus,
        effectiveFrom: new Date(Date.now() - 30 * 86400000),
      },
    })
  }
  console.log('  ✅ 13 Offerings and Prices seeded (Unlimited, Packs, Trial, Single Drop-ins, Services)')

  // =========================================================================
  // 6. CUSTOMER PROFILES, PORTAL ACCESS & ENTITLEMENTS
  // =========================================================================
  console.log('🧘 6. Seeding Customers, Portal Access, and Membership Entitlements...')

  const customerPersonas = [
    {
      id: 'usr_cust_yen',
      profileId: 'cp_pusw_yen',
      email: 'yen.nguyen@stuvin.com',
      name: 'Nguyễn Hoàng Yến (VIP Unlimited)',
      phone: '0903123456',
      offeringId: 'off_pusw_gold_unlimited',
      credits: 999,
      validDays: 30,
      hasWaiver: true,
      status: 'ACTIVE',
    },
    {
      id: 'usr_cust_minh',
      profileId: 'cp_pusw_minh',
      email: 'minh.tran@stuvin.com',
      name: 'Trần Đức Minh (Thẻ 10 Buổi)',
      phone: '0918234567',
      offeringId: 'off_pusw_pack_10_yoga',
      credits: 6,
      validDays: 45,
      hasWaiver: true,
      status: 'ACTIVE',
    },
    {
      id: 'usr_cust_ha',
      profileId: 'cp_pusw_ha',
      email: 'ha.le@stuvin.com',
      name: 'Lê Thu Hà (Khách Mới Trial)',
      phone: '0987345678',
      offeringId: 'off_pusw_trial_3_passes',
      credits: 3,
      validDays: 14,
      hasWaiver: false,
      status: 'ACTIVE',
    },
    {
      id: 'usr_cust_bao',
      profileId: 'cp_pusw_bao',
      email: 'bao.pham@stuvin.com',
      name: 'Phạm Quốc Bảo (Thẻ Hết Hạn)',
      phone: '0934567890',
      offeringId: 'off_pusw_pack_10_yoga',
      credits: 0,
      validDays: -5, // expired 5 days ago
      hasWaiver: true,
      status: 'EXPIRED',
    },
    {
      id: 'usr_cust_mai',
      profileId: 'cp_pusw_mai',
      email: 'mai.bui@stuvin.com',
      name: 'Bùi Tuyết Mai (Phụ Huynh)',
      phone: '0908765432',
      offeringId: 'off_pusw_gold_unlimited',
      credits: 999,
      validDays: 30,
      hasWaiver: true,
      status: 'ACTIVE',
    },
  ]

  for (const c of customerPersonas) {
    const user = await upsertUser(c.id, c.email, c.name, false)

    await ensureCredentialAccount(user.id, c.email, passwordHash)

    const profile = await prisma.customerProfile.upsert({
      where: { id: c.profileId },
      update: { fullName: c.name, email: c.email, phone: c.phone, userId: user.id },
      create: {
        id: c.profileId,
        organizationId: puswOrg.id,
        userId: user.id,
        fullName: c.name,
        email: c.email,
        phone: c.phone,
        status: 'ACTIVE',
      },
    })

    await prisma.customerPortalAccess.upsert({
      where: {
        organizationId_userId_customerProfileId: {
          organizationId: puswOrg.id,
          userId: user.id,
          customerProfileId: profile.id,
        },
      },
      update: { status: 'ACTIVE' },
      create: {
        organizationId: puswOrg.id,
        userId: user.id,
        customerProfileId: profile.id,
        accessRole: 'SELF',
        status: 'ACTIVE',
      },
    })

    await prisma.userWorkspace.upsert({
      where: {
        userId_workspaceId_role: {
          userId: user.id,
          workspaceId: puswWorkspace.id,
          role: 'CUSTOMER' as WorkspaceRole,
        },
      },
      update: { status: 'ACTIVE' },
      create: {
        userId: user.id,
        workspaceId: puswWorkspace.id,
        role: 'CUSTOMER' as WorkspaceRole,
        status: 'ACTIVE',
      },
    })

    // Entitlement
    const validUntil = new Date(Date.now() + c.validDays * 86400000)
    await prisma.entitlement.upsert({
      where: { id: `ent_${c.profileId}` },
      update: {
        remainingCredits: c.credits,
        status: (c.status === 'ACTIVE' ? 'ACTIVE' : 'EXPIRED') as EntitlementStatus,
        validUntil,
      },
      create: {
        id: `ent_${c.profileId}`,
        organizationId: puswOrg.id,
        customerId: profile.id,
        offeringId: c.offeringId,
        initialCredits: c.credits,
        remainingCredits: c.credits,
        status: (c.status === 'ACTIVE' ? 'ACTIVE' : 'EXPIRED') as EntitlementStatus,
        validFrom: new Date(Date.now() - 5 * 86400000),
        validUntil,
      },
    })

    // Signed waiver if marked
    if (c.hasWaiver) {
      await prisma.signedWaiver.upsert({
        where: { id: `wv_${c.profileId}` },
        update: {},
        create: {
          id: `wv_${c.profileId}`,
          organizationId: puswOrg.id,
          participantCustomerProfileId: profile.id,
          signerUserId: user.id,
          signerFullName: c.name,
          signerEmail: c.email,
          waiverType: 'GENERAL',
          waiverTitle: 'Giấy Miễn Trừ Trách Nhiệm Tập Luyện PUSW',
          waiverVersion: 'v1.0',
          contentSnapshot: 'Tôi xác nhận đủ điều kiện sức khỏe tham gia tập luyện...',
          contentHash: crypto.createHash('sha256').update(c.name).digest('hex'),
        },
      })
    }
  }
  console.log('  ✅ 5 Customer personas seeded with active Portal Logins and Entitlements')

  // =========================================================================
  // 7. CLASS SCHEDULES & SESSIONS (PAST, TODAY, FUTURE)
  // =========================================================================
  console.log('📅 7. Seeding Class Schedules and Realistic Sessions...')

  const now = new Date()

  // Helpers to generate local VN dates
  const makeDate = (dayOffset: number, hours: number, minutes: number) => {
    const d = new Date(now)
    d.setDate(d.getDate() + dayOffset)
    d.setHours(hours, minutes, 0, 0)
    return d
  }

  const schedulesDef = [
    {
      id: 'cs_pusw_reformer_align',
      name: 'Pilates Reformer & Core Alignment',
      description: 'Lớp học Pilates Reformer chuyên sâu tăng cường sức mạnh cơ trọng tâm, căn chỉnh cột sống và định hình vóc dáng thon gọn.',
      instructorId: 'ins_pusw_huong',
      roomId: roomReformer.id,
      locationId: locQ1.id,
      capacity: 8,
      rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261231T170000Z',
      fee: 350000,
      classType: 'CLASS',
      tags: ['Pilates', 'Core', 'Reformer'],
    },
    {
      id: 'cs_pusw_vinyasa_morning',
      name: 'Morning Energy Vinyasa Flow',
      description: 'Đánh thức nguồn năng lượng tươi mới mỗi sáng bằng chuỗi chuyển động nhịp nhàng kết hợp kỹ thuật thở Pranayama.',
      instructorId: 'ins_pusw_nam',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      capacity: 15,
      rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261231T170000Z',
      fee: 200000,
      classType: 'CLASS',
      tags: ['Yoga', 'Vinyasa', 'Sáng Sớm'],
    },
    {
      id: 'cs_pusw_yin_soundbath',
      name: 'Yin Yoga & Himalaya Sound Bath Workshop',
      description: 'Thư giãn sâu các tầng cơ khớp qua các tư thế Yin Yoga tĩnh tại kết hợp tần số chữa lành của chuông xoay Tây Tạng.',
      instructorId: 'ins_pusw_nam',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      capacity: 15,
      rrule: 'FREQ=WEEKLY;BYDAY=TU,TH,SU;UNTIL=20261231T170000Z',
      fee: 280000,
      classType: 'WORKSHOP',
      tags: ['Workshop', 'Sound Bath', 'Yin Yoga', 'Trị Liệu'],
    },
    {
      id: 'cs_pusw_barre_burn',
      name: 'Barre Sculpt & Tone Cardio',
      description: 'Sự hòa quyện tuyệt vời giữa múa Ballet, Pilates và Yoga. Đốt cháy calo mạnh mẽ, làm săn chắc đùi, bắp tay và mông.',
      instructorId: 'ins_pusw_chau',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      capacity: 15,
      rrule: 'FREQ=WEEKLY;BYDAY=TU,TH,SA;UNTIL=20261231T170000Z',
      fee: 220000,
      classType: 'CLASS',
      tags: ['Barre', 'Cardio', 'Sculpt'],
    },
    {
      id: 'cs_pusw_hatha_healing',
      name: 'Hatha Yoga Trị Liệu & Cột Sống',
      description: 'Lớp học phù hợp cho dân văn phòng, kéo giãn cơ cổ vai gáy, mở khớp hông và giải tỏa căng thẳng toàn diện.',
      instructorId: 'ins_pusw_chau',
      roomId: roomZen.id,
      locationId: locQ2.id,
      capacity: 12,
      rrule: 'FREQ=WEEKLY;BYDAY=SA,SU;UNTIL=20261231T170000Z',
      fee: 220000,
      classType: 'CLASS',
      tags: ['Hatha Yoga', 'Trị Liệu', 'Cột Sống'],
    },
    {
      id: 'cs_pusw_course_200h',
      name: 'Khóa Học Chuyên Sâu Yoga & Alignment 200H RYT',
      description: 'Khóa đào tạo chuyên sâu về giải phẫu định tuyến, kỹ thuật thở Pranayama và triết lý Yoga chuẩn quốc tế.',
      instructorId: 'ins_pusw_nam',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      capacity: 12,
      rrule: 'FREQ=WEEKLY;BYDAY=SA,SU;UNTIL=20261231T170000Z',
      fee: 15000000,
      classType: 'COURSE',
      tags: ['Course', 'Đào Tạo HLV', '200H RYT', 'Alignment'],
    },
    {
      id: 'cs_pusw_semester_fall',
      name: 'Kỳ Học Chuyển Hóa Cơ Thể & Thân Tâm (Semester Fall 2026)',
      description: 'Chương trình học định kỳ theo học kỳ 12 tuần kết hợp Pilates Reformer, dinh dưỡng và lối sống tỉnh thức trọn vẹn.',
      instructorId: 'ins_pusw_huong',
      roomId: roomReformer.id,
      locationId: locQ1.id,
      capacity: 8,
      rrule: 'FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20261231T170000Z',
      fee: 8500000,
      classType: 'SEMESTER',
      tags: ['Semester', 'Pilates', '12 Tuần', 'Chuyển Hóa'],
    },
    {
      id: 'cs_pusw_private_pt',
      name: 'Pilates Reformer Private VIP Masterclass',
      description: 'Lớp học riêng tư trong không gian VIP sang trọng cùng Master HLV Mai Hương. Link đăng ký được phân phối riêng cho học viên chỉ định.',
      instructorId: 'ins_pusw_huong',
      roomId: roomVip.id,
      locationId: locQ1.id,
      capacity: 4,
      rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261231T170000Z',
      fee: 750000,
      classType: 'PRIVATE_CLASS',
      isPrivate: true,
      tags: ['Private', 'VIP'],
    },
  ]

  for (const s of schedulesDef) {
    await prisma.classSchedule.upsert({
      where: { id: s.id },
      update: {
        name: s.name,
        description: s.description,
        instructorProfileId: s.instructorId,
        roomId: s.roomId,
        locationId: s.locationId,
        maxCapacity: s.capacity,
        recurringRule: s.rrule,
        enrollmentFeeAmount: s.fee,
        enrollmentFeeCurrency: 'VND',
        classType: s.classType || 'CLASS',
        isPrivate: (s as { isPrivate?: boolean }).isPrivate ?? false,
        tags: s.tags || [],
        status: 'SCHEDULED' as ClassScheduleStatus,
      },
      create: {
        id: s.id,
        organizationId: puswOrg.id,
        name: s.name,
        description: s.description,
        instructorProfileId: s.instructorId,
        roomId: s.roomId,
        locationId: s.locationId,
        maxCapacity: s.capacity,
        recurringRule: s.rrule,
        enrollmentFeeAmount: s.fee,
        enrollmentFeeCurrency: 'VND',
        startAt: makeDate(0, 8, 0),
        endAt: makeDate(60, 20, 0),
        classType: s.classType || 'CLASS',
        isPrivate: (s as { isPrivate?: boolean }).isPrivate ?? false,
        tags: s.tags || [],
        status: 'SCHEDULED' as ClassScheduleStatus,
      },
    })
  }

  // Sessions to generate:
  // 1. Yesterday (COMPLETED with AttendanceRecords: PRESENT, ABSENT, LATE)
  // 2. Today:
  //    - Morning 06:30 - 07:30 (COMPLETED)
  //    - Noon 11:45 - 12:45 (SCHEDULED)
  //    - Afternoon 17:45 - 18:45 (SCHEDULED, 6/8 booked)
  //    - Evening 19:15 - 20:30 (SCHEDULED, 4/15 booked)
  // 3. Tomorrow & Next 5 days
  const sessionsToCreate = [
    // Yesterday Morning
    {
      id: 'sess_pusw_yesterday_morning',
      scheduleId: 'cs_pusw_vinyasa_morning',
      startsAt: makeDate(-1, 6, 30),
      endsAt: makeDate(-1, 7, 30),
      status: 'COMPLETED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_pusw_yen', status: 'PRESENT' as AttendanceStatus },
        { customerProfileId: 'cp_pusw_minh', status: 'PRESENT' as AttendanceStatus },
        { customerProfileId: 'cp_pusw_mai', status: 'LATE' as AttendanceStatus, note: 'Trễ 10 phút' },
      ],
    },
    // Yesterday Evening
    {
      id: 'sess_pusw_yesterday_evening',
      scheduleId: 'cs_pusw_reformer_align',
      startsAt: makeDate(-1, 18, 0),
      endsAt: makeDate(-1, 19, 0),
      status: 'COMPLETED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_pusw_yen', status: 'PRESENT' as AttendanceStatus },
        { customerProfileId: 'cp_pusw_bao', status: 'ABSENT' as AttendanceStatus, note: 'Vắng không phép' },
      ],
    },
    // TODAY 06:30 - 07:30 (Morning)
    {
      id: 'sess_pusw_today_morning',
      scheduleId: 'cs_pusw_vinyasa_morning',
      startsAt: makeDate(0, 6, 30),
      endsAt: makeDate(0, 7, 30),
      status: 'COMPLETED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_pusw_yen', status: 'PRESENT' as AttendanceStatus },
        { customerProfileId: 'cp_pusw_minh', status: 'PRESENT' as AttendanceStatus },
      ],
    },
    // TODAY 11:45 - 12:45 (Noon)
    {
      id: 'sess_pusw_today_noon',
      scheduleId: 'cs_pusw_barre_burn',
      startsAt: makeDate(0, 11, 45),
      endsAt: makeDate(0, 12, 45),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_pusw_yen', status: 'PENDING' as AttendanceStatus },
        { customerProfileId: 'cp_pusw_ha', status: 'PENDING' as AttendanceStatus },
      ],
    },
    // TODAY 14:00 - 16:30 (Course 200H RYT)
    {
      id: 'sess_pusw_today_course',
      scheduleId: 'cs_pusw_course_200h',
      startsAt: makeDate(0, 14, 0),
      endsAt: makeDate(0, 16, 30),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_pusw_yen', status: 'PENDING' as AttendanceStatus },
      ],
    },
    // TODAY 16:00 - 17:15 (Semester Fall 2026)
    {
      id: 'sess_pusw_today_semester',
      scheduleId: 'cs_pusw_semester_fall',
      startsAt: makeDate(0, 16, 0),
      endsAt: makeDate(0, 17, 15),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_pusw_minh', status: 'PENDING' as AttendanceStatus },
      ],
    },
    // TODAY 17:45 - 18:45 (Afternoon Reformer)
    {
      id: 'sess_pusw_today_afternoon',
      scheduleId: 'cs_pusw_reformer_align',
      startsAt: makeDate(0, 17, 45),
      endsAt: makeDate(0, 18, 45),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_pusw_yen', status: 'PENDING' as AttendanceStatus },
        { customerProfileId: 'cp_pusw_minh', status: 'PENDING' as AttendanceStatus },
        { customerProfileId: 'cp_pusw_mai', status: 'PENDING' as AttendanceStatus },
      ],
    },
    // TODAY 19:15 - 20:30 (Evening Soundbath Workshop)
    {
      id: 'sess_pusw_today_evening',
      scheduleId: 'cs_pusw_yin_soundbath',
      startsAt: makeDate(0, 19, 15),
      endsAt: makeDate(0, 20, 30),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_pusw_yen', status: 'PENDING' as AttendanceStatus },
      ],
    },
    // Tomorrow Morning
    {
      id: 'sess_pusw_tomorrow_morning',
      scheduleId: 'cs_pusw_vinyasa_morning',
      startsAt: makeDate(1, 8, 0),
      endsAt: makeDate(1, 9, 15),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_pusw_minh', status: 'PENDING' as AttendanceStatus },
      ],
    },
    // Tomorrow Evening
    {
      id: 'sess_pusw_tomorrow_evening',
      scheduleId: 'cs_pusw_reformer_align',
      startsAt: makeDate(1, 18, 30),
      endsAt: makeDate(1, 19, 30),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_pusw_yen', status: 'PENDING' as AttendanceStatus },
      ],
    },
    // Day + 2 (District 2 Zen Flow)
    {
      id: 'sess_pusw_day2_morning',
      scheduleId: 'cs_pusw_hatha_healing',
      startsAt: makeDate(2, 9, 0),
      endsAt: makeDate(2, 10, 15),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [],
    },
    // Day + 3 (Course 200H RYT)
    {
      id: 'sess_pusw_day3_course',
      scheduleId: 'cs_pusw_course_200h',
      startsAt: makeDate(3, 14, 0),
      endsAt: makeDate(3, 16, 30),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [],
    },
    // Day + 4 (Semester Fall 2026)
    {
      id: 'sess_pusw_day4_semester',
      scheduleId: 'cs_pusw_semester_fall',
      startsAt: makeDate(4, 16, 0),
      endsAt: makeDate(4, 17, 15),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [],
    },
    // Day + 5 (Soundbath Workshop)
    {
      id: 'sess_pusw_day5_workshop',
      scheduleId: 'cs_pusw_yin_soundbath',
      startsAt: makeDate(5, 19, 15),
      endsAt: makeDate(5, 20, 30),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [],
    },
  ]

  for (const sess of sessionsToCreate) {
    const createdSession = await prisma.classSession.upsert({
      where: { id: sess.id },
      update: {
        startsAt: sess.startsAt,
        endsAt: sess.endsAt,
        status: sess.status,
      },
      create: {
        id: sess.id,
        organizationId: puswOrg.id,
        classScheduleId: sess.scheduleId,
        startsAt: sess.startsAt,
        endsAt: sess.endsAt,
        status: sess.status,
      },
    })

    // Enrollments & Attendance
    for (const att of sess.attendees) {
      const enrollmentId = `enr_${createdSession.id}_${att.customerProfileId}`
      const enrollment = await prisma.enrollment.upsert({
        where: { id: enrollmentId },
        update: { status: 'ACTIVE' },
        create: {
          id: enrollmentId,
          organizationId: puswOrg.id,
          customerProfileId: att.customerProfileId,
          classScheduleId: sess.scheduleId,
          classSessionId: createdSession.id,
          status: 'ACTIVE',
        },
      })

      await prisma.attendanceRecord.upsert({
        where: { id: `att_${enrollment.id}` },
        update: {
          status: att.status,
          note: att.note || null,
        },
        create: {
          id: `att_${enrollment.id}`,
          organizationId: puswOrg.id,
          classSessionId: createdSession.id,
          customerProfileId: att.customerProfileId,
          enrollmentId: enrollment.id,
          status: att.status,
          checkInMethod: 'MANUAL',
          recordedBy: 'stf_pusw_frontdesk',
          note: att.note || null,
        },
      })
    }
  }
  console.log('  ✅ Class Sessions seeded across Past, Today (Morning, Noon, Afternoon, Evening) and Future')

  // =========================================================================
  // 7.1. STUVIN-PARITY TUITION LEDGERS & CONDITIONAL DISCOUNTS
  // =========================================================================
  console.log('📚 7.1. Seeding STUVIN-standard Tuition Ledgers and Conditional Discounts...')

  // 1. Kids Yoga & Movement Tuition Ledger (matching STUVIN user screenshot)
  const kidsTuition = await prisma.tuitionLedger.upsert({
    where: { id: 'tl_pusw_kids_movement' },
    update: {
      name: 'Lớp Năng Khiếu Yoga & Múa Trẻ Em (Kỳ Thu - Đông 2026)',
      description: 'Chương trình rèn luyện thể chất, cột sống và sự dẻo dai cho lứa tuổi 5 - 12. Hỗ trợ chính sách ưu đãi học phí cho gia đình có nhiều con cùng theo học.',
      onlyAllowBookingsViaTuitionLedger: false,
      totalTuitionPriceCap: new Prisma.Decimal('6000000'),
      registrationFeePerChild: new Prisma.Decimal('200000'),
      maxRegistrationFeePerParent: new Prisma.Decimal('400000'),
      registrationFeeTiming: 'AT_FIRST_INSTALLMENT',
      noRegistrationFeeIntervalDays: 0,
      currency: 'VND',
      status: 'ACTIVE',
    },
    create: {
      id: 'tl_pusw_kids_movement',
      organizationId: puswOrg.id,
      name: 'Lớp Năng Khiếu Yoga & Múa Trẻ Em (Kỳ Thu - Đông 2026)',
      description: 'Chương trình rèn luyện thể chất, cột sống và sự dẻo dai cho lứa tuổi 5 - 12. Hỗ trợ chính sách ưu đãi học phí cho gia đình có nhiều con cùng theo học.',
      onlyAllowBookingsViaTuitionLedger: false,
      totalTuitionPriceCap: new Prisma.Decimal('6000000'),
      registrationFeePerChild: new Prisma.Decimal('200000'),
      maxRegistrationFeePerParent: new Prisma.Decimal('400000'),
      registrationFeeTiming: 'AT_FIRST_INSTALLMENT',
      noRegistrationFeeIntervalDays: 0,
      currency: 'VND',
      status: 'ACTIVE',
    },
  })

  // Installments for kids tuition (Matching screenshot: 10/28/2026 6:26 AM, 11/30/2026 5:26 AM, 12/20/2026 5:26 AM)
  await prisma.tuitionLedgerInstallment.deleteMany({
    where: { tuitionLedgerId: kidsTuition.id },
  })
  await prisma.tuitionLedgerInstallment.createMany({
    data: [
      {
        id: 'tli_kids_1',
        organizationId: puswOrg.id,
        tuitionLedgerId: kidsTuition.id,
        installmentNumber: 1,
        dueAt: new Date('2026-10-28T06:26:00.000Z'),
        amount: new Prisma.Decimal('2500000'),
      },
      {
        id: 'tli_kids_2',
        organizationId: puswOrg.id,
        tuitionLedgerId: kidsTuition.id,
        installmentNumber: 2,
        dueAt: new Date('2026-11-30T05:26:00.000Z'),
        amount: new Prisma.Decimal('2500000'),
      },
      {
        id: 'tli_kids_3',
        organizationId: puswOrg.id,
        tuitionLedgerId: kidsTuition.id,
        installmentNumber: 3,
        dueAt: new Date('2026-12-20T05:26:00.000Z'),
        amount: new Prisma.Decimal('1000000'),
      },
    ],
  })

  // Discounts for kids tuition (Matching screenshot: "20 % off when the number of children is 3 or more")
  await prisma.tuitionLedgerDiscount.deleteMany({
    where: { tuitionLedgerId: kidsTuition.id },
  })
  await prisma.tuitionLedgerDiscount.createMany({
    data: [
      {
        id: 'tld_kids_3plus',
        organizationId: puswOrg.id,
        tuitionLedgerId: kidsTuition.id,
        category: 'NUMBER_OF_CHILDREN',
        minValue: new Prisma.Decimal('3'),
        discountType: 'PERCENTAGE',
        discountValue: new Prisma.Decimal('20'),
      },
      {
        id: 'tld_kids_2plus',
        organizationId: puswOrg.id,
        tuitionLedgerId: kidsTuition.id,
        category: 'NUMBER_OF_CHILDREN',
        minValue: new Prisma.Decimal('2'),
        discountType: 'PERCENTAGE',
        discountValue: new Prisma.Decimal('10'),
      },
    ],
  })

  // 2. Comprehensive Pilates 200H Teacher Training Tuition Ledger
  const pilatesTuition = await prisma.tuitionLedger.upsert({
    where: { id: 'tl_pusw_pilates_ttc' },
    update: {
      name: 'Khóa Đào Tạo HLV Pilates Toàn Diện 200H (Kỳ Mùa Thu 2026)',
      description: 'Chương trình đào tạo HLV Pilates Reformer & Cadillac chuyên sâu cấp chứng chỉ quốc tế. Đóng học phí chia làm 3 đợt cố định.',
      onlyAllowBookingsViaTuitionLedger: true,
      totalTuitionPriceCap: new Prisma.Decimal('35000000'),
      registrationFeePerChild: new Prisma.Decimal('500000'),
      maxRegistrationFeePerParent: new Prisma.Decimal('1000000'),
      registrationFeeTiming: 'AT_CHECKOUT',
      noRegistrationFeeIntervalDays: 0,
      currency: 'VND',
      status: 'ACTIVE',
    },
    create: {
      id: 'tl_pusw_pilates_ttc',
      organizationId: puswOrg.id,
      name: 'Khóa Đào Tạo HLV Pilates Toàn Diện 200H (Kỳ Mùa Thu 2026)',
      description: 'Chương trình đào tạo HLV Pilates Reformer & Cadillac chuyên sâu cấp chứng chỉ quốc tế. Đóng học phí chia làm 3 đợt cố định.',
      onlyAllowBookingsViaTuitionLedger: true,
      totalTuitionPriceCap: new Prisma.Decimal('35000000'),
      registrationFeePerChild: new Prisma.Decimal('500000'),
      maxRegistrationFeePerParent: new Prisma.Decimal('1000000'),
      registrationFeeTiming: 'AT_CHECKOUT',
      noRegistrationFeeIntervalDays: 0,
      currency: 'VND',
      status: 'ACTIVE',
    },
  })

  await prisma.tuitionLedgerInstallment.deleteMany({
    where: { tuitionLedgerId: pilatesTuition.id },
  })
  await prisma.tuitionLedgerInstallment.createMany({
    data: [
      {
        id: 'tli_pilates_1',
        organizationId: puswOrg.id,
        tuitionLedgerId: pilatesTuition.id,
        installmentNumber: 1,
        dueAt: new Date('2026-10-15T08:00:00.000Z'),
        amount: new Prisma.Decimal('15000000'),
      },
      {
        id: 'tli_pilates_2',
        organizationId: puswOrg.id,
        tuitionLedgerId: pilatesTuition.id,
        installmentNumber: 2,
        dueAt: new Date('2026-11-15T08:00:00.000Z'),
        amount: new Prisma.Decimal('10000000'),
      },
      {
        id: 'tli_pilates_3',
        organizationId: puswOrg.id,
        tuitionLedgerId: pilatesTuition.id,
        installmentNumber: 3,
        dueAt: new Date('2026-12-15T08:00:00.000Z'),
        amount: new Prisma.Decimal('10000000'),
      },
    ],
  })

  await prisma.tuitionLedgerDiscount.deleteMany({
    where: { tuitionLedgerId: pilatesTuition.id },
  })
  await prisma.tuitionLedgerDiscount.createMany({
    data: [
      {
        id: 'tld_pilates_group',
        organizationId: puswOrg.id,
        tuitionLedgerId: pilatesTuition.id,
        category: 'NUMBER_OF_BOOKINGS',
        minValue: new Prisma.Decimal('2'),
        discountType: 'PERCENTAGE',
        discountValue: new Prisma.Decimal('10'),
      },
    ],
  })

  // Link class schedules to tuition ledgers
  await prisma.classSchedule.update({
    where: { id: 'cs_pusw_hatha_healing' },
    data: { tuitionLedgerId: kidsTuition.id },
  })
  await prisma.classSchedule.update({
    where: { id: 'cs_pusw_private_pt' },
    data: { tuitionLedgerId: pilatesTuition.id },
  })

  console.log('  ✅ 2 Production Tuition Ledgers seeded with Installments and Conditional Discounts')

  // =========================================================================
  // 7.2. APPOINTMENTS (STUVIN-PARITY: PAST, TODAY, UPCOMING & REQUESTS)
  // =========================================================================
  console.log('📌 7.2. Seeding STUVIN-standard Appointments (Past, Today, Upcoming & Requests)...')

  const appointmentsDef = [
    // Yesterday (COMPLETED)
    {
      id: 'apt_pusw_past_1',
      offeringId: 'off_pusw_space_rental_1hr',
      customerId: 'cp_pusw_yen',
      teacherId: 'ins_pusw_nam',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      startAt: makeDate(-1, 9, 0),
      endAt: makeDate(-1, 10, 0),
      durationMinutes: 60,
      status: 'COMPLETED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('2500000'),
      currency: 'VND',
      confirmedAt: makeDate(-2, 14, 0),
      completedAt: makeDate(-1, 10, 0),
      notes: 'Khách VIP Nguyễn Hoàng Yến đặt phòng Lotus tập luyện cá nhân',
    },
    {
      id: 'apt_pusw_past_2',
      offeringId: 'off_pusw_priv_yoga_1on1',
      customerId: 'cp_pusw_minh',
      teacherId: 'ins_pusw_huong',
      roomId: roomReformer.id,
      locationId: locQ1.id,
      startAt: makeDate(-1, 15, 0),
      endAt: makeDate(-1, 16, 0),
      durationMinutes: 60,
      status: 'COMPLETED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('1800000'),
      currency: 'VND',
      confirmedAt: makeDate(-2, 10, 0),
      completedAt: makeDate(-1, 16, 0),
      notes: 'Buổi Private Yoga chỉnh tư thế cột sống cùng Master Hương',
    },
    // Today (CONFIRMED)
    {
      id: 'apt_pusw_today_1',
      offeringId: 'off_pusw_space_rental_1hr',
      customerId: 'cp_pusw_ha',
      teacherId: 'ins_pusw_huong',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      startAt: makeDate(0, 9, 30),
      endAt: makeDate(0, 10, 30),
      durationMinutes: 60,
      status: 'CONFIRMED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('2500000'),
      currency: 'VND',
      confirmedAt: makeDate(-1, 16, 0),
      notes: 'Thuê phòng tập sáng, chuẩn bị tinh dầu bưởi',
    },
    {
      id: 'apt_pusw_today_2',
      offeringId: 'off_pusw_priv_yoga_1on1',
      customerId: 'cp_pusw_mai',
      teacherId: 'ins_pusw_nam',
      roomId: roomVip.id,
      locationId: locQ1.id,
      startAt: makeDate(0, 14, 0),
      endAt: makeDate(0, 15, 0),
      durationMinutes: 60,
      status: 'CONFIRMED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('1800000'),
      currency: 'VND',
      confirmedAt: makeDate(-1, 18, 0),
      notes: 'Phục hồi cổ vai gáy cho khách Bùi Tuyết Mai',
    },
    {
      id: 'apt_pusw_today_3',
      offeringId: 'off_pusw_space_rental_1hr',
      customerId: 'cp_pusw_yen',
      teacherId: 'ins_pusw_chau',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      startAt: makeDate(0, 17, 0),
      endAt: makeDate(0, 18, 0),
      durationMinutes: 60,
      status: 'CONFIRMED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('2500000'),
      currency: 'VND',
      confirmedAt: makeDate(-1, 19, 0),
      notes: 'Không gian tập riêng tư chiều tối',
    },
    // Upcoming Tomorrow & Future (CONFIRMED)
    {
      id: 'apt_pusw_tomorrow_1',
      offeringId: 'off_pusw_space_rental_2hr',
      customerId: 'cp_pusw_minh',
      teacherId: 'ins_pusw_nam',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      startAt: makeDate(1, 10, 0),
      endAt: makeDate(1, 12, 0),
      durationMinutes: 120,
      status: 'CONFIRMED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('5000000'),
      currency: 'VND',
      confirmedAt: makeDate(0, 8, 0),
      notes: 'Thuê 2 tiếng quay video hướng dẫn kỹ thuật Vinyasa',
    },
    {
      id: 'apt_pusw_tomorrow_2',
      offeringId: 'off_pusw_priv_yoga_1on1',
      customerId: 'cp_pusw_ha',
      teacherId: 'ins_pusw_huong',
      roomId: roomVip.id,
      locationId: locQ1.id,
      startAt: makeDate(1, 15, 30),
      endAt: makeDate(1, 16, 30),
      durationMinutes: 60,
      status: 'CONFIRMED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('1800000'),
      currency: 'VND',
      confirmedAt: makeDate(0, 8, 30),
      notes: 'Tập kèm 1:1 Pilates Reformer cơ bản',
    },
    {
      id: 'apt_pusw_future_1',
      offeringId: 'off_pusw_space_rental_1hr',
      customerId: 'cp_pusw_mai',
      teacherId: 'ins_pusw_chau',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      startAt: makeDate(2, 11, 0),
      endAt: makeDate(2, 12, 0),
      durationMinutes: 60,
      status: 'CONFIRMED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('2500000'),
      currency: 'VND',
      confirmedAt: makeDate(0, 9, 0),
      notes: 'Lịch tập định kỳ hàng tuần',
    },
    {
      id: 'apt_pusw_future_2',
      offeringId: 'off_pusw_corp_wellness',
      customerId: 'cp_pusw_yen',
      teacherId: 'ins_pusw_nam',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      startAt: makeDate(3, 14, 0),
      endAt: makeDate(3, 16, 0),
      durationMinutes: 120,
      status: 'CONFIRMED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('5000000'),
      currency: 'VND',
      confirmedAt: makeDate(0, 9, 30),
      notes: 'Corporate Wellness cho đoàn đối tác cấp cao',
    },
    // Pending Requests (REQUESTED)
    {
      id: 'apt_pusw_req_1',
      offeringId: 'off_pusw_priv_yoga_1on1',
      customerId: 'cp_pusw_bao',
      teacherId: 'ins_pusw_nam',
      roomId: null,
      locationId: locQ1.id,
      startAt: makeDate(1, 18, 30),
      endAt: makeDate(1, 19, 30),
      durationMinutes: 60,
      status: 'REQUESTED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('1800000'),
      currency: 'VND',
      notes: 'Khách mong muốn xếp phòng yên tĩnh và HLV Phương Nam kèm kỹ thuật thở',
    },
    {
      id: 'apt_pusw_req_2',
      offeringId: 'off_pusw_space_rental_1hr',
      customerId: 'cp_pusw_ha',
      teacherId: 'ins_pusw_huong',
      roomId: null,
      locationId: locQ1.id,
      startAt: makeDate(2, 9, 30),
      endAt: makeDate(2, 10, 30),
      durationMinutes: 60,
      status: 'REQUESTED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('2500000'),
      currency: 'VND',
      notes: 'Đăng ký thuê phòng Lotus sáng thứ 5 cho nhóm 3 người',
    },
  ]

  for (const a of appointmentsDef) {
    await prisma.appointment.upsert({
      where: { id: a.id },
      update: {
        offeringId: a.offeringId,
        customerProfileId: a.customerId,
        customerId: a.customerId,
        instructorProfileId: a.teacherId,
        roomId: a.roomId,
        locationId: a.locationId,
        startAt: a.startAt,
        endAt: a.endAt,
        durationMinutes: a.durationMinutes,
        status: a.status,
        priceAmount: a.priceAmount,
        currency: a.currency,
        confirmedAt: a.confirmedAt || null,
        completedAt: a.completedAt || null,
        notes: a.notes,
      },
      create: {
        id: a.id,
        organizationId: puswOrg.id,
        offeringId: a.offeringId,
        customerProfileId: a.customerId,
        customerId: a.customerId,
        instructorProfileId: a.teacherId,
        roomId: a.roomId,
        locationId: a.locationId,
        startAt: a.startAt,
        endAt: a.endAt,
        durationMinutes: a.durationMinutes,
        status: a.status,
        priceAmount: a.priceAmount,
        currency: a.currency,
        confirmedAt: a.confirmedAt || null,
        completedAt: a.completedAt || null,
        notes: a.notes,
      },
    })
  }
  console.log('  ✅ 11 STUVIN-standard Appointments seeded (Past, Today, Upcoming & Requests)')

  // =========================================================================
  // 8. POS PRODUCTS, INVENTORY & TRANSACTIONS
  // =========================================================================
  console.log('🛍️ 8. Seeding POS Merchandise, Inventory and Sample Sales Orders...')

  const inventoryItemsDef = [
    {
      id: 'inv_pusw_mat_manduka',
      sku: 'PRD-MAT-MANDUKA',
      barcode: '8936012345678',
      name: 'Thảm Yoga Manduka PROlite 4.7mm Nhập Khẩu',
      unit: 'cái',
      costPrice: 1200000,
      retailPrice: 1850000,
      stock: 12,
      reorder: 3,
    },
    {
      id: 'inv_pusw_socks_toesox',
      sku: 'PRD-SOCKS-TOESOX',
      barcode: '8936012345679',
      name: 'Vớ Pilates Chống Trượt ToeSox Bellarina Grip',
      unit: 'đôi',
      costPrice: 95000,
      retailPrice: 190000,
      stock: 35,
      reorder: 5,
    },
    {
      id: 'inv_pusw_bottle_metal',
      sku: 'PRD-BOTTLE-STUVIN',
      barcode: '8936012345680',
      name: 'Bình Nước Giữ Nhiệt Thể Thao STUVIN Inox 750ml',
      unit: 'bình',
      costPrice: 160000,
      retailPrice: 320000,
      stock: 20,
      reorder: 4,
    },
    {
      id: 'inv_pusw_detox_juice',
      sku: 'PRD-DETOX-JUICE',
      barcode: '8936012345681',
      name: 'Nước Ép Cần Tây Táo Xanh Detox Tươi Hữu Cơ',
      unit: 'chai',
      costPrice: 22000,
      retailPrice: 45000,
      stock: 18,
      reorder: 5,
    },
    {
      id: 'inv_pusw_protein_bar',
      sku: 'PRD-PROTEIN-BAR',
      barcode: '8936012345682',
      name: 'Thanh Năng Lượng Protein Bar NutriBoost Hạnh Nhân',
      unit: 'gói',
      costPrice: 28000,
      retailPrice: 55000,
      stock: 40,
      reorder: 10,
    },
  ]

  for (const item of inventoryItemsDef) {
    await prisma.inventoryItem.upsert({
      where: {
        organizationId_locationId_sku: {
          organizationId: puswOrg.id,
          locationId: locQ1.id,
          sku: item.sku,
        },
      },
      update: {
        name: item.name,
        barcode: item.barcode,
        costPrice: item.costPrice,
        retailPrice: item.retailPrice,
        currentStock: item.stock,
      },
      create: {
        id: item.id,
        organizationId: puswOrg.id,
        locationId: locQ1.id,
        sku: item.sku,
        barcode: item.barcode,
        name: item.name,
        unit: item.unit,
        costPrice: item.costPrice,
        retailPrice: item.retailPrice,
        currentStock: item.stock,
        reorderPoint: item.reorder,
        status: 'ACTIVE' as InventoryStatus,
      },
    })
  }

  // Create 1 completed sample POS Order with VietQR payment
  const posOrder = await prisma.posOrder.upsert({
    where: { id: 'order_pusw_pos_001' },
    update: { status: 'COMPLETED' as PosOrderStatus },
    create: {
      id: 'order_pusw_pos_001',
      organizationId: puswOrg.id,
      orderNumber: 'POS-20261009-0001',
      status: 'COMPLETED' as PosOrderStatus,
      customerId: 'cp_pusw_yen',
      cashierUserId: 'usr_pusw_frontdesk',
      locationId: locQ1.id,
      currency: 'VND',
      subtotalAmount: 2040000,
      totalAmount: 2040000,
      paidAmount: 2040000,
      completedAt: new Date(Date.now() - 2 * 3600000),
    },
  })

  await prisma.posOrderLine.upsert({
    where: { id: 'line_pusw_pos_001_1' },
    update: {},
    create: {
      id: 'line_pusw_pos_001_1',
      organizationId: puswOrg.id,
      orderId: posOrder.id,
      inventoryItemId: 'inv_pusw_mat_manduka',
      itemName: 'Thảm Yoga Manduka PROlite 4.7mm Nhập Khẩu',
      itemType: 'RETAIL_PRODUCT',
      sku: 'PRD-MAT-MANDUKA',
      quantity: 1,
      unitPrice: 1850000,
      totalAmount: 1850000,
    },
  })

  await prisma.posOrderLine.upsert({
    where: { id: 'line_pusw_pos_001_2' },
    update: {},
    create: {
      id: 'line_pusw_pos_001_2',
      organizationId: puswOrg.id,
      orderId: posOrder.id,
      inventoryItemId: 'inv_pusw_socks_toesox',
      itemName: 'Vớ Pilates Chống Trượt ToeSox Bellarina Grip',
      itemType: 'RETAIL_PRODUCT',
      sku: 'PRD-SOCKS-TOESOX',
      quantity: 1,
      unitPrice: 190000,
      totalAmount: 190000,
    },
  })
  console.log('  ✅ POS Inventory and Completed Sale Order with line items created')

  // =========================================================================
  // 9. INSTRUCTOR PAY RATES & PAYROLL RECORDS
  // =========================================================================
  console.log('💰 9. Seeding Instructor Pay Rates and Payroll calculation...')

  // Huong Pay Rate: 350k per class
  await prisma.payRate.upsert({
    where: { id: 'rate_pusw_huong' },
    update: { amount: 350000, type: 'PER_CLASS' as PayRateType },
    create: {
      id: 'rate_pusw_huong',
      organizationId: puswOrg.id,
      instructorProfileId: 'ins_pusw_huong',
      type: 'PER_CLASS' as PayRateType,
      amount: 350000,
      effectiveFrom: new Date(Date.now() - 60 * 86400000),
    },
  })

  // Nam Pay Rate: 300k per class
  await prisma.payRate.upsert({
    where: { id: 'rate_pusw_nam' },
    update: { amount: 300000, type: 'PER_CLASS' as PayRateType },
    create: {
      id: 'rate_pusw_nam',
      organizationId: puswOrg.id,
      instructorProfileId: 'ins_pusw_nam',
      type: 'PER_CLASS' as PayRateType,
      amount: 300000,
      effectiveFrom: new Date(Date.now() - 60 * 86400000),
    },
  })

  // Chau Pay Rate: 250k per class
  await prisma.payRate.upsert({
    where: { id: 'rate_pusw_chau' },
    update: { amount: 250000, type: 'PER_CLASS' as PayRateType },
    create: {
      id: 'rate_pusw_chau',
      organizationId: puswOrg.id,
      instructorProfileId: 'ins_pusw_chau',
      type: 'PER_CLASS' as PayRateType,
      amount: 250000,
      effectiveFrom: new Date(Date.now() - 60 * 86400000),
    },
  })

  // Payroll period for current month
  const currentPeriod = await prisma.payrollPeriod.upsert({
    where: { id: 'pyr_period_2026_10' },
    update: {},
    create: {
      id: 'pyr_period_2026_10',
      organizationId: puswOrg.id,
      period: '2026-10',
      status: 'DRAFT',
    },
  })

  // Sample payroll record for Huong
  await prisma.payrollRecord.upsert({
    where: { id: 'prec_huong_2026_10' },
    update: { totalAmount: 4200000, basePay: 3500000, bonusPay: 700000, totalPay: 4200000 },
    create: {
      id: 'prec_huong_2026_10',
      organizationId: puswOrg.id,
      periodId: currentPeriod.id,
      staffProfileId: 'stf_pusw_huong',
      totalAmount: 4200000,
      basePay: 3500000,
      bonusPay: 700000,
      totalPay: 4200000,
      currency: 'VND',
    },
  })
  console.log('  ✅ Pay Rates and Payroll Period records seeded')

  // =========================================================================
  // 10. MARKETING CRM LEADS PIPELINE
  // =========================================================================
  console.log('📊 10. Seeding Marketing Leads Pipeline and Prospects...')

  const pipeline = await prisma.leadPipeline.upsert({
    where: { id: 'pipe_pusw_default' },
    update: { name: 'Quy Trình Chăm Sóc Khách Hàng Mới' },
    create: {
      id: 'pipe_pusw_default',
      organizationId: puswOrg.id,
      name: 'Quy Trình Chăm Sóc Khách Hàng Mới',
      isDefault: true,
      status: 'ACTIVE' as PipelineStatus,
    },
  })

  const stagesDef = [
    { id: 'stg_new', name: 'Mới Liên Hệ', pos: 1, term: 'NONE' as StageTerminalType },
    { id: 'stg_contacted', name: 'Đã Tư Vấn', pos: 2, term: 'NONE' as StageTerminalType },
    { id: 'stg_trial_booked', name: 'Hẹn Tập Thử', pos: 3, term: 'NONE' as StageTerminalType },
    { id: 'stg_trial_done', name: 'Đã Đến Trải Nghiệm', pos: 4, term: 'NONE' as StageTerminalType },
    { id: 'stg_won', name: 'Chốt Gói Thành Công', pos: 5, term: 'WON' as StageTerminalType },
  ]

  for (const stg of stagesDef) {
    await prisma.leadPipelineStage.upsert({
      where: { id: stg.id },
      update: { name: stg.name, position: stg.pos, terminalType: stg.term },
      create: {
        id: stg.id,
        organizationId: puswOrg.id,
        pipelineId: pipeline.id,
        name: stg.name,
        position: stg.pos,
        terminalType: stg.term,
      },
    })
  }

  const leads = [
    { id: 'lead_1', name: 'Hoàng Thùy Linh', phone: '0901112233', email: 'linh.hoang@stuvin.com', stage: 'stg_new' },
    { id: 'lead_2', name: 'Đoàn Văn Hậu', phone: '0902223344', email: 'hau.doan@stuvin.com', stage: 'stg_contacted' },
    { id: 'lead_3', name: 'Nguyễn Thảo Nhi', phone: '0903334455', email: 'nhi.thao@stuvin.com', stage: 'stg_trial_booked' },
  ]

  for (const l of leads) {
    await prisma.lead.upsert({
      where: { id: l.id },
      update: { displayName: l.name, phone: l.phone, email: l.email, pipelineStageId: l.stage },
      create: {
        id: l.id,
        organizationId: puswOrg.id,
        displayName: l.name,
        fullName: l.name,
        phone: l.phone,
        phoneNumber: l.phone,
        email: l.email,
        pipelineStageId: l.stage,
        status: 'NEW' as LeadStatus,
        lifecycleStatus: 'OPEN' as LeadLifecycleStatus,
        source: 'WEBSITE',
      },
    })
  }
  console.log('  ✅ Lead Pipeline and Active Prospects ready')

  // =========================================================================
  // 11. SECONDARY STUDIO "SAIGON YOGA FLOW" (RLS ISOLATION TEST)
  // =========================================================================
  console.log('\n🏢 11. Provisioning Secondary Studio "Saigon Yoga Flow" (Multi-tenant check)...')

  const saigonOrg = await prisma.organization.upsert({
    where: { slug: 'saigon-yoga' },
    update: {
      name: 'Saigon Yoga Flow Center',
      planTier: 'PROFESSIONAL',
    },
    create: {
      id: 'org_saigon_yoga',
      name: 'Saigon Yoga Flow Center',
      slug: 'saigon-yoga',
      planTier: 'PROFESSIONAL',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      settings: {
        business: {
          bio: 'Trung tâm Yoga truyền thống và thiền định tại Phú Mỹ Hưng Quận 7.',
          phone: '0907888999',
          address: '15 Nguyễn Lương Bằng, Tân Phú, Quận 7, TP. HCM',
        },
      },
    },
  })

  const saigonOwner = await upsertUser('usr_saigon_owner', 'saigon.yoga@stuvin.com', 'Vũ Hoài An (Chủ Saigon Yoga)', false)
  await ensureCredentialAccount(saigonOwner.id, 'saigon.yoga@stuvin.com', passwordHash)

  await prisma.membership.upsert({
    where: {
      userId_organizationId: {
        userId: saigonOwner.id,
        organizationId: saigonOrg.id,
      },
    },
    update: { role: 'ADMIN' },
    create: {
      organizationId: saigonOrg.id,
      userId: saigonOwner.id,
      role: 'ADMIN',
    },
  })

  // Sample student in saigon-yoga
  await prisma.customerProfile.upsert({
    where: { id: 'cp_saigon_student_1' },
    update: { email: 'nga.phan@stuvin.com' },
    create: {
      id: 'cp_saigon_student_1',
      organizationId: saigonOrg.id,
      fullName: 'Phan Thị Quỳnh Nga (Saigon Yoga Member)',
      phone: '0909000111',
      email: 'nga.phan@stuvin.com',
      status: 'ACTIVE',
    },
  })
  console.log('  ✅ Saigon Yoga Flow provisioned for multi-tenant isolation tests')

  // =========================================================================
  // PRINT EXECUTION SUMMARY & CREDENTIALS MATRIX
  // =========================================================================
  console.log('\n=========================================================================')
  console.log('🎉 DỮ LIỆU DEMO CÁCH LY ĐÃ KHỞI TẠO THÀNH CÔNG!')
  console.log('=========================================================================\n')

  console.log('🔑 MẬT KHẨU ĐĂNG NHẬP CHUNG CHO MỌI TÀI KHOẢN: ' + MASTER_TEST_PASSWORD)
  console.log('\n--- 1. CẤP NỀN TẢNG (PLATFORM ADMIN - http://localhost:4001) ---')
  console.log('  • Super Admin:       admin@stuvin.com                 | Role: SUPER_ADMIN')
  console.log('  • Operations Admin:  ops.admin@stuvin.com             | Role: OPERATIONS_ADMIN')
  console.log('  • Finance Admin:     finance.admin@stuvin.com         | Role: FINANCE_ADMIN')
  console.log('  • Support Admin:     support.admin@stuvin.com         | Role: SUPPORT_ADMIN')
  console.log('  • Security Admin:    security.admin@stuvin.com        | Role: SECURITY_ADMIN')

  console.log('\n--- 2. CẤP STUDIO CHÍNH (PUSW - http://pusw.localhost:4000) ---')
  console.log('  • Chủ Studio:        pusw@stuvin.com                  | Role: ADMIN (Owner)')
  console.log('  • Quản lý:           operator@stuvin.com              | Role: OPERATOR')
  console.log('  • Lễ tân:            frontdesk@stuvin.com             | Role: FRONT_DESK')
  console.log('  • HLV Pilates:       huong.tran@stuvin.com            | Role: INSTRUCTOR')
  console.log('  • HLV Yoga:          nam.le@stuvin.com                | Role: INSTRUCTOR')
  console.log('  • HLV Barre:         chau.do@stuvin.com               | Role: INSTRUCTOR')

  console.log('\n--- 3. CẤP KHÁCH HÀNG / HỌC VIÊN (PORTAL - /customer/dashboard) ---')
  console.log('  • Hội viên VIP:      yen.nguyen@stuvin.com            | Gói: Unlimited 1 Tháng')
  console.log('  • Thẻ 10 Buổi:       minh.tran@stuvin.com             | Còn 6/10 Credits')
  console.log('  • Khách Mới:         ha.le@stuvin.com                 | Gói Trial 3 Buổi')
  console.log('  • Thẻ Hết Hạn:       bao.pham@stuvin.com              | Trạng thái: EXPIRED')
  console.log('  • Phụ huynh:         mai.bui@stuvin.com               | Bảo lãnh con tập lớp thiếu nhi')

  console.log('\n--- 4. STUDIO VỆ TINH TEST CÁCH LY DỮ LIỆU (http://saigon-yoga.localhost:4000) ---')
  console.log('  • Chủ Studio:        saigon.yoga@stuvin.com           | Studio: Saigon Yoga Flow')

  console.log('\n=========================================================================\n')
}

// Run directly
if (process.argv[1]?.includes('seed-production-system')) {
  seedProductionSystem()
    .catch((err) => {
      console.error('❌ SEED FAILED:', err)
      process.exit(1)
    })
    .finally(async () => {
      await prisma.$disconnect()
    })
}
