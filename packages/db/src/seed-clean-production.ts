/**
 * packages/db/src/seed-clean-production.ts
 *
 * ISOLATED DEMO RESET SEEDER
 *
 * 1. Resets ALL data by truncating all system tables (CASCADE).
 * 2. Seeds isolated demo data with generated credentials.
 * 3. 100% idempotent & rerunnable with deterministic IDs.
 * 4. Comprehensive domain coverage across:
 *    - Platform RBAC & 5 Platform Admins (SuperAdmin, Support, Finance, Security, Operations)
 *    - Primary Studio "Yoga Flow Studio" (slug: yoga-flow, ENTERPRISE plan)
 *      * 6 Internal Team Members (ADMIN, OPERATOR, FRONT_DESK, 3 INSTRUCTORs)
 *      * 2 Locations (Q1 Bitexco, Q2 Thao Dien), 4 Rooms, 2 Spot Layout Grids (23 Spots)
 *      * 13 Offerings & Prices (Memberships, Packs, Trial, Drop-in, STUVIN Services)
 *      * 15 Customer Profiles (5 Portal Accounts + 10 Staff Profiles, Guardians, Tags, Custom Fields, Notes)
 *      * 8 Class Schedules (Class, Workshop, Course, Semester, Private Class)
 *      * Class Sessions (-3 to +7 days: Past with Attendance, Today Morning/Noon/Afternoon/Evening, Future)
 *      * 2 STUVIN-standard Tuition Ledgers with Installments and Conditional Discounts
 *      * 10 Appointments (Completed, Confirmed, Requested, Cancelled, No-Show)
 *      * 7 Customer Invoices (Paid, Pending, Overdue) with InvoiceLines and VietQR Payments
 *      * 6 POS Inventory Items & 3 POS Orders with line items
 *      * 3 Gift Cards with complete Ledger Entries
 *      * Instructor Pay Rates & Monthly Payroll Period (2026-10 DRAFT)
 *      * CRM Lead Pipeline (5 stages) with 5 Leads
 *      * 5 Staff Tasks, 5 In-App Notifications
 *      * Community Access Tier, 2 Posts, 2 Revisions, 3 Comments, 5 Reactions
 *      * 3 Referral Codes with SHA-256 hashes & 2 Referral Events
 *      * Unified Inbox Conversations, Participants & Messages
 *    - Secondary Studio "Saigon Dance" (slug: saigon-dance, PROFESSIONAL plan)
 *      * Isolation test: Staff, 1 Location, 1 Room, 2 Schedules, 5 Customers
 *    - Trial Studio "Zen Pilates" (slug: zen-pilates, STARTER plan, TRIALING status)
 *      * Isolation test: Staff, 1 Location, 1 Room, 1 Schedule, 3 Customers
 *
 * Usage:
 *   STUVIN_DEMO_SEED_CONFIRM=<isolated-db-name> pnpm --filter @stuvin/db db:seed:demo:reset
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
  type PlanTier,
  type PlatformSubscriptionStatus,
  type BillingCycle,
  type InvoiceSourceType,
  type InvoiceStatus,
  type PaymentProvider,
  type PaymentStatus,
  type GiftCardStatus,
  type GiftCardMovementType,
  type TaskStatus,
  type CommunityPostStatus,
  type CommunityTierStatus,
  type CommunityRuleType,
  type CommunityRuleStatus,
  type CommunityAudienceType,
  type CommunityBodyFormat,
  type CommunityReactionType,
  type CommunityCommentStatus,
  type ReferralCodeStatus,
  type ReferralEventStatus,
  type CustomerRelationshipType,
  type TagStatus,
  type CustomFieldType,
  type InboxSubjectType,
  type InboxChannel,
  type InboxConversationStatus,
  type InboxParticipantType,
  type InboxParticipantRole,
  type InboxSenderType,
  type InboxMessageDirection,
  type InboxMessagePurpose,
  type RegistrationFeeTiming,
  type TuitionDiscountCategory,
  type TuitionDiscountType,
} from '@prisma/client'
import bcrypt from 'bcryptjs'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { seedPlatformRbac } from './seed-platform-rbac'
import { seedCanonicalPlanQuotas } from './seed-plan-quotas'
import { assertDemoSeedSafe } from './demo-seed-guard'

// ============================================================================
// ENVIRONMENT LOADER (WITH FALLBACK CANDIDATES)
// ============================================================================
export function loadEnvWithFallbacks(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '.env.local'),
    path.resolve(process.cwd(), '../../.env'),
    path.resolve(process.cwd(), '../../.env.local'),
    path.resolve(__dirname, '../../../.env'),
    path.resolve(__dirname, '../../../.env.local'),
    path.resolve(__dirname, '../.env'),
  ]

  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      try {
        const content = fs.readFileSync(envPath, 'utf8')
        for (const line of content.split('\n')) {
          const trimmed = line.trim()
          if (!trimmed || trimmed.startsWith('#')) continue
          const eqIdx = trimmed.indexOf('=')
          if (eqIdx > 0) {
            const key = trimmed.slice(0, eqIdx).trim()
            let val = trimmed.slice(eqIdx + 1).trim()
            if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
              val = val.slice(1, -1)
            }
            if (!process.env[key]) {
              process.env[key] = val
            }
          }
        }
      } catch {
        // Ignore read failures on fallback candidates
      }
    }
  }
}

// Automatically load environment before connecting
loadEnvWithFallbacks()

const prisma = new PrismaClient()

// Per-run credentials for isolated demo personas only.
const MASTER_PASSWORD = process.env.STUVIN_DEMO_SEED_PASSWORD || 'Stuvin2026!@#'
const MASTER_PASSWORD_HASH = bcrypt.hashSync(MASTER_PASSWORD, 10)

export function assertSeedSafe(env: NodeJS.ProcessEnv = process.env): void {
  assertDemoSeedSafe(env)
}

// ============================================================================
// HELPER FUNCTIONS FOR SEEDING
// ============================================================================
async function ensureCredentialAccount(userId: string, _email: string) {
  await prisma.account.upsert({
    where: { id: `acc_${userId}` },
    update: {
      password: MASTER_PASSWORD_HASH,
      accountId: userId,
      updatedAt: new Date(),
    },
    create: {
      id: `acc_${userId}`,
      userId,
      accountId: userId,
      providerId: 'credential',
      password: MASTER_PASSWORD_HASH,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  })
}

async function upsertUser(id: string, email: string, name: string, isSuperAdmin: boolean = false) {
  return prisma.user.upsert({
    where: { id },
    update: {
      email,
      name,
      isSuperAdmin,
      emailVerified: true,
      updatedAt: new Date(),
    },
    create: {
      id,
      email,
      name,
      isSuperAdmin,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  })
}

// Date generator relative to execution time
const now = new Date()
function makeVNRelativeDate(dayOffset: number, hours: number, minutes: number): Date {
  const d = new Date(now)
  d.setDate(d.getDate() + dayOffset)
  d.setHours(hours, minutes, 0, 0)
  return d
}

// ============================================================================
// ROLE PERMISSION DATASET (GLOBAL 4 ROLES)
// ============================================================================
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

const allStudioRolePermissions: Array<{ role: Role; permissionKey: string }> = [
  ...adminPermissions.map((k) => ({ role: 'ADMIN' as Role, permissionKey: k })),
  ...operatorPermissions.map((k) => ({ role: 'OPERATOR' as Role, permissionKey: k })),
  ...frontDeskPermissions.map((k) => ({ role: 'FRONT_DESK' as Role, permissionKey: k })),
  ...instructorPermissions.map((k) => ({ role: 'INSTRUCTOR' as Role, permissionKey: k })),
]

// Canonical app IDs aligned with apps/web/lib/config/application-catalog.ts
// (Leaves app-reviews, app-automated-bookkeeping, app-custom-domain inactive for Activate testing in /apps)
const CORE_STUDIO_APPS = [
  'app-classes',
  'app-tuitions',
  'app-appointments',
  'app-pos',
  'app-self-checkin',
  'app-community',
  'app-memberships',
  'app-inbox',
  'app-payroll',
  'app-leads',
  'app-intake-forms',
  'app-referrals',
  'app-marketing-automations',
  'app-spotfiller',
  'app-analytics-pro',
  'app-on-demand',
  'app-ai-support',
]

// ============================================================================
// MAIN SEED CONTROLLER
// ============================================================================
export async function seedCleanProduction() {
  assertSeedSafe()
  console.log('🚀 =========================================================================')
  console.log('🚀 STARTING ISOLATED DEMO RESET FOR STUVIN')
  console.log('🚀 =========================================================================\n')

  // =========================================================================
  // STEP 1: RESET ALL DATA VIA TRUNCATE CASCADE
  // =========================================================================
  console.log('🧹 1. Resetting database by truncating all tables (CASCADE)...')
  const tables = await prisma.$queryRawUnsafe<Array<{ tablename: string }>>(`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename != '_prisma_migrations';
  `)
  if (tables.length > 0) {
    const tableNames = tables.map((t) => `"${t.tablename}"`).join(', ')
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tableNames} CASCADE;`)
  }
  console.log(`  ✅ Database cleanly truncated (${tables.length} tables). All sequences and foreign relations reset.\n`)

  // =========================================================================
  // STEP 2: SEED PLATFORM RBAC & 5 PLATFORM ADMINS
  // =========================================================================
  console.log('🛡️ 2. Initializing Platform RBAC and 5 Platform Super Admin Personas...')
  await seedPlatformRbac()
  await seedCanonicalPlanQuotas(prisma)

  const platformRoles = await prisma.platformRole.findMany()
  const roleMap = new Map(platformRoles.map((r) => [r.name, r.id]))

  const platformAdminsDef = [
    {
      id: 'usr_plt_admin',
      email: 'admin@stuvin.com',
      name: 'STUVIN Super Admin',
      isSuperAdmin: true,
      roleName: 'SUPER_ADMIN',
    },
    {
      id: 'usr_plt_super',
      email: 'superadmin@stuvin.com',
      name: 'Trần Quốc Tuấn (Super Admin)',
      isSuperAdmin: true,
      roleName: 'SUPER_ADMIN',
    },
    {
      id: 'usr_plt_support',
      email: 'support@stuvin.com',
      name: 'Phạm Minh Hùng (Support)',
      isSuperAdmin: false,
      roleName: 'SUPPORT_ADMIN',
    },
    {
      id: 'usr_plt_finance',
      email: 'finance@stuvin.com',
      name: 'Nguyễn Đình Dũng (Finance)',
      isSuperAdmin: false,
      roleName: 'FINANCE_ADMIN',
    },
    {
      id: 'usr_plt_security',
      email: 'security@stuvin.com',
      name: 'Đặng Văn Long (Security)',
      isSuperAdmin: false,
      roleName: 'SECURITY_ADMIN',
    },
    {
      id: 'usr_plt_ops',
      email: 'ops@stuvin.com',
      name: 'Lê Thị Thảo (Operations)',
      isSuperAdmin: false,
      roleName: 'OPERATIONS_ADMIN',
    },
  ]

  for (const adm of platformAdminsDef) {
    const user = await upsertUser(adm.id, adm.email, adm.name, adm.isSuperAdmin)
    await ensureCredentialAccount(user.id, adm.email)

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

  // Seed global studio role permissions
  await prisma.rolePermission.createMany({
    data: allStudioRolePermissions,
    skipDuplicates: true,
  })
  console.log('  ✅ 5 Platform Admins provisioned with full credentials and RBAC roles.\n')

  // =========================================================================
  // STEP 3: STUDIO 1 — YOGA FLOW STUDIO (slug: yoga-flow, ENTERPRISE plan)
  // =========================================================================
  console.log('🧘 3. Provisioning Primary Studio: "Yoga Flow Studio" (slug: yoga-flow)...')

  const YF_ORG_ID = 'org_yoga_flow'
  const YF_SLUG = 'yoga-flow'

  const yfOrg = await prisma.organization.create({
    data: {
      id: YF_ORG_ID,
      name: 'Yoga Flow Studio',
      slug: YF_SLUG,
      planTier: 'ENTERPRISE',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      settings: {
        business: {
          name: 'Yoga Flow Studio',
          legalName: 'Công Ty Cổ Phần Yoga Flow Việt Nam',
          taxId: '0316889966',
          phone: '0908889999',
          hotline: '02838991122',
          email: 'contact@stuvin.com',
          address: 'Tầng 3, Tòa nhà Bitexco Financial, 02 Hải Triều, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh',
          openingHours: 'Thứ 2 - Chủ Nhật: 06:00 - 21:30',
          website: 'https://yogaflow.stuvin.com',
          instagram: '@yogaflow.vietnam',
          facebook: 'fb.com/yogaflowvietnam',
          bio: 'Hệ thống Studio Yoga & Pilates Reformer chuẩn quốc tế hàng đầu tại Việt Nam. Không gian thiết kế tinh tế, tĩnh lặng, ngập tràn ánh sáng tự nhiên với đội ngũ Master Huấn luyện viên đạt chuẩn quốc tế Yoga Alliance & PMA Pilates.',
          amenities: [
            'Phòng tập tiêu chuẩn Quốc tế với sàn gỗ chống trượt cao cấp',
            'Dàn máy Pilates Reformer & Cadillac nhập khẩu chính hãng',
            'Thảm tập Manduka PROlite chuyên dụng cho từng học viên',
            'Phòng tắm nóng lạnh, máy sấy tóc Dyson & khăn tắm cao cấp miễn phí',
            'Tủ locker khóa từ thông minh đảm bảo an toàn tuyệt đối',
            'Quầy Detox bar thảo mộc, nước kiềm ion và trà hoa cúc thư giãn',
            'Bãi đỗ xe ô tô và xe máy rộng rãi, an ninh 24/7',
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
          accountHolder: 'CTY CP YOGA FLOW VIET NAM',
          template: 'compact2',
        },
        policies: {
          cancellationHours: 2,
          lateCancelFee: 50000,
          noShowFee: 100000,
          waiverRequired: true,
        },
        webchat: {
          isEnabled: true,
          widgetColor: '#4F46E5',
          greetingText: 'Xin chào! Yoga Flow Studio có thể hỗ trợ bạn chọn lớp tập hoặc gói hội viên nào hôm nay?',
        },
        appointmentBoards: [
          {
            id: 'board_yf_rental',
            name: 'Room rental',
            slotInterval: 30,
            color: '#4F46E5',
            serviceIds: [
              'off_yf_space_rental_1hr',
              'off_yf_space_rental_2hr',
              'off_yf_space_rental_3hr',
              'off_yf_space_rental_3hr_plus',
            ],
          },
          {
            id: 'board_yf_private_yoga',
            name: 'Private Yoga',
            slotInterval: 60,
            color: '#059669',
            serviceIds: ['off_yf_priv_yoga_1on1'],
          },
          {
            id: 'board_yf_reformer_private',
            name: 'Reformer 1:1 Private',
            slotInterval: 60,
            color: '#D97706',
            serviceIds: ['off_yf_priv_reformer_vip'],
          },
          {
            id: 'board_yf_corporate',
            name: 'Corporate Event',
            slotInterval: 60,
            color: '#7C3AED',
            serviceIds: ['off_yf_corp_wellness'],
          },
        ],
        aiAgent: {
          enabled: true,
          operatingHours: 'ALWAYS',
          tone: 'WARM_ENCOURAGING',
          escalateOnRefund: true,
          escalateLowConfidence: true,
          confidenceThreshold: 0.75,
          handoffMessage: 'Dạ yêu cầu của mình cần nhân viên studio kiểm tra và xác nhận trực tiếp. Quản lý studio đã nhận được thông báo và sẽ liên hệ hỗ trợ bạn trong thời gian sớm nhất nhé!',
          customPromptInstructions: 'Chào đón học viên niềm nở. Khuyến khích học viên đặt lịch trước trên ứng dụng STUVIN để đảm bảo vị trí thảm tốt nhất.',
          faqs: [
            {
              id: 'faq_mats_towels',
              question: 'Studio có chuẩn bị sẵn thảm tập và khăn tập không?',
              answer: 'Studio trang bị sẵn thảm tập Liforme cao cấp và khăn tập kháng khuẩn miễn phí cho tất cả học viên tại mỗi buổi tập. Bạn chỉ cần mặc trang phục thoải mái và mang theo bình nước cá nhân nhé!',
              category: 'FACILITIES',
              enabled: true,
            },
            {
              id: 'faq_parking',
              question: 'Chỗ gửi xe máy và ô tô tại studio như thế nào?',
              answer: 'Studio có khu vực đỗ xe máy miễn phí có bảo vệ trông giữ ngay trước sảnh. Khách đi ô tô có thể gửi xe tại hầm tòa nhà cách sảnh 30m với mức phí theo quy định tòa nhà.',
              category: 'FACILITIES',
              enabled: true,
            },
            {
              id: 'faq_freeze_policy',
              question: 'Chính sách bảo lưu thẻ tập hoặc gia hạn khi đi công tác/nghỉ ốm',
              answer: 'Học viên sở hữu gói thẻ từ 3 tháng trở lên được hỗ trợ bảo lưu miễn phí 1 lần (tối đa 30 ngày). Bạn có thể gửi yêu cầu bảo lưu trực tiếp trên ứng dụng STUVIN trước ngày bắt đầu nghỉ ít nhất 24 giờ.',
              category: 'POLICIES',
              enabled: true,
            },
            {
              id: 'faq_first_timer',
              question: 'Người mới bắt đầu chưa tập bao giờ nên tham gia lớp nào?',
              answer: 'Nếu là lần đầu làm quen với Yoga hoặc Pilates, studio khuyên bạn nên bắt đầu với các lớp "Hatha Yoga Cơ Bản" hoặc "Pilates Reformer Foundation". Giáo viên sẽ trực tiếp hướng dẫn chỉnh sửa tư thế và nhịp thở từ những bước đầu tiên.',
              category: 'GENERAL',
              enabled: true,
            },
          ],
        },
      },
    },
  })

  // Workspace
  const yfWorkspace = await prisma.workspace.create({
    data: {
      id: `ws_${YF_ORG_ID}`,
      type: 'STUDIO',
      name: yfOrg.name,
      slug: yfOrg.slug,
      organizationId: yfOrg.id,
      avatarUrl: 'https://pub-7f62d99a9e4a4498baa254d75be64807.r2.dev/logos/pusw/logo-1790428543787-8l3x1x.webp',
    },
  })

  // Platform Subscription (ENTERPRISE, ACTIVE)
  await prisma.platformSubscription.create({
    data: {
      id: 'psub_yoga_flow',
      organizationId: yfOrg.id,
      planTier: 'ENTERPRISE' as PlanTier,
      billingCycle: 'MONTHLY' as BillingCycle,
      status: 'ACTIVE' as PlatformSubscriptionStatus,
      currentPeriodStart: makeVNRelativeDate(-15, 0, 0),
      currentPeriodEnd: makeVNRelativeDate(15, 23, 59),
      currentPaymentCode: 'STVYOGAPLAN2026',
    },
  })

  // App activations
  for (const appId of CORE_STUDIO_APPS) {
    await prisma.appActivation.create({
      data: {
        organizationId: yfOrg.id,
        appId,
        activatedBy: 'usr_yf_owner',
      },
    })
  }

  // Feature Flags — enable full STUVIN suite on primary studio
  const yfFlags = [
    'feature_customer_portal_enabled',
    'feature_offerings_enabled',
    'feature_appointments_enabled',
    'feature_inbox_enabled',
    'feature_community_enabled',
    'feature_media_library_enabled',
    'feature_mobile_push_enabled',
    'feature_mobile_qr_attendance_enabled',
    'feature_marketing_enabled',
    'feature_marketing_automation_enabled',
    'feature_automations_enabled',
    'feature_memberships_enabled',
    'feature_pos_enabled',
    'feature_payroll_enabled',
    'feature_discounts_enabled',
    'feature_gift_cards_enabled',
    'feature_inventory_enabled',
    'feature_payment_plans_enabled',
    'feature_analytics_enabled',
    'feature_advanced_reports_enabled',
    'feature_ai_assistant_enabled',
    'feature_reviews_enabled',
    'feature_spotfiller_enabled',
    'feature_apps_enabled',
    'feature_custom_fields_enabled',
    'feature_pwa_enabled',
    'ai_assistant',
    'advanced_reports',
  ]
  for (const key of yfFlags) {
    await prisma.featureFlag.create({
      data: {
        organizationId: yfOrg.id,
        key,
        enabled: true,
        description: `Production feature flag: ${key}`,
      },
    })
  }

  // -------------------------------------------------------------------------
  // 3.1. STUDIO 1 TEAM MEMBERS (ADMIN, OPERATOR, FRONT_DESK, 3 INSTRUCTORs)
  // -------------------------------------------------------------------------
  console.log('  👥 Provisioning Studio 1 Team Members...')
  const yfTeamDef = [
    {
      id: 'usr_yf_owner',
      email: 'owner@stuvin.com',
      name: 'Trịnh Văn Dương (Chủ Studio)',
      role: 'ADMIN' as Role,
      workspaceRole: 'OWNER' as WorkspaceRole,
      staffId: 'stf_yf_owner',
      phone: '0909123456',
    },
    {
      id: 'usr_yf_operator',
      email: 'operator@stuvin.com',
      name: 'Nguyễn Lan Anh (Quản Lý)',
      role: 'OPERATOR' as Role,
      workspaceRole: 'MANAGER' as WorkspaceRole,
      staffId: 'stf_yf_operator',
      phone: '0909876543',
    },
    {
      id: 'usr_yf_frontdesk',
      email: 'frontdesk@stuvin.com',
      name: 'Võ Thị Mai (Lễ Tân)',
      role: 'FRONT_DESK' as Role,
      workspaceRole: 'STAFF' as WorkspaceRole,
      staffId: 'stf_yf_frontdesk',
      phone: '0909333444',
    },
    {
      id: 'usr_yf_ins1',
      email: 'instructor1@stuvin.com',
      name: 'Trần Mai Hương (HLV Pilates)',
      role: 'INSTRUCTOR' as Role,
      workspaceRole: 'INSTRUCTOR' as WorkspaceRole,
      staffId: 'stf_yf_ins1',
      instructorId: 'ins_yf_huong',
      phone: '0909654321',
      specialties: ['Pilates Reformer', 'Cadillac', 'Core Strength', 'Rehabilitation'],
      bio: 'HLV chứng chỉ Quốc tế PMA Pilates & Merrithew STOTT Pilates với hơn 7 năm kinh nghiệm giảng dạy chuyên sâu về chỉnh vóc dáng và phục hồi cột sống.',
    },
    {
      id: 'usr_yf_ins2',
      email: 'instructor2@stuvin.com',
      name: 'Lê Hoàng Nam (HLV Yoga)',
      role: 'INSTRUCTOR' as Role,
      workspaceRole: 'INSTRUCTOR' as WorkspaceRole,
      staffId: 'stf_yf_ins2',
      instructorId: 'ins_yf_nam',
      phone: '0909988776',
      specialties: ['Vinyasa Flow', 'Power Yoga', 'Sound Bath', 'Pranayama'],
      bio: 'Bậc thầy Yoga RYT-500 Yoga Alliance. Tốt nghiệp khóa tu tập chuyên sâu tại Rishikesh (Ấn Độ), chuyên gia trị liệu chuông xoay Himalaya giúp thư giãn sâu.',
    },
    {
      id: 'usr_yf_ins3',
      email: 'instructor3@stuvin.com',
      name: 'Đỗ Minh Châu (HLV Barre)',
      role: 'INSTRUCTOR' as Role,
      workspaceRole: 'INSTRUCTOR' as WorkspaceRole,
      staffId: 'stf_yf_ins3',
      instructorId: 'ins_yf_chau',
      phone: '0909555666',
      specialties: ['Barre Burn', 'Hatha Yoga', 'Contemporary Dance', 'Yin Yoga'],
      bio: 'Tốt nghiệp Học viện Múa TP.HCM và Chứng chỉ Huấn luyện viên Barre Quốc tế. Phong cách giảng dạy trẻ trung, truyền cảm hứng và giàu năng lượng tích cực.',
    },
  ]

  for (const m of yfTeamDef) {
    const user = await upsertUser(m.id, m.email, m.name, false)
    await ensureCredentialAccount(user.id, m.email)

    await prisma.membership.create({
      data: {
        organizationId: yfOrg.id,
        userId: user.id,
        role: m.role,
      },
    })

    await prisma.userWorkspace.create({
      data: {
        userId: user.id,
        workspaceId: yfWorkspace.id,
        role: m.workspaceRole,
        status: 'ACTIVE',
      },
    })

    const staff = await prisma.staffProfile.create({
      data: {
        id: m.staffId,
        organizationId: yfOrg.id,
        userId: user.id,
        fullName: m.name,
        email: m.email,
        phone: m.phone,
        status: 'ACTIVE',
      },
    })

    if (m.instructorId) {
      await prisma.instructorProfile.create({
        data: {
          id: m.instructorId,
          organizationId: yfOrg.id,
          userId: user.id,
          staffProfileId: staff.id,
          fullName: m.name,
          bio: m.bio,
          specialties: m.specialties || [],
          status: 'ACTIVE',
        },
      })
    }
  }

  // -------------------------------------------------------------------------
  // 3.2. LOCATIONS (2), ROOMS (4), SPOT LAYOUTS (2), SPOTS (23)
  // -------------------------------------------------------------------------
  console.log('  📍 Seeding Locations, Rooms, and Spot Layouts...')
  const locQ1 = await prisma.location.create({
    data: {
      id: 'loc_yf_q1',
      organizationId: yfOrg.id,
      name: 'Cơ Sở 1 - Bến Nghé (Quận 1)',
      address: '02 Hải Triều, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh',
    },
  })

  const locQ2 = await prisma.location.create({
    data: {
      id: 'loc_yf_q2',
      organizationId: yfOrg.id,
      name: 'Cơ Sở 2 - Thảo Điền (Quận 2)',
      address: '28 Xuân Thủy, P. Thảo Điền, TP. Thủ Đức, TP. Hồ Chí Minh',
    },
  })

  const roomLotus = await prisma.room.create({
    data: {
      id: 'room_yf_lotus',
      organizationId: yfOrg.id,
      locationId: locQ1.id,
      name: 'Phòng Lotus Yoga Studio',
      capacity: 15,
    },
  })

  const roomReformer = await prisma.room.create({
    data: {
      id: 'room_yf_reformer',
      organizationId: yfOrg.id,
      locationId: locQ1.id,
      name: 'Phòng Pilates Reformer Studio',
      capacity: 8,
    },
  })

  const roomVip = await prisma.room.create({
    data: {
      id: 'room_yf_vip',
      organizationId: yfOrg.id,
      locationId: locQ1.id,
      name: 'Phòng Private Suite 1:1',
      capacity: 2,
    },
  })

  const roomZen = await prisma.room.create({
    data: {
      id: 'room_yf_zen',
      organizationId: yfOrg.id,
      locationId: locQ2.id,
      name: 'Phòng Zen Flow Studio Thảo Điền',
      capacity: 12,
    },
  })

  // Spot layout for Reformer Room (8 spots, 2x4 grid)
  const spotLayoutReformer = await prisma.spotLayout.create({
    data: {
      id: 'spt_lay_yf_reformer',
      organizationId: yfOrg.id,
      roomId: roomReformer.id,
      name: 'Sơ Đồ Máy Reformer (8 Máy)',
      version: 1,
      status: 'ACTIVE',
    },
  })

  for (let i = 1; i <= 8; i++) {
    const row = Math.ceil(i / 4)
    const col = ((i - 1) % 4) + 1
    await prisma.spot.create({
      data: {
        id: `spot_yf_ref_${i}`,
        organizationId: yfOrg.id,
        spotLayoutId: spotLayoutReformer.id,
        label: `Máy Reformer ${i}`,
        ordering: i,
        x: col,
        y: row,
      },
    })
  }

  // Spot layout for Lotus Room (15 spots, 3x5 grid)
  const spotLayoutLotus = await prisma.spotLayout.create({
    data: {
      id: 'spt_lay_yf_lotus',
      organizationId: yfOrg.id,
      roomId: roomLotus.id,
      name: 'Sơ Đồ Thảm Yoga Lotus (15 Thảm)',
      version: 1,
      status: 'ACTIVE',
    },
  })

  for (let i = 1; i <= 15; i++) {
    const row = Math.ceil(i / 5)
    const col = ((i - 1) % 5) + 1
    await prisma.spot.create({
      data: {
        id: `spot_yf_mat_${i}`,
        organizationId: yfOrg.id,
        spotLayoutId: spotLayoutLotus.id,
        label: `Thảm ${i}`,
        ordering: i,
        x: col,
        y: row,
      },
    })
  }

  // -------------------------------------------------------------------------
  // 3.3. OFFERINGS & PRICING (13 CATALOG ITEMS)
  // -------------------------------------------------------------------------
  console.log('  💳 Seeding Offerings and Flat-fee Prices...')
  const offeringsData = [
    {
      id: 'off_yf_gold_unlimited',
      name: 'Gói Hội Viên Vàng - Unlimited 1 Tháng',
      description: 'Tập không giới hạn tất cả các lớp Yoga, Barre và Dance trong vòng 30 ngày. Miễn phí nước detox và khăn tắm.',
      type: 'MEMBERSHIP' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 2500000,
    },
    {
      id: 'off_yf_platinum_all_access',
      name: 'Gói Hội Viên Bạch Kim - All Access 3 Tháng',
      description: 'Đặc quyền luyện tập toàn diện cả Yoga và Pilates Reformer trong 90 ngày. Tặng kèm 2 buổi Private 1:1 cùng Master HLV.',
      type: 'MEMBERSHIP' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 6500000,
    },
    {
      id: 'off_yf_pack_10_yoga',
      name: 'Thẻ 10 Buổi Yoga & Mat Pilates',
      description: 'Thẻ tập 10 buổi linh hoạt thời gian, hạn sử dụng 60 ngày. Trừ 1 credit cho mỗi buổi tham gia.',
      type: 'CREDIT_PACK' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 1800000,
    },
    {
      id: 'off_yf_pack_20_reformer',
      name: 'Thẻ 20 Buổi Pilates Reformer Cao Cấp',
      description: 'Thẻ tập 20 buổi chuyên sâu máy Reformer cùng HLV chứng chỉ Quốc tế. Hạn sử dụng 90 ngày.',
      type: 'CREDIT_PACK' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 5600000,
    },
    {
      id: 'off_yf_trial_3_passes',
      name: 'Gói Trải Nghiệm Khách Mới - 3 Buổi Thử Sức',
      description: 'Gói ưu đãi đặc biệt dành cho khách hàng lần đầu làm quen với STUVIN. Trải nghiệm 3 buổi bất kỳ trong 14 ngày.',
      type: 'INTRO_OFFER' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 299000,
    },
    {
      id: 'off_yf_dropin_yoga',
      name: 'Vé Tập Lẻ 1 Buổi Yoga (Single Class)',
      description: 'Vé tập 1 buổi đơn lẻ lớp Yoga bất kỳ trong ngày.',
      type: 'CLASS' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 220000,
    },
    {
      id: 'off_yf_dropin_reformer',
      name: 'Vé Tập Lẻ 1 Buổi Pilates Reformer',
      description: 'Vé tập 1 buổi đơn lẻ lớp Pilates Reformer 60 phút.',
      type: 'CLASS' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 350000,
    },
    {
      id: 'off_yf_space_rental_1hr',
      name: '1hr Private Room Rental',
      description: '[Space Rental] Thuê phòng tập Lotus hoặc Reformer riêng tư theo khung giờ 60 phút.',
      type: 'SERVICE' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 2500000,
    },
    {
      id: 'off_yf_space_rental_2hr',
      name: '2hr Private Room Rental',
      description: '[Space Rental] Thuê phòng tập 120 phút phục vụ ghi hình, workshop hoặc đào tạo nội bộ.',
      type: 'SERVICE' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 5000000,
    },
    {
      id: 'off_yf_space_rental_3hr',
      name: '3hr Private Room Rental',
      description: '[Space Rental] Gói thuê không gian 3 tiếng trọn vẹn kèm thiết bị âm thanh và ánh sáng.',
      type: 'SERVICE' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 6000000,
    },
    {
      id: 'off_yf_space_rental_3hr_plus',
      name: '3hr+ Half Day Private Rental',
      description: '[Space Rental] Gói thuê nửa ngày bán thời gian chuyên nghiệp cho sự kiện thể chất & chữa lành.',
      type: 'SERVICE' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 8000000,
    },
    {
      id: 'off_yf_priv_yoga_1on1',
      name: 'Private Yoga Masterclass (1:1 hoặc nhóm nhỏ)',
      description: '[Private Yoga] Lớp học cá nhân hóa chỉnh định tuyến cột sống cùng Master Lê Hoàng Nam.',
      type: 'SERVICE' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 1800000,
    },
    {
      id: 'off_yf_priv_reformer_vip',
      name: 'Private Reformer 1:1',
      description: '[Private Pilates] Kèm riêng 1:1 cùng Master HLV Mai Hương trên dàn máy Merrithew cao cấp.',
      type: 'SERVICE' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 2000000,
    },
    {
      id: 'off_yf_corp_wellness',
      name: 'Corporate Wellness Event (Doanh Nghiệp)',
      description: '[Corporate Event] Buổi tập huấn Yoga phục hồi & chuông xoay giải tỏa căng thẳng cho đội ngũ nhân viên.',
      type: 'SERVICE' as OfferingType,
      status: 'ACTIVE' as OfferingStatus,
      price: 5000000,
    },
  ]

  for (const off of offeringsData) {
    const offering = await prisma.offering.create({
      data: {
        id: off.id,
        organizationId: yfOrg.id,
        name: off.name,
        description: off.description,
        type: off.type,
        status: off.status,
      },
    })

    await prisma.offeringPrice.create({
      data: {
        id: `prc_${off.id}`,
        organizationId: yfOrg.id,
        offeringId: offering.id,
        amount: off.price,
        currency: 'VND',
        pricingModel: 'FLAT_FEE' as PricingModel,
        status: 'ACTIVE' as OfferingPriceStatus,
        effectiveFrom: makeVNRelativeDate(-30, 0, 0),
      },
    })
  }

  // -------------------------------------------------------------------------
  // 3.4. CUSTOMER PROFILES (15 PROFILES: 5 PORTAL USERS + 10 STAFF CREATED)
  // -------------------------------------------------------------------------
  console.log('  👤 Seeding Customer Profiles, Portal Access, and Memberships...')

  const portalCustomersDef = [
    {
      id: 'usr_cust_1',
      profileId: 'cp_yf_cust_1',
      email: 'customer1@stuvin.com',
      name: 'Nguyễn Hoàng Yến',
      phone: '0903123456',
      offeringId: 'off_yf_gold_unlimited',
      credits: 999,
      validDays: 30,
      hasWaiver: true,
      status: 'ACTIVE',
      code: 'CUST-0001',
    },
    {
      id: 'usr_cust_2',
      profileId: 'cp_yf_cust_2',
      email: 'customer2@stuvin.com',
      name: 'Trần Đức Minh',
      phone: '0918234567',
      offeringId: 'off_yf_pack_10_yoga',
      credits: 6,
      validDays: 45,
      hasWaiver: true,
      status: 'ACTIVE',
      code: 'CUST-0002',
    },
    {
      id: 'usr_cust_3',
      profileId: 'cp_yf_cust_3',
      email: 'customer3@stuvin.com',
      name: 'Lê Thu Hà',
      phone: '0987345678',
      offeringId: 'off_yf_trial_3_passes',
      credits: 3,
      validDays: 14,
      hasWaiver: false,
      status: 'ACTIVE',
      code: 'CUST-0003',
    },
    {
      id: 'usr_cust_4',
      profileId: 'cp_yf_cust_4',
      email: 'customer4@stuvin.com',
      name: 'Phạm Quốc Bảo',
      phone: '0934567890',
      offeringId: 'off_yf_pack_10_yoga',
      credits: 0,
      validDays: -5, // expired 5 days ago
      hasWaiver: true,
      status: 'EXPIRED',
      code: 'CUST-0004',
    },
    {
      id: 'usr_cust_5',
      profileId: 'cp_yf_cust_5',
      email: 'customer5@stuvin.com',
      name: 'Bùi Tuyết Mai',
      phone: '0908765432',
      offeringId: 'off_yf_gold_unlimited',
      credits: 999,
      validDays: 30,
      hasWaiver: true,
      status: 'ACTIVE',
      code: 'CUST-0005',
    },
    {
      id: 'usr_cust_6',
      profileId: 'cp_yf_cust_6_frozen',
      email: 'customer6@stuvin.com',
      name: 'Đặng Ngọc Trinh (Đang Bảo Lưu)',
      phone: '0906112233',
      offeringId: 'off_yf_gold_unlimited',
      credits: 999,
      validDays: 45,
      hasWaiver: true,
      status: 'FROZEN',
      code: 'CUST-0016',
    },
    {
      id: 'usr_cust_7',
      profileId: 'cp_yf_cust_7_pack1',
      email: 'customer7@stuvin.com',
      name: 'Ngô Minh Khôi (Còn 1 Buổi)',
      phone: '0907223344',
      offeringId: 'off_yf_pack_10_yoga',
      credits: 1,
      validDays: 30,
      hasWaiver: true,
      status: 'ACTIVE',
      code: 'CUST-0017',
    },
    {
      id: 'usr_cust_8',
      profileId: 'cp_yf_cust_8_pack0',
      email: 'customer8@stuvin.com',
      name: 'Võ Hoàng Nam (Hết Buổi)',
      phone: '0908334455',
      offeringId: 'off_yf_pack_10_yoga',
      credits: 0,
      validDays: 20,
      hasWaiver: true,
      status: 'ACTIVE',
      code: 'CUST-0018',
    },
  ]

  for (const c of portalCustomersDef) {
    const user = await upsertUser(c.id, c.email, c.name, false)
    await ensureCredentialAccount(user.id, c.email)

    const profile = await prisma.customerProfile.create({
      data: {
        id: c.profileId,
        organizationId: yfOrg.id,
        userId: user.id,
        code: c.code,
        fullName: c.name,
        email: c.email,
        phone: c.phone,
        status: 'ACTIVE',
      },
    })

    await prisma.customerPortalAccess.create({
      data: {
        organizationId: yfOrg.id,
        userId: user.id,
        customerProfileId: profile.id,
        accessRole: 'SELF',
        status: 'ACTIVE',
      },
    })

    await prisma.userWorkspace.create({
      data: {
        userId: user.id,
        workspaceId: yfWorkspace.id,
        role: 'CUSTOMER' as WorkspaceRole,
        status: 'ACTIVE',
      },
    })

    // Entitlement
    const validUntil = makeVNRelativeDate(c.validDays, 23, 59)
    const entitlement = await prisma.entitlement.create({
      data: {
        id: `ent_${c.profileId}`,
        organizationId: yfOrg.id,
        customerId: profile.id,
        offeringId: c.offeringId,
        initialCredits: c.credits === 1 || c.credits === 0 ? 10 : c.credits,
        remainingCredits: c.credits,
        status: (c.status === 'ACTIVE' ? 'ACTIVE' : c.status === 'FROZEN' ? 'FROZEN' : 'EXPIRED') as EntitlementStatus,
        validFrom: makeVNRelativeDate(-10, 0, 0),
        validUntil,
      },
    })

    if (c.status === 'FROZEN') {
      await prisma.membershipFreeze.create({
        data: {
          id: `frz_${c.profileId}`,
          organizationId: yfOrg.id,
          membershipId: entitlement.id,
          startDate: makeVNRelativeDate(-3, 0, 0),
          endDate: makeVNRelativeDate(11, 23, 59),
          status: 'ACTIVE',
          reason: 'Đi công tác nước ngoài 14 ngày',
        },
      })
    }

    // Signed waiver
    if (c.hasWaiver) {
      await prisma.signedWaiver.create({
        data: {
          id: `wv_${c.profileId}`,
          organizationId: yfOrg.id,
          participantCustomerProfileId: profile.id,
          signerUserId: user.id,
          signerFullName: c.name,
          signerEmail: c.email,
          waiverType: 'GENERAL',
          waiverTitle: 'Giấy Miễn Trừ Trách Nhiệm Tập Luyện Yoga Flow',
          waiverVersion: 'v2.0',
          contentSnapshot: 'Tôi cam kết đủ điều kiện thể lực và tuân thủ mọi hướng dẫn an toàn từ HLV...',
          contentHash: crypto.createHash('sha256').update(c.name + yfOrg.id).digest('hex'),
        },
      })
    }
  }

  // 10 Staff-created customer profiles (without User account)
  const staffCreatedCustomers = [
    { id: 'cp_yf_cust_6', name: 'Vũ Minh Tuấn', email: 'tuan.vu@stuvin.com', phone: '0911000001', code: 'CUST-0006' },
    { id: 'cp_yf_cust_7', name: 'Đoàn Hương Giang', email: 'giang.doan@stuvin.com', phone: '0911000002', code: 'CUST-0007' },
    { id: 'cp_yf_cust_8', name: 'Bùi Minh Khang (Bé Khang)', email: 'khang.bui@stuvin.com', phone: '0911000003', code: 'CUST-0008' },
    { id: 'cp_yf_cust_9', name: 'Bùi Minh Châu (Bé Châu)', email: 'chau.bui@stuvin.com', phone: '0911000004', code: 'CUST-0009' },
    { id: 'cp_yf_cust_10', name: 'Ngô Kiến Huy', email: 'huy.ngo@stuvin.com', phone: '0911000005', code: 'CUST-0010' },
    { id: 'cp_yf_cust_11', name: 'Hồ Ngọc Hà', email: 'ha.ho@stuvin.com', phone: '0911000006', code: 'CUST-0011' },
    { id: 'cp_yf_cust_12', name: 'Lâm Vỹ Dạ', email: 'da.lam@stuvin.com', phone: '0911000007', code: 'CUST-0012' },
    { id: 'cp_yf_cust_13', name: 'Ninh Dương Lan Ngọc', email: 'ngoc.ninh@stuvin.com', phone: '0911000008', code: 'CUST-0013' },
    { id: 'cp_yf_cust_14', name: 'Trấn Thành', email: 'thanh.tran@stuvin.com', phone: '0911000009', code: 'CUST-0014' },
    { id: 'cp_yf_cust_15', name: 'Hari Won', email: 'hari.won@stuvin.com', phone: '0911000010', code: 'CUST-0015' },
  ]

  for (const s of staffCreatedCustomers) {
    await prisma.customerProfile.create({
      data: {
        id: s.id,
        organizationId: yfOrg.id,
        code: s.code,
        fullName: s.name,
        email: s.email,
        phone: s.phone,
        status: 'ACTIVE',
      },
    })
  }

  // Customer Relationships (Guardian & Dependents: Mai -> Khang, Mai -> Châu)
  await prisma.customerRelationship.create({
    data: {
      id: 'rel_mai_khang',
      organizationId: yfOrg.id,
      customerId: 'cp_yf_cust_5',
      relatedCustomerId: 'cp_yf_cust_8',
      relationshipType: 'GUARDIAN' as CustomerRelationshipType,
      isPrimaryContact: true,
      isEmergencyContact: true,
      isFinancialContact: true,
    },
  })

  await prisma.customerRelationship.create({
    data: {
      id: 'rel_mai_chau',
      organizationId: yfOrg.id,
      customerId: 'cp_yf_cust_5',
      relatedCustomerId: 'cp_yf_cust_9',
      relationshipType: 'GUARDIAN' as CustomerRelationshipType,
      isPrimaryContact: true,
      isEmergencyContact: true,
      isFinancialContact: true,
    },
  })

  // Customer Tag Definitions & Assignments
  const tagVip = await prisma.customerTagDefinition.create({
    data: {
      id: 'tag_yf_vip',
      organizationId: yfOrg.id,
      name: 'VIP',
      color: '#F59E0B',
      description: 'Hội viên VIP tập luyện thường xuyên',
      status: 'ACTIVE' as TagStatus,
    },
  })

  const tagNew = await prisma.customerTagDefinition.create({
    data: {
      id: 'tag_yf_new',
      organizationId: yfOrg.id,
      name: 'Khách Mới',
      color: '#10B981',
      description: 'Khách hàng mới trải nghiệm trong vòng 30 ngày',
      status: 'ACTIVE' as TagStatus,
    },
  })

  const tagAtRisk = await prisma.customerTagDefinition.create({
    data: {
      id: 'tag_yf_at_risk',
      organizationId: yfOrg.id,
      name: 'Nguy Cơ Rời Bỏ',
      color: '#EF4444',
      description: 'Hội viên đã hết hạn hoặc vắng mặt trên 14 ngày',
      status: 'ACTIVE' as TagStatus,
    },
  })

  await prisma.customerTagAssignment.createMany({
    data: [
      { id: 'cta_yf_1', organizationId: yfOrg.id, customerId: 'cp_yf_cust_1', tagId: tagVip.id, assignedBy: 'stf_yf_frontdesk' },
      { id: 'cta_yf_2', organizationId: yfOrg.id, customerId: 'cp_yf_cust_5', tagId: tagVip.id, assignedBy: 'stf_yf_frontdesk' },
      { id: 'cta_yf_3', organizationId: yfOrg.id, customerId: 'cp_yf_cust_3', tagId: tagNew.id, assignedBy: 'stf_yf_operator' },
      { id: 'cta_yf_4', organizationId: yfOrg.id, customerId: 'cp_yf_cust_4', tagId: tagAtRisk.id, assignedBy: 'stf_yf_operator' },
    ],
  })

  // Customer Notes
  await prisma.customerNote.createMany({
    data: [
      {
        id: 'cn_yf_1',
        organizationId: yfOrg.id,
        customerId: 'cp_yf_cust_1',
        body: 'Khách VIP yêu thích vị trí thảm gần cửa sổ view trung tâm, tập rất đều đặn 4 buổi/tuần.',
        authorName: 'Võ Thị Mai (Lễ Tân)',
        authorUserId: 'usr_yf_frontdesk',
      },
      {
        id: 'cn_yf_2',
        organizationId: yfOrg.id,
        customerId: 'cp_yf_cust_3',
        body: 'Khách đăng ký gói trải nghiệm, tiền sử căng cơ cổ chân nhẹ cần HLV chú ý căn chỉnh.',
        authorName: 'Nguyễn Lan Anh (Quản Lý)',
        authorUserId: 'usr_yf_operator',
      },
      {
        id: 'cn_yf_3',
        organizationId: yfOrg.id,
        customerId: 'cp_yf_cust_4',
        body: 'Gói thẻ đã hết hạn 5 ngày trước, lễ tân đã gọi điện chăm sóc và gửi ưu đãi gia hạn 10%.',
        authorName: 'Võ Thị Mai (Lễ Tân)',
        authorUserId: 'usr_yf_frontdesk',
      },
      {
        id: 'cn_yf_4',
        organizationId: yfOrg.id,
        customerId: 'cp_yf_cust_5',
        body: 'Phụ huynh đăng ký 2 bé Khang và Châu tham gia lớp Năng Khiếu Yoga & Múa Thiếu Nhi cuối tuần.',
        authorName: 'Võ Thị Mai (Lễ Tân)',
        authorUserId: 'usr_yf_frontdesk',
      },
    ],
  })

  // Customer Custom Field Definitions & Values
  const cfdSource = await prisma.customerCustomFieldDefinition.create({
    data: {
      id: 'cfd_yf_source',
      organizationId: yfOrg.id,
      key: 'referral_source',
      label: 'Nguồn Biết Đến Studio',
      fieldType: 'SINGLE_SELECT' as CustomFieldType,
      options: ['Facebook', 'Instagram', 'Bạn Bè Giới Thiệu', 'TikTok', 'Biển Hiệu'],
    },
  })

  const cfdGoal = await prisma.customerCustomFieldDefinition.create({
    data: {
      id: 'cfd_yf_goal',
      organizationId: yfOrg.id,
      key: 'fitness_goal',
      label: 'Mục Tiêu Tập Luyện',
      fieldType: 'TEXT' as CustomFieldType,
      options: [],
    },
  })

  await prisma.customerCustomFieldValue.createMany({
    data: [
      {
        id: 'cfv_yf_1',
        organizationId: yfOrg.id,
        customerId: 'cp_yf_cust_1',
        fieldDefinitionId: cfdSource.id,
        valueText: 'Instagram',
      },
      {
        id: 'cfv_yf_2',
        organizationId: yfOrg.id,
        customerId: 'cp_yf_cust_1',
        fieldDefinitionId: cfdGoal.id,
        valueText: 'Duy trì vóc dáng thon gọn và cân bằng nội tâm',
      },
      {
        id: 'cfv_yf_3',
        organizationId: yfOrg.id,
        customerId: 'cp_yf_cust_2',
        fieldDefinitionId: cfdSource.id,
        valueText: 'Bạn Bè Giới Thiệu',
      },
      {
        id: 'cfv_yf_4',
        organizationId: yfOrg.id,
        customerId: 'cp_yf_cust_2',
        fieldDefinitionId: cfdGoal.id,
        valueText: 'Phục hồi đau lưng dưới do ngồi văn phòng',
      },
    ],
  })

  // -------------------------------------------------------------------------
  // 3.5. CLASS SCHEDULES (8 SCHEDULES COVERING ALL TYPES)
  // -------------------------------------------------------------------------
  console.log('  🗓️ Seeding 8 Class Schedules...')
  const schedulesDef = [
    {
      id: 'cs_yf_vinyasa_morning',
      name: 'Morning Energy Vinyasa Flow',
      description: 'Đánh thức nguồn năng lượng tươi mới mỗi sáng bằng chuỗi chuyển động nhịp nhàng kết hợp kỹ thuật thở Pranayama.',
      instructorId: 'ins_yf_nam',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      capacity: 15,
      rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261231T170000Z',
      fee: 200000,
      classType: 'CLASS',
      tags: ['Yoga', 'Vinyasa', 'Sáng Sớm'],
    },
    {
      id: 'cs_yf_reformer_align',
      name: 'Pilates Reformer & Core Alignment',
      description: 'Lớp học Pilates Reformer chuyên sâu tăng cường sức mạnh cơ trọng tâm, căn chỉnh cột sống và định hình vóc dáng thon gọn.',
      instructorId: 'ins_yf_huong',
      roomId: roomReformer.id,
      locationId: locQ1.id,
      capacity: 8,
      rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261231T170000Z',
      fee: 350000,
      classType: 'CLASS',
      tags: ['Pilates', 'Core', 'Reformer'],
    },
    {
      id: 'cs_yf_yin_soundbath',
      name: 'Yin Yoga & Himalaya Sound Bath Workshop',
      description: 'Thư giãn sâu các tầng cơ khớp qua các tư thế Yin Yoga tĩnh tại kết hợp tần số chữa lành của chuông xoay Tây Tạng.',
      instructorId: 'ins_yf_nam',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      capacity: 15,
      rrule: 'FREQ=WEEKLY;BYDAY=TU,TH,SU;UNTIL=20261231T170000Z',
      fee: 280000,
      classType: 'WORKSHOP',
      tags: ['Workshop', 'Sound Bath', 'Yin Yoga', 'Trị Liệu'],
    },
    {
      id: 'cs_yf_barre_burn',
      name: 'Barre Sculpt & Tone Cardio',
      description: 'Sự hòa quyện tuyệt vời giữa múa Ballet, Pilates và Yoga. Đốt cháy calo mạnh mẽ, làm săn chắc đùi, bắp tay và mông.',
      instructorId: 'ins_yf_chau',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      capacity: 15,
      rrule: 'FREQ=WEEKLY;BYDAY=TU,TH,SA;UNTIL=20261231T170000Z',
      fee: 220000,
      classType: 'CLASS',
      tags: ['Barre', 'Cardio', 'Sculpt'],
    },
    {
      id: 'cs_yf_hatha_healing',
      name: 'Hatha Yoga Trị Liệu & Cột Sống Thảo Điền',
      description: 'Lớp học phù hợp cho mọi cấp độ, kéo giãn cơ cổ vai gáy, mở khớp hông và giải tỏa căng thẳng toàn diện.',
      instructorId: 'ins_yf_chau',
      roomId: roomZen.id,
      locationId: locQ2.id,
      capacity: 12,
      rrule: 'FREQ=WEEKLY;BYDAY=SA,SU;UNTIL=20261231T170000Z',
      fee: 220000,
      classType: 'CLASS',
      tags: ['Hatha Yoga', 'Trị Liệu', 'Cột Sống'],
    },
    {
      id: 'cs_yf_course_200h',
      name: 'Khóa Học Chuyên Sâu Yoga & Alignment 200H RYT',
      description: 'Khóa đào tạo chuyên sâu về giải phẫu định tuyến, kỹ thuật thở Pranayama và triết lý Yoga chuẩn quốc tế.',
      instructorId: 'ins_yf_nam',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      capacity: 12,
      rrule: 'FREQ=WEEKLY;BYDAY=SA,SU;UNTIL=20261231T170000Z',
      fee: 15000000,
      classType: 'COURSE',
      tags: ['Course', 'Đào Tạo HLV', '200H RYT', 'Alignment'],
    },
    {
      id: 'cs_yf_semester_fall',
      name: 'Kỳ Học Chuyển Hóa Cơ Thể & Thân Tâm (Semester Fall 2026)',
      description: 'Chương trình học định kỳ theo học kỳ 12 tuần kết hợp Pilates Reformer, dinh dưỡng và lối sống tỉnh thức trọn vẹn.',
      instructorId: 'ins_yf_huong',
      roomId: roomReformer.id,
      locationId: locQ1.id,
      capacity: 8,
      rrule: 'FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20261231T170000Z',
      fee: 8500000,
      classType: 'SEMESTER',
      tags: ['Semester', 'Pilates', '12 Tuần', 'Chuyển Hóa'],
    },
    {
      id: 'cs_yf_private_pt',
      name: 'Pilates Reformer Private Class',
      description: 'Lớp học riêng tư (Private Class) cùng HLV Mai Hương. Link đăng ký được phân phối riêng cho học viên được chỉ định.',
      instructorId: 'ins_yf_huong',
      roomId: roomVip.id,
      locationId: locQ1.id,
      capacity: 2,
      rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261231T170000Z',
      fee: 750000,
      classType: 'PRIVATE_CLASS',
      isPrivate: true,
      tags: ['Private', 'Pilates'],
    },
  ]

  for (const s of schedulesDef) {
    await prisma.classSchedule.create({
      data: {
        id: s.id,
        organizationId: yfOrg.id,
        name: s.name,
        description: s.description,
        instructorProfileId: s.instructorId,
        roomId: s.roomId,
        locationId: s.locationId,
        maxCapacity: s.capacity,
        recurringRule: s.rrule,
        enrollmentFeeAmount: s.fee,
        enrollmentFeeCurrency: 'VND',
        startAt: makeVNRelativeDate(0, 8, 0),
        endAt: makeVNRelativeDate(60, 20, 0),
        classType: s.classType || 'CLASS',
        isPrivate: s.isPrivate ?? false,
        tags: s.tags || [],
        status: 'SCHEDULED' as ClassScheduleStatus,
      },
    })
  }

  // -------------------------------------------------------------------------
  // 3.6. TUITION LEDGERS & CONDITIONAL DISCOUNTS
  // -------------------------------------------------------------------------
  console.log('  📚 Seeding 2 Tuition Ledgers with Installments and Discounts...')

  // Ledger 1: Kids Yoga & Movement Tuition Ledger
  const kidsTuition = await prisma.tuitionLedger.create({
    data: {
      id: 'tl_yf_kids_movement',
      organizationId: yfOrg.id,
      name: 'Lớp Năng Khiếu Yoga & Múa Trẻ Em (Kỳ Thu - Đông 2026)',
      description: 'Chương trình rèn luyện thể chất, cột sống và sự dẻo dai cho lứa tuổi 5 - 12. Hỗ trợ chính sách ưu đãi học phí cho gia đình có nhiều con cùng theo học.',
      onlyAllowBookingsViaTuitionLedger: false,
      totalTuitionPriceCap: new Prisma.Decimal('6000000'),
      registrationFeePerChild: new Prisma.Decimal('200000'),
      maxRegistrationFeePerParent: new Prisma.Decimal('400000'),
      registrationFeeTiming: 'AT_FIRST_INSTALLMENT' as RegistrationFeeTiming,
      noRegistrationFeeIntervalDays: 0,
      currency: 'VND',
      status: 'ACTIVE',
    },
  })

  await prisma.tuitionLedgerInstallment.createMany({
    data: [
      {
        id: 'tli_yf_kids_1',
        organizationId: yfOrg.id,
        tuitionLedgerId: kidsTuition.id,
        installmentNumber: 1,
        dueAt: makeVNRelativeDate(10, 8, 0),
        amount: new Prisma.Decimal('2500000'),
      },
      {
        id: 'tli_yf_kids_2',
        organizationId: yfOrg.id,
        tuitionLedgerId: kidsTuition.id,
        installmentNumber: 2,
        dueAt: makeVNRelativeDate(40, 8, 0),
        amount: new Prisma.Decimal('2500000'),
      },
      {
        id: 'tli_yf_kids_3',
        organizationId: yfOrg.id,
        tuitionLedgerId: kidsTuition.id,
        installmentNumber: 3,
        dueAt: makeVNRelativeDate(70, 8, 0),
        amount: new Prisma.Decimal('1000000'),
      },
    ],
  })

  await prisma.tuitionLedgerDiscount.createMany({
    data: [
      {
        id: 'tld_yf_kids_2plus',
        organizationId: yfOrg.id,
        tuitionLedgerId: kidsTuition.id,
        category: 'NUMBER_OF_CHILDREN' as TuitionDiscountCategory,
        minValue: new Prisma.Decimal('2'),
        discountType: 'PERCENTAGE' as TuitionDiscountType,
        discountValue: new Prisma.Decimal('10'),
      },
      {
        id: 'tld_yf_kids_3plus',
        organizationId: yfOrg.id,
        tuitionLedgerId: kidsTuition.id,
        category: 'NUMBER_OF_CHILDREN' as TuitionDiscountCategory,
        minValue: new Prisma.Decimal('3'),
        discountType: 'PERCENTAGE' as TuitionDiscountType,
        discountValue: new Prisma.Decimal('20'),
      },
    ],
  })

  // Ledger 2: Comprehensive Pilates TTC 200H Tuition Ledger
  const pilatesTuition = await prisma.tuitionLedger.create({
    data: {
      id: 'tl_yf_pilates_ttc',
      organizationId: yfOrg.id,
      name: 'Khóa Đào Tạo HLV Pilates Toàn Diện 200H (Kỳ Mùa Thu 2026)',
      description: 'Chương trình đào tạo HLV Pilates Reformer & Cadillac chuyên sâu cấp chứng chỉ quốc tế. Đóng học phí chia làm 3 đợt cố định.',
      onlyAllowBookingsViaTuitionLedger: true,
      totalTuitionPriceCap: new Prisma.Decimal('35000000'),
      registrationFeePerChild: new Prisma.Decimal('500000'),
      maxRegistrationFeePerParent: new Prisma.Decimal('1000000'),
      registrationFeeTiming: 'AT_CHECKOUT' as RegistrationFeeTiming,
      noRegistrationFeeIntervalDays: 0,
      currency: 'VND',
      status: 'ACTIVE',
    },
  })

  await prisma.tuitionLedgerInstallment.createMany({
    data: [
      {
        id: 'tli_yf_pilates_1',
        organizationId: yfOrg.id,
        tuitionLedgerId: pilatesTuition.id,
        installmentNumber: 1,
        dueAt: makeVNRelativeDate(5, 8, 0),
        amount: new Prisma.Decimal('15000000'),
      },
      {
        id: 'tli_yf_pilates_2',
        organizationId: yfOrg.id,
        tuitionLedgerId: pilatesTuition.id,
        installmentNumber: 2,
        dueAt: makeVNRelativeDate(35, 8, 0),
        amount: new Prisma.Decimal('10000000'),
      },
      {
        id: 'tli_yf_pilates_3',
        organizationId: yfOrg.id,
        tuitionLedgerId: pilatesTuition.id,
        installmentNumber: 3,
        dueAt: makeVNRelativeDate(65, 8, 0),
        amount: new Prisma.Decimal('10000000'),
      },
    ],
  })

  await prisma.tuitionLedgerDiscount.create({
    data: {
      id: 'tld_yf_pilates_group',
      organizationId: yfOrg.id,
      tuitionLedgerId: pilatesTuition.id,
      category: 'NUMBER_OF_BOOKINGS' as TuitionDiscountCategory,
      minValue: new Prisma.Decimal('2'),
      discountType: 'PERCENTAGE' as TuitionDiscountType,
      discountValue: new Prisma.Decimal('10'),
    },
  })

  // Link Course & Semester schedules to tuition ledgers (required by tuition assignment constraint)
  await prisma.classSchedule.update({
    where: { id: 'cs_yf_semester_fall' },
    data: { tuitionLedgerId: kidsTuition.id },
  })
  await prisma.classSchedule.update({
    where: { id: 'cs_yf_course_200h' },
    data: { tuitionLedgerId: pilatesTuition.id },
  })

  // -------------------------------------------------------------------------
  // 3.7. CLASS SESSIONS (-3 TO +7 DAYS), ENROLLMENTS & ATTENDANCE
  // -------------------------------------------------------------------------
  console.log('  🕒 Generating Class Sessions, Enrollments, and Attendance Records (-3 to +7 days)...')

  const sessionsDef = [
    // DAY -3 (Completed)
    {
      id: 'sess_yf_past_d3_1',
      scheduleId: 'cs_yf_vinyasa_morning',
      startsAt: makeVNRelativeDate(-3, 6, 30),
      endsAt: makeVNRelativeDate(-3, 7, 30),
      status: 'COMPLETED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_1', status: 'PRESENT' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_2', status: 'PRESENT' as AttendanceStatus },
      ],
    },
    {
      id: 'sess_yf_past_d3_2',
      scheduleId: 'cs_yf_reformer_align',
      startsAt: makeVNRelativeDate(-3, 18, 0),
      endsAt: makeVNRelativeDate(-3, 19, 0),
      status: 'COMPLETED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_1', status: 'PRESENT' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_4', status: 'ABSENT' as AttendanceStatus, note: 'Vắng có phép' },
      ],
    },
    // DAY -2 (Completed)
    {
      id: 'sess_yf_past_d2_1',
      scheduleId: 'cs_yf_barre_burn',
      startsAt: makeVNRelativeDate(-2, 11, 45),
      endsAt: makeVNRelativeDate(-2, 12, 45),
      status: 'COMPLETED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_1', status: 'PRESENT' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_3', status: 'PRESENT' as AttendanceStatus },
      ],
    },
    {
      id: 'sess_yf_past_d2_2',
      scheduleId: 'cs_yf_yin_soundbath',
      startsAt: makeVNRelativeDate(-2, 19, 15),
      endsAt: makeVNRelativeDate(-2, 20, 30),
      status: 'COMPLETED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_5', status: 'PRESENT' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_6', status: 'PRESENT' as AttendanceStatus },
      ],
    },
    // DAY -1 (Completed with Late / Absent)
    {
      id: 'sess_yf_past_d1_1',
      scheduleId: 'cs_yf_vinyasa_morning',
      startsAt: makeVNRelativeDate(-1, 6, 30),
      endsAt: makeVNRelativeDate(-1, 7, 30),
      status: 'COMPLETED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_1', status: 'PRESENT' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_2', status: 'PRESENT' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_5', status: 'LATE' as AttendanceStatus, note: 'Trễ 10 phút' },
      ],
    },
    {
      id: 'sess_yf_past_d1_2',
      scheduleId: 'cs_yf_reformer_align',
      startsAt: makeVNRelativeDate(-1, 18, 0),
      endsAt: makeVNRelativeDate(-1, 19, 0),
      status: 'COMPLETED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_1', status: 'PRESENT' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_4', status: 'ABSENT' as AttendanceStatus, note: 'Vắng không phép' },
      ],
    },
    // TODAY (DAY 0): Morning = COMPLETED, Afternoon/Evening = SCHEDULED
    {
      id: 'sess_yf_today_morning_1',
      scheduleId: 'cs_yf_vinyasa_morning',
      startsAt: makeVNRelativeDate(0, 6, 30),
      endsAt: makeVNRelativeDate(0, 7, 30),
      status: 'COMPLETED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_1', status: 'PRESENT' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_2', status: 'PRESENT' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_7', status: 'PRESENT' as AttendanceStatus },
      ],
    },
    {
      id: 'sess_yf_today_morning_2',
      scheduleId: 'cs_yf_reformer_align',
      startsAt: makeVNRelativeDate(0, 8, 0),
      endsAt: makeVNRelativeDate(0, 9, 0),
      status: 'COMPLETED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_1', status: 'PRESENT' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_5', status: 'PRESENT' as AttendanceStatus },
      ],
    },
    {
      id: 'sess_yf_today_noon',
      scheduleId: 'cs_yf_barre_burn',
      startsAt: makeVNRelativeDate(0, 11, 45),
      endsAt: makeVNRelativeDate(0, 12, 45),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_1', status: 'PENDING' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_3', status: 'PENDING' as AttendanceStatus },
      ],
    },
    {
      id: 'sess_yf_today_afternoon_1',
      scheduleId: 'cs_yf_course_200h',
      startsAt: makeVNRelativeDate(0, 14, 0),
      endsAt: makeVNRelativeDate(0, 16, 30),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_1', status: 'PENDING' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_6', status: 'PENDING' as AttendanceStatus },
      ],
    },
    {
      id: 'sess_yf_today_afternoon_2',
      scheduleId: 'cs_yf_semester_fall',
      startsAt: makeVNRelativeDate(0, 16, 0),
      endsAt: makeVNRelativeDate(0, 17, 15),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_2', status: 'PENDING' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_7', status: 'PENDING' as AttendanceStatus },
      ],
    },
    {
      id: 'sess_yf_today_evening_1',
      scheduleId: 'cs_yf_reformer_align',
      startsAt: makeVNRelativeDate(0, 17, 45),
      endsAt: makeVNRelativeDate(0, 18, 45),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_1', status: 'PENDING' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_2', status: 'PENDING' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_5', status: 'PENDING' as AttendanceStatus },
      ],
    },
    {
      id: 'sess_yf_today_evening_2',
      scheduleId: 'cs_yf_yin_soundbath',
      startsAt: makeVNRelativeDate(0, 19, 15),
      endsAt: makeVNRelativeDate(0, 20, 30),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_1', status: 'PENDING' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_3', status: 'PENDING' as AttendanceStatus },
        { customerProfileId: 'cp_yf_cust_10', status: 'PENDING' as AttendanceStatus },
      ],
    },
    // DAY +1 (Tomorrow)
    {
      id: 'sess_yf_fut_d1_1',
      scheduleId: 'cs_yf_vinyasa_morning',
      startsAt: makeVNRelativeDate(1, 8, 0),
      endsAt: makeVNRelativeDate(1, 9, 15),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_2', status: 'PENDING' as AttendanceStatus },
      ],
    },
    {
      id: 'sess_yf_fut_d1_2',
      scheduleId: 'cs_yf_reformer_align',
      startsAt: makeVNRelativeDate(1, 18, 30),
      endsAt: makeVNRelativeDate(1, 19, 30),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [
        { customerProfileId: 'cp_yf_cust_1', status: 'PENDING' as AttendanceStatus },
      ],
    },
    // DAY +2 (Thảo Điền)
    {
      id: 'sess_yf_fut_d2_1',
      scheduleId: 'cs_yf_hatha_healing',
      startsAt: makeVNRelativeDate(2, 9, 0),
      endsAt: makeVNRelativeDate(2, 10, 15),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [],
    },
    // DAY +3
    {
      id: 'sess_yf_fut_d3_1',
      scheduleId: 'cs_yf_course_200h',
      startsAt: makeVNRelativeDate(3, 14, 0),
      endsAt: makeVNRelativeDate(3, 16, 30),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [],
    },
    // DAY +4
    {
      id: 'sess_yf_fut_d4_1',
      scheduleId: 'cs_yf_semester_fall',
      startsAt: makeVNRelativeDate(4, 16, 0),
      endsAt: makeVNRelativeDate(4, 17, 15),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [],
    },
    // DAY +5
    {
      id: 'sess_yf_fut_d5_1',
      scheduleId: 'cs_yf_yin_soundbath',
      startsAt: makeVNRelativeDate(5, 19, 15),
      endsAt: makeVNRelativeDate(5, 20, 30),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [],
    },
    // DAY +6
    {
      id: 'sess_yf_fut_d6_1',
      scheduleId: 'cs_yf_barre_burn',
      startsAt: makeVNRelativeDate(6, 10, 0),
      endsAt: makeVNRelativeDate(6, 11, 0),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [],
    },
    // DAY +7
    {
      id: 'sess_yf_fut_d7_1',
      scheduleId: 'cs_yf_vinyasa_morning',
      startsAt: makeVNRelativeDate(7, 8, 30),
      endsAt: makeVNRelativeDate(7, 9, 30),
      status: 'SCHEDULED' as ClassSessionStatus,
      attendees: [],
    },
  ]

  for (const sess of sessionsDef) {
    const session = await prisma.classSession.create({
      data: {
        id: sess.id,
        organizationId: yfOrg.id,
        classScheduleId: sess.scheduleId,
        startsAt: sess.startsAt,
        endsAt: sess.endsAt,
        status: sess.status,
      },
    })

    for (const att of sess.attendees) {
      const enrollmentId = `enr_${session.id}_${att.customerProfileId}`
      const enrollment = await prisma.enrollment.create({
        data: {
          id: enrollmentId,
          organizationId: yfOrg.id,
          customerProfileId: att.customerProfileId,
          classScheduleId: sess.scheduleId,
          classSessionId: session.id,
          status: 'ACTIVE',
        },
      })

      await prisma.attendanceRecord.create({
        data: {
          id: `att_${enrollment.id}`,
          organizationId: yfOrg.id,
          classSessionId: session.id,
          customerProfileId: att.customerProfileId,
          enrollmentId: enrollment.id,
          status: att.status,
          checkInMethod: 'MANUAL',
          recordedBy: 'stf_yf_frontdesk',
          note: att.note || null,
        },
      })
    }
  }

  // -------------------------------------------------------------------------
  // 3.8. APPOINTMENTS (10 REALISTIC SERVICES APPOINTMENTS)
  // -------------------------------------------------------------------------
  console.log('  📌 Seeding 10 STUVIN-standard Appointments...')
  const appointmentsDef = [
    // 1. Yesterday (COMPLETED)
    {
      id: 'apt_yf_001',
      offeringId: 'off_yf_space_rental_1hr',
      customerId: 'cp_yf_cust_1',
      teacherId: 'ins_yf_nam',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      startAt: makeVNRelativeDate(-1, 9, 0),
      endAt: makeVNRelativeDate(-1, 10, 0),
      durationMinutes: 60,
      status: 'COMPLETED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('2500000'),
      currency: 'VND',
      confirmedAt: makeVNRelativeDate(-2, 14, 0),
      completedAt: makeVNRelativeDate(-1, 10, 0),
      notes: 'Khách VIP Nguyễn Hoàng Yến đặt phòng Lotus tập luyện cá nhân',
    },
    // 2. Yesterday (COMPLETED)
    {
      id: 'apt_yf_002',
      offeringId: 'off_yf_priv_yoga_1on1',
      customerId: 'cp_yf_cust_2',
      teacherId: 'ins_yf_nam',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      startAt: makeVNRelativeDate(-1, 15, 0),
      endAt: makeVNRelativeDate(-1, 16, 0),
      durationMinutes: 60,
      status: 'COMPLETED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('1800000'),
      currency: 'VND',
      confirmedAt: makeVNRelativeDate(-2, 10, 0),
      completedAt: makeVNRelativeDate(-1, 16, 0),
      notes: 'Buổi Private Yoga chỉnh tư thế cột sống cùng Master Nam',
    },
    // 3. 2 days ago (NO SHOW)
    {
      id: 'apt_yf_003',
      offeringId: 'off_yf_priv_yoga_1on1',
      customerId: 'cp_yf_cust_4',
      teacherId: 'ins_yf_nam',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      startAt: makeVNRelativeDate(-2, 16, 0),
      endAt: makeVNRelativeDate(-2, 17, 0),
      durationMinutes: 60,
      status: 'NO_SHOW' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('1800000'),
      currency: 'VND',
      confirmedAt: makeVNRelativeDate(-3, 10, 0),
      notes: 'Hội viên không đến và không báo trước',
    },
    // 4. Yesterday (CANCELLED)
    {
      id: 'apt_yf_004',
      offeringId: 'off_yf_corp_wellness',
      customerId: 'cp_yf_cust_10',
      teacherId: 'ins_yf_chau',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      startAt: makeVNRelativeDate(-1, 14, 0),
      endAt: makeVNRelativeDate(-1, 16, 0),
      durationMinutes: 120,
      status: 'CANCELLED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('5000000'),
      currency: 'VND',
      notes: 'Khách dời lịch công tác sang tuần sau',
    },
    // 5. Today (CONFIRMED)
    {
      id: 'apt_yf_005',
      offeringId: 'off_yf_space_rental_1hr',
      customerId: 'cp_yf_cust_3',
      teacherId: 'ins_yf_huong',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      startAt: makeVNRelativeDate(0, 9, 30),
      endAt: makeVNRelativeDate(0, 10, 30),
      durationMinutes: 60,
      status: 'CONFIRMED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('2500000'),
      currency: 'VND',
      confirmedAt: makeVNRelativeDate(-1, 16, 0),
      notes: 'Thuê phòng tập sáng, chuẩn bị tinh dầu bưởi',
    },
    // 6. Today (CONFIRMED)
    {
      id: 'apt_yf_006',
      offeringId: 'off_yf_priv_yoga_1on1',
      customerId: 'cp_yf_cust_5',
      teacherId: 'ins_yf_nam',
      roomId: roomVip.id,
      locationId: locQ1.id,
      startAt: makeVNRelativeDate(0, 14, 0),
      endAt: makeVNRelativeDate(0, 15, 0),
      durationMinutes: 60,
      status: 'CONFIRMED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('1800000'),
      currency: 'VND',
      confirmedAt: makeVNRelativeDate(-1, 18, 0),
      notes: 'Phục hồi cổ vai gáy cho khách Bùi Tuyết Mai',
    },
    // 7. Tomorrow (CONFIRMED)
    {
      id: 'apt_yf_007',
      offeringId: 'off_yf_space_rental_2hr',
      customerId: 'cp_yf_cust_1',
      teacherId: 'ins_yf_chau',
      roomId: roomLotus.id,
      locationId: locQ1.id,
      startAt: makeVNRelativeDate(1, 10, 0),
      endAt: makeVNRelativeDate(1, 12, 0),
      durationMinutes: 120,
      status: 'CONFIRMED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('5000000'),
      currency: 'VND',
      confirmedAt: makeVNRelativeDate(0, 8, 0),
      notes: 'Thuê 2 tiếng quay video hướng dẫn kỹ thuật Vinyasa',
    },
    // 8. Tomorrow (CONFIRMED)
    {
      id: 'apt_yf_008',
      offeringId: 'off_yf_priv_reformer_vip',
      customerId: 'cp_yf_cust_2',
      teacherId: 'ins_yf_huong',
      roomId: roomVip.id,
      locationId: locQ1.id,
      startAt: makeVNRelativeDate(1, 15, 30),
      endAt: makeVNRelativeDate(1, 16, 30),
      durationMinutes: 60,
      status: 'CONFIRMED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('2000000'),
      currency: 'VND',
      confirmedAt: makeVNRelativeDate(0, 8, 30),
      notes: 'Tập kèm 1:1 Pilates Reformer cơ bản',
    },
    // 9. Day +2 (REQUESTED)
    {
      id: 'apt_yf_009',
      offeringId: 'off_yf_priv_yoga_1on1',
      customerId: 'cp_yf_cust_6',
      teacherId: 'ins_yf_nam',
      roomId: null,
      locationId: locQ1.id,
      startAt: makeVNRelativeDate(2, 18, 30),
      endAt: makeVNRelativeDate(2, 19, 30),
      durationMinutes: 60,
      status: 'REQUESTED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('1800000'),
      currency: 'VND',
      notes: 'Khách mong muốn xếp phòng yên tĩnh và HLV Phương Nam kèm kỹ thuật thở',
    },
    // 10. Day +3 (REQUESTED)
    {
      id: 'apt_yf_010',
      offeringId: 'off_yf_space_rental_1hr',
      customerId: 'cp_yf_cust_7',
      teacherId: 'ins_yf_huong',
      roomId: null,
      locationId: locQ1.id,
      startAt: makeVNRelativeDate(3, 9, 30),
      endAt: makeVNRelativeDate(3, 10, 30),
      durationMinutes: 60,
      status: 'REQUESTED' as AppointmentStatus,
      priceAmount: new Prisma.Decimal('2500000'),
      currency: 'VND',
      notes: 'Đăng ký thuê phòng Lotus sáng cho nhóm 3 người',
    },
  ]

  for (const a of appointmentsDef) {
    await prisma.appointment.create({
      data: {
        id: a.id,
        organizationId: yfOrg.id,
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

  // -------------------------------------------------------------------------
  // 3.9. INVOICES (7 INVOICES: PAID, PENDING, OVERDUE) WITH INVOICE LINES
  // -------------------------------------------------------------------------
  console.log('  🧾 Seeding 7 Invoices across PAID, PENDING, and OVERDUE...')
  const invoicesDef = [
    // 1. PAID - Customer 1 (Yến) - Unlimited Month
    {
      id: 'inv_yf_001',
      customerId: 'cp_yf_cust_1',
      amount: new Prisma.Decimal('2500000'),
      sourceType: 'PACKAGE' as InvoiceSourceType,
      sourceId: 'off_yf_gold_unlimited',
      sourceKey: 'pkg:yf:cust1:gold:202610',
      status: 'PAID' as InvoiceStatus,
      paymentCode: 'STVYEN001PAID',
      description: 'Hóa đơn gói Hội Viên Vàng - Unlimited 1 Tháng',
      paidAt: makeVNRelativeDate(-5, 10, 0),
      dueAt: makeVNRelativeDate(-2, 23, 59),
      lineDesc: 'Gói Hội Viên Vàng - Unlimited 1 Tháng (Tập không giới hạn)',
    },
    // 2. PAID - Customer 2 (Minh) - Pack 10
    {
      id: 'inv_yf_002',
      customerId: 'cp_yf_cust_2',
      amount: new Prisma.Decimal('1800000'),
      sourceType: 'PACKAGE' as InvoiceSourceType,
      sourceId: 'off_yf_pack_10_yoga',
      sourceKey: 'pkg:yf:cust2:pack10:202610',
      status: 'PAID' as InvoiceStatus,
      paymentCode: 'STVMINH002PAID',
      description: 'Hóa đơn Thẻ 10 Buổi Yoga & Mat Pilates',
      paidAt: makeVNRelativeDate(-10, 14, 30),
      dueAt: makeVNRelativeDate(-7, 23, 59),
      lineDesc: 'Thẻ 10 Buổi Yoga & Mat Pilates linh hoạt thời gian',
    },
    // 3. PAID - Customer 3 (Hà) - Trial 3 Passes
    {
      id: 'inv_yf_003',
      customerId: 'cp_yf_cust_3',
      amount: new Prisma.Decimal('299000'),
      sourceType: 'PACKAGE' as InvoiceSourceType,
      sourceId: 'off_yf_trial_3_passes',
      sourceKey: 'pkg:yf:cust3:trial:202610',
      status: 'PAID' as InvoiceStatus,
      paymentCode: 'STVHA003PAID',
      description: 'Hóa đơn Gói Trải Nghiệm Khách Mới - 3 Buổi Thử Sức',
      paidAt: makeVNRelativeDate(-2, 11, 0),
      dueAt: makeVNRelativeDate(0, 23, 59),
      lineDesc: 'Gói Trải Nghiệm Khách Mới - 3 Buổi Thử Sức',
    },
    // 4. OVERDUE (status: PENDING, dueAt in the past) - Customer 4 (Bảo)
    {
      id: 'inv_yf_004',
      customerId: 'cp_yf_cust_4',
      amount: new Prisma.Decimal('1800000'),
      sourceType: 'PACKAGE' as InvoiceSourceType,
      sourceId: 'off_yf_pack_10_yoga',
      sourceKey: 'pkg:yf:cust4:renewal:202610',
      status: 'PENDING' as InvoiceStatus,
      paymentCode: 'STVBAO004OVER',
      description: 'Hóa đơn gia hạn Thẻ 10 Buổi Yoga (Quá Hạn)',
      paidAt: null,
      dueAt: makeVNRelativeDate(-5, 17, 0), // Overdue by 5 days
      lineDesc: 'Gia hạn Thẻ 10 Buổi Yoga & Mat Pilates',
    },
    // 5. PENDING - Customer 5 (Mai) - Kids Tuition
    {
      id: 'inv_yf_005',
      customerId: 'cp_yf_cust_5',
      amount: new Prisma.Decimal('6000000'),
      sourceType: 'PACKAGE' as InvoiceSourceType,
      sourceId: 'tl_yf_kids_movement',
      sourceKey: 'pkg:yf:cust5:kidstuition:202610',
      status: 'PENDING' as InvoiceStatus,
      paymentCode: 'STVMAI005PEND',
      description: 'Học phí Lớp Năng Khiếu Yoga & Múa Trẻ Em (Kỳ Thu - Đông)',
      paidAt: null,
      dueAt: makeVNRelativeDate(7, 23, 59),
      lineDesc: 'Đợt 1 Học Phí Lớp Năng Khiếu Trẻ Em (2 Bé Khang & Châu)',
    },
    // 6. PAID - Customer 6 (Tuấn) - Course 200H
    {
      id: 'inv_yf_006',
      customerId: 'cp_yf_cust_6',
      amount: new Prisma.Decimal('15000000'),
      sourceType: 'ENROLLMENT' as InvoiceSourceType,
      sourceId: 'cs_yf_course_200h',
      sourceKey: 'enr:yf:cust6:course200h:202610',
      status: 'PAID' as InvoiceStatus,
      paymentCode: 'STVTUAN006PAID',
      description: 'Học phí Khóa Học Chuyên Sâu Yoga & Alignment 200H RYT',
      paidAt: makeVNRelativeDate(-1, 16, 0),
      dueAt: makeVNRelativeDate(2, 23, 59),
      lineDesc: 'Khóa Học Chuyên Sâu Yoga & Alignment 200H RYT Toàn Khóa',
    },
    // 7. PENDING - Customer 7 (Giang) - Reformer 20
    {
      id: 'inv_yf_007',
      customerId: 'cp_yf_cust_7',
      amount: new Prisma.Decimal('5600000'),
      sourceType: 'PACKAGE' as InvoiceSourceType,
      sourceId: 'off_yf_pack_20_reformer',
      sourceKey: 'pkg:yf:cust7:ref20:202610',
      status: 'PENDING' as InvoiceStatus,
      paymentCode: 'STVGIANG007PEND',
      description: 'Hóa đơn Thẻ 20 Buổi Pilates Reformer Cao Cấp',
      paidAt: null,
      dueAt: makeVNRelativeDate(3, 23, 59),
      lineDesc: 'Thẻ 20 Buổi Pilates Reformer Cao Cấp (Hạn 90 ngày)',
    },
  ]

  for (const inv of invoicesDef) {
    const invoice = await prisma.invoice.create({
      data: {
        id: inv.id,
        organizationId: yfOrg.id,
        customerProfileId: inv.customerId,
        sourceType: inv.sourceType,
        sourceId: inv.sourceId,
        sourceKey: inv.sourceKey,
        amount: inv.amount,
        currency: 'VND',
        description: inv.description,
        pricingSourceType: 'OFFERING_CATALOG',
        pricingSourceId: inv.sourceId,
        status: inv.status,
        paymentCode: inv.paymentCode,
        dueAt: inv.dueAt,
        issuedAt: makeVNRelativeDate(-12, 9, 0),
        paidAt: inv.paidAt,
      },
    })

    // Invoice Line
    await prisma.invoiceLine.create({
      data: {
        id: `invl_${inv.id}_1`,
        invoiceId: invoice.id,
        description: inv.lineDesc,
        quantity: 1,
        unitAmount: inv.amount,
        currency: 'VND',
        discount: new Prisma.Decimal('0'),
        tax: new Prisma.Decimal('0'),
        lineTotal: inv.amount,
      },
    })

    // If PAID, create Payment record
    if (inv.status === 'PAID' && inv.paidAt) {
      await prisma.payment.create({
        data: {
          id: `pmt_${inv.id}`,
          organizationId: yfOrg.id,
          invoiceId: invoice.id,
          amount: inv.amount,
          provider: 'VIETQR' as PaymentProvider,
          externalTransactionId: `vqr_txn_${inv.id}`,
          providerReferenceCode: inv.paymentCode,
          status: 'COMPLETED' as PaymentStatus,
          receivedAt: inv.paidAt,
          metadata: {
            bank: 'MB',
            account: '9999088888',
            reference: inv.paymentCode,
          },
        },
      })
    }
  }

  // -------------------------------------------------------------------------
  // 3.10. POS INVENTORY & ORDERS WITH LINE ITEMS
  // -------------------------------------------------------------------------
  console.log('  🛍️ Seeding POS Inventory and Merchandise Orders...')
  const inventoryDef = [
    {
      id: 'inv_yf_mat_manduka',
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
      id: 'inv_yf_socks_toesox',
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
      id: 'inv_yf_bottle_metal',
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
      id: 'inv_yf_detox_juice',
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
      id: 'inv_yf_protein_bar',
      sku: 'PRD-PROTEIN-BAR',
      barcode: '8936012345682',
      name: 'Thanh Năng Lượng Protein Bar NutriBoost Hạnh Nhân',
      unit: 'gói',
      costPrice: 28000,
      retailPrice: 55000,
      stock: 40,
      reorder: 10,
    },
    {
      id: 'inv_yf_foam_roller',
      sku: 'PRD-FOAM-ROLLER',
      barcode: '8936012345683',
      name: 'Con Lăn Massage Giãn Cơ Foam Roller Pro Eva',
      unit: 'cái',
      costPrice: 180000,
      retailPrice: 350000,
      stock: 15,
      reorder: 3,
    },
  ]

  for (const item of inventoryDef) {
    await prisma.inventoryItem.create({
      data: {
        id: item.id,
        organizationId: yfOrg.id,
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

  // POS Order 1: Completed sale for Customer 1
  const order1 = await prisma.posOrder.create({
    data: {
      id: 'order_yf_pos_001',
      organizationId: yfOrg.id,
      orderNumber: 'POS-20261014-0001',
      status: 'COMPLETED' as PosOrderStatus,
      customerId: 'cp_yf_cust_1',
      cashierUserId: 'usr_yf_frontdesk',
      locationId: locQ1.id,
      currency: 'VND',
      subtotalAmount: 2040000,
      totalAmount: 2040000,
      paidAmount: 2040000,
      completedAt: makeVNRelativeDate(0, 7, 35),
    },
  })

  await prisma.posOrderLine.create({
    data: {
      id: 'line_yf_pos_001_1',
      organizationId: yfOrg.id,
      orderId: order1.id,
      inventoryItemId: 'inv_yf_mat_manduka',
      itemName: 'Thảm Yoga Manduka PROlite 4.7mm Nhập Khẩu',
      itemType: 'RETAIL_PRODUCT' as OfferingType,
      sku: 'PRD-MAT-MANDUKA',
      quantity: 1,
      unitPrice: 1850000,
      totalAmount: 1850000,
    },
  })

  await prisma.posOrderLine.create({
    data: {
      id: 'line_yf_pos_001_2',
      organizationId: yfOrg.id,
      orderId: order1.id,
      inventoryItemId: 'inv_yf_socks_toesox',
      itemName: 'Vớ Pilates Chống Trượt ToeSox Bellarina Grip',
      itemType: 'RETAIL_PRODUCT' as OfferingType,
      sku: 'PRD-SOCKS-TOESOX',
      quantity: 1,
      unitPrice: 190000,
      totalAmount: 190000,
    },
  })

  // POS Order 2: Completed sale for Customer 2
  const order2 = await prisma.posOrder.create({
    data: {
      id: 'order_yf_pos_002',
      organizationId: yfOrg.id,
      orderNumber: 'POS-20261014-0002',
      status: 'COMPLETED' as PosOrderStatus,
      customerId: 'cp_yf_cust_2',
      cashierUserId: 'usr_yf_frontdesk',
      locationId: locQ1.id,
      currency: 'VND',
      subtotalAmount: 365000,
      totalAmount: 365000,
      paidAmount: 365000,
      completedAt: makeVNRelativeDate(0, 8, 15),
    },
  })

  await prisma.posOrderLine.createMany({
    data: [
      {
        id: 'line_yf_pos_002_1',
        organizationId: yfOrg.id,
        orderId: order2.id,
        inventoryItemId: 'inv_yf_bottle_metal',
        itemName: 'Bình Nước Giữ Nhiệt Thể Thao STUVIN Inox 750ml',
        itemType: 'RETAIL_PRODUCT' as OfferingType,
        sku: 'PRD-BOTTLE-STUVIN',
        quantity: 1,
        unitPrice: 320000,
        totalAmount: 320000,
      },
      {
        id: 'line_yf_pos_002_2',
        organizationId: yfOrg.id,
        orderId: order2.id,
        inventoryItemId: 'inv_yf_detox_juice',
        itemName: 'Nước Ép Cần Tây Táo Xanh Detox Tươi Hữu Cơ',
        itemType: 'RETAIL_PRODUCT' as OfferingType,
        sku: 'PRD-DETOX-JUICE',
        quantity: 1,
        unitPrice: 45000,
        totalAmount: 45000,
      },
    ],
  })

  // POS Order 3: Open / In-progress order
  const order3 = await prisma.posOrder.create({
    data: {
      id: 'order_yf_pos_003',
      organizationId: yfOrg.id,
      orderNumber: 'POS-20261014-0003',
      status: 'OPEN' as PosOrderStatus,
      customerId: 'cp_yf_cust_3',
      cashierUserId: 'usr_yf_frontdesk',
      locationId: locQ1.id,
      currency: 'VND',
      subtotalAmount: 100000,
      totalAmount: 100000,
      paidAmount: 0,
    },
  })

  await prisma.posOrderLine.createMany({
    data: [
      {
        id: 'line_yf_pos_003_1',
        organizationId: yfOrg.id,
        orderId: order3.id,
        inventoryItemId: 'inv_yf_detox_juice',
        itemName: 'Nước Ép Cần Tây Táo Xanh Detox Tươi Hữu Cơ',
        itemType: 'RETAIL_PRODUCT' as OfferingType,
        sku: 'PRD-DETOX-JUICE',
        quantity: 1,
        unitPrice: 45000,
        totalAmount: 45000,
      },
      {
        id: 'line_yf_pos_003_2',
        organizationId: yfOrg.id,
        orderId: order3.id,
        inventoryItemId: 'inv_yf_protein_bar',
        itemName: 'Thanh Năng Lượng Protein Bar NutriBoost Hạnh Nhân',
        itemType: 'RETAIL_PRODUCT' as OfferingType,
        sku: 'PRD-PROTEIN-BAR',
        quantity: 1,
        unitPrice: 55000,
        totalAmount: 55000,
      },
    ],
  })

  // -------------------------------------------------------------------------
  // 3.11. GIFT CARDS & LEDGER MOVEMENTS
  // -------------------------------------------------------------------------
  console.log('  🎁 Seeding 3 Gift Cards with Ledger entries...')

  // Card 1: Active VIP 1,000,000 VND
  const gc1 = await prisma.giftCard.create({
    data: {
      id: 'gc_yf_001',
      organizationId: yfOrg.id,
      code: 'GIFT-YOGA-2026-VIP',
      codeHash: crypto.createHash('sha256').update('GIFT-YOGA-2026-VIP').digest('hex'),
      initialBalance: new Prisma.Decimal('1000000'),
      currentBalance: new Prisma.Decimal('1000000'),
      currency: 'VND',
      status: 'ACTIVE' as GiftCardStatus,
      recipientName: 'Nguyễn Hoàng Yến',
      recipientEmail: 'customer1@stuvin.com',
      purchaserCustomerId: 'cp_yf_cust_1',
      activatedAt: makeVNRelativeDate(-10, 10, 0),
      expiresAt: makeVNRelativeDate(180, 23, 59),
    },
  })

  await prisma.giftCardLedgerEntry.create({
    data: {
      id: 'gcl_yf_001_1',
      organizationId: yfOrg.id,
      giftCardId: gc1.id,
      movementType: 'ACTIVATION' as GiftCardMovementType,
      amountChange: new Prisma.Decimal('1000000'),
      balanceAfter: new Prisma.Decimal('1000000'),
      referenceType: 'MANUAL_ACTIVATION',
      referenceId: 'pos_act_001',
      notes: 'Kích hoạt thẻ quà tặng thành viên VIP',
      idempotencyKey: 'idemp_gcl_yf_001_1',
    },
  })

  // Card 2: Partially redeemed (500k initial -> 200k remaining)
  const gc2 = await prisma.giftCard.create({
    data: {
      id: 'gc_yf_002',
      organizationId: yfOrg.id,
      code: 'GIFT-PILATES-500K',
      codeHash: crypto.createHash('sha256').update('GIFT-PILATES-500K').digest('hex'),
      initialBalance: new Prisma.Decimal('500000'),
      currentBalance: new Prisma.Decimal('200000'),
      currency: 'VND',
      status: 'ACTIVE' as GiftCardStatus,
      recipientName: 'Trần Đức Minh',
      recipientEmail: 'customer2@stuvin.com',
      purchaserCustomerId: 'cp_yf_cust_2',
      activatedAt: makeVNRelativeDate(-15, 14, 0),
      expiresAt: makeVNRelativeDate(90, 23, 59),
    },
  })

  await prisma.giftCardLedgerEntry.createMany({
    data: [
      {
        id: 'gcl_yf_002_1',
        organizationId: yfOrg.id,
        giftCardId: gc2.id,
        movementType: 'ACTIVATION' as GiftCardMovementType,
        amountChange: new Prisma.Decimal('500000'),
        balanceAfter: new Prisma.Decimal('500000'),
        referenceType: 'MANUAL_ACTIVATION',
        notes: 'Kích hoạt voucher quà tặng',
        idempotencyKey: 'idemp_gcl_yf_002_1',
      },
      {
        id: 'gcl_yf_002_2',
        organizationId: yfOrg.id,
        giftCardId: gc2.id,
        movementType: 'REDEMPTION' as GiftCardMovementType,
        amountChange: new Prisma.Decimal('-300000'),
        balanceAfter: new Prisma.Decimal('200000'),
        referenceType: 'POS_ORDER',
        referenceId: 'order_yf_pos_002',
        notes: 'Thanh toán một phần đơn hàng POS',
        idempotencyKey: 'idemp_gcl_yf_002_2',
      },
    ],
  })

  // Card 3: Expired Card (500k initial -> 0 remaining)
  const gc3 = await prisma.giftCard.create({
    data: {
      id: 'gc_yf_003',
      organizationId: yfOrg.id,
      code: 'GIFT-SUMMER-EXPIRED',
      codeHash: crypto.createHash('sha256').update('GIFT-SUMMER-EXPIRED').digest('hex'),
      initialBalance: new Prisma.Decimal('500000'),
      currentBalance: new Prisma.Decimal('0'),
      currency: 'VND',
      status: 'EXPIRED' as GiftCardStatus,
      recipientName: 'Phạm Quốc Bảo',
      recipientEmail: 'customer4@stuvin.com',
      purchaserCustomerId: 'cp_yf_cust_4',
      activatedAt: makeVNRelativeDate(-60, 10, 0),
      expiresAt: makeVNRelativeDate(-5, 23, 59),
    },
  })

  await prisma.giftCardLedgerEntry.createMany({
    data: [
      {
        id: 'gcl_yf_003_1',
        organizationId: yfOrg.id,
        giftCardId: gc3.id,
        movementType: 'ACTIVATION' as GiftCardMovementType,
        amountChange: new Prisma.Decimal('500000'),
        balanceAfter: new Prisma.Decimal('500000'),
        referenceType: 'MANUAL_ACTIVATION',
        notes: 'Kích hoạt chương trình hè',
        idempotencyKey: 'idemp_gcl_yf_003_1',
      },
      {
        id: 'gcl_yf_003_2',
        organizationId: yfOrg.id,
        giftCardId: gc3.id,
        movementType: 'EXPIRATION' as GiftCardMovementType,
        amountChange: new Prisma.Decimal('-500000'),
        balanceAfter: new Prisma.Decimal('0'),
        referenceType: 'EXPIRATION',
        notes: 'Hết hạn sử dụng tự động',
        idempotencyKey: 'idemp_gcl_yf_003_2',
      },
    ],
  })

  // -------------------------------------------------------------------------
  // 3.12. INSTRUCTOR PAY RATES & CURRENT MONTH PAYROLL PERIOD
  // -------------------------------------------------------------------------
  console.log('  💰 Seeding Instructor Pay Rates and Payroll Period...')
  await prisma.payRate.createMany({
    data: [
      {
        id: 'rate_yf_huong',
        organizationId: yfOrg.id,
        instructorProfileId: 'ins_yf_huong',
        type: 'PER_CLASS' as PayRateType,
        amount: 350000,
        effectiveFrom: makeVNRelativeDate(-60, 0, 0),
      },
      {
        id: 'rate_yf_nam',
        organizationId: yfOrg.id,
        instructorProfileId: 'ins_yf_nam',
        type: 'PER_CLASS' as PayRateType,
        amount: 300000,
        effectiveFrom: makeVNRelativeDate(-60, 0, 0),
      },
      {
        id: 'rate_yf_chau',
        organizationId: yfOrg.id,
        instructorProfileId: 'ins_yf_chau',
        type: 'PER_CLASS' as PayRateType,
        amount: 250000,
        effectiveFrom: makeVNRelativeDate(-60, 0, 0),
      },
    ],
  })

  const currentPeriodCode = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const currentPeriod = await prisma.payrollPeriod.create({
    data: {
      id: `pyr_period_yf_${currentPeriodCode.replace('-', '_')}`,
      organizationId: yfOrg.id,
      period: currentPeriodCode,
      status: 'DRAFT',
    },
  })

  await prisma.payrollRecord.createMany({
    data: [
      {
        id: 'prec_yf_huong',
        organizationId: yfOrg.id,
        periodId: currentPeriod.id,
        staffProfileId: 'stf_yf_ins1',
        totalAmount: 4200000,
        basePay: 3500000,
        bonusPay: 700000,
        totalPay: 4200000,
        currency: 'VND',
      },
      {
        id: 'prec_yf_nam',
        organizationId: yfOrg.id,
        periodId: currentPeriod.id,
        staffProfileId: 'stf_yf_ins2',
        totalAmount: 3500000,
        basePay: 3000000,
        bonusPay: 500000,
        totalPay: 3500000,
        currency: 'VND',
      },
      {
        id: 'prec_yf_chau',
        organizationId: yfOrg.id,
        periodId: currentPeriod.id,
        staffProfileId: 'stf_yf_ins3',
        totalAmount: 2800000,
        basePay: 2500000,
        bonusPay: 300000,
        totalPay: 2800000,
        currency: 'VND',
      },
    ],
  })

  // -------------------------------------------------------------------------
  // 3.13. CRM LEAD PIPELINE & PROSPECTS
  // -------------------------------------------------------------------------
  console.log('  🎯 Seeding CRM Lead Pipeline (5 Stages) and 5 Active Prospects...')
  const pipeline = await prisma.leadPipeline.create({
    data: {
      id: 'pipe_yf_default',
      organizationId: yfOrg.id,
      name: 'Quy Trình Chăm Sóc Khách Hàng Mới',
      isDefault: true,
      status: 'ACTIVE' as PipelineStatus,
    },
  })

  const stagesDef = [
    { id: 'stg_yf_new', name: 'Mới Liên Hệ', pos: 1, term: 'NONE' as StageTerminalType },
    { id: 'stg_yf_contacted', name: 'Đã Tư Vấn', pos: 2, term: 'NONE' as StageTerminalType },
    { id: 'stg_yf_trial_booked', name: 'Hẹn Tập Thử', pos: 3, term: 'NONE' as StageTerminalType },
    { id: 'stg_yf_trial_done', name: 'Đã Đến Trải Nghiệm', pos: 4, term: 'NONE' as StageTerminalType },
    { id: 'stg_yf_won', name: 'Chốt Gói Thành Công', pos: 5, term: 'WON' as StageTerminalType },
  ]

  for (const stg of stagesDef) {
    await prisma.leadPipelineStage.create({
      data: {
        id: stg.id,
        organizationId: yfOrg.id,
        pipelineId: pipeline.id,
        name: stg.name,
        position: stg.pos,
        terminalType: stg.term,
      },
    })
  }

  const leadsDef = [
    { id: 'lead_yf_1', name: 'Hoàng Thùy Linh', phone: '0901112233', email: 'linh.hoang@stuvin.com', stage: 'stg_yf_new' },
    { id: 'lead_yf_2', name: 'Đoàn Văn Hậu', phone: '0902223344', email: 'hau.doan@stuvin.com', stage: 'stg_yf_contacted' },
    { id: 'lead_yf_3', name: 'Nguyễn Thảo Nhi', phone: '0903334455', email: 'nhi.thao@stuvin.com', stage: 'stg_yf_trial_booked' },
    { id: 'lead_yf_4', name: 'Lê Bảo Bình', phone: '0904445566', email: 'binh.le@stuvin.com', stage: 'stg_yf_trial_done' },
    { id: 'lead_yf_5', name: 'Phan Mạnh Quỳnh', phone: '0905556677', email: 'quynh.phan@stuvin.com', stage: 'stg_yf_won' },
  ]

  for (const l of leadsDef) {
    await prisma.lead.create({
      data: {
        id: l.id,
        organizationId: yfOrg.id,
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

  // -------------------------------------------------------------------------
  // 3.14. STAFF TASKS & NOTIFICATIONS
  // -------------------------------------------------------------------------
  console.log('  📋 Seeding Staff Tasks and In-app Notifications...')
  await prisma.staffTask.createMany({
    data: [
      {
        id: 'stask_yf_1',
        organizationId: yfOrg.id,
        title: 'Chuẩn bị thảm & xông tinh dầu sả chanh phòng Lotus trước 06:15',
        description: 'Kiểm tra độ sạch của thảm Manduka và bật điều hòa 25 độ C.',
        status: 'DONE' as TaskStatus,
        dueDate: makeVNRelativeDate(0, 6, 15),
        assigneeId: 'stf_yf_frontdesk',
      },
      {
        id: 'stask_yf_2',
        organizationId: yfOrg.id,
        title: 'Kiểm tra và bôi trơn dây cáp dàn máy Reformer phòng Core',
        description: 'Bảo trì định kỳ máy số 3 và số 7 theo biên bản bàn giao thiết bị.',
        status: 'IN_PROGRESS' as TaskStatus,
        dueDate: makeVNRelativeDate(1, 12, 0),
        assigneeId: 'stf_yf_operator',
      },
      {
        id: 'stask_yf_3',
        organizationId: yfOrg.id,
        title: 'Gọi điện chăm sóc hội viên hết hạn (Phạm Quốc Bảo) tư vấn ưu đãi',
        description: 'Đề xuất giảm 10% khi gia hạn gói 10 buổi Yoga trong hôm nay.',
        status: 'TODO' as TaskStatus,
        dueDate: makeVNRelativeDate(0, 16, 0),
        assigneeId: 'stf_yf_frontdesk',
      },
      {
        id: 'stask_yf_4',
        organizationId: yfOrg.id,
        title: 'Kiểm kê kho hàng bán lẻ POS và lập đơn đặt thêm vớ ToeSox',
        description: 'Số lượng vớ ToeSox Bellarina Grip chạm ngưỡng cảnh báo tồn kho.',
        status: 'TODO' as TaskStatus,
        dueDate: makeVNRelativeDate(2, 17, 0),
        assigneeId: 'stf_yf_operator',
      },
      {
        id: 'stask_yf_5',
        organizationId: yfOrg.id,
        title: 'Cập nhật lịch tuần mới cho Workshop chuông xoay Himalaya',
        description: 'Gửi thông báo đẩy đến danh sách hội viên Bạch Kim và Vàng.',
        status: 'DONE' as TaskStatus,
        dueDate: makeVNRelativeDate(-1, 15, 0),
        assigneeId: 'stf_yf_operator',
      },
    ],
  })

  await prisma.notification.createMany({
    data: [
      {
        id: 'notif_yf_1',
        organizationId: yfOrg.id,
        recipientUserId: 'usr_yf_owner',
        type: 'IN_APP',
        title: 'Báo cáo doanh thu tuần',
        body: 'Doanh thu tuần này đạt 45,000,000 VND (+15% so với tuần trước).',
        idempotencyKey: 'idemp_notif_yf_1',
      },
      {
        id: 'notif_yf_2',
        organizationId: yfOrg.id,
        recipientUserId: 'usr_yf_frontdesk',
        type: 'IN_APP',
        title: 'Khách mới đặt lịch hẹn',
        body: 'Khách hàng Lê Thu Hà vừa đặt lịch hẹn trải nghiệm Pilates Reformer.',
        idempotencyKey: 'idemp_notif_yf_2',
      },
      {
        id: 'notif_yf_3',
        organizationId: yfOrg.id,
        recipientUserId: 'usr_cust_1',
        type: 'IN_APP',
        title: 'Nhắc lịch tập Vinyasa sáng mai',
        body: 'Lớp Morning Energy Vinyasa Flow sẽ bắt đầu lúc 06:30 sáng mai tại phòng Lotus.',
        idempotencyKey: 'idemp_notif_yf_3',
      },
      {
        id: 'notif_yf_4',
        organizationId: yfOrg.id,
        recipientUserId: 'usr_cust_2',
        type: 'IN_APP',
        title: 'Số dư thẻ tập',
        body: 'Thẻ 10 Buổi Yoga của bạn hiện còn 6 buổi tập. Hạn dùng đến 30/11/2026.',
        idempotencyKey: 'idemp_notif_yf_4',
      },
      {
        id: 'notif_yf_5',
        organizationId: yfOrg.id,
        recipientUserId: 'usr_cust_4',
        type: 'IN_APP',
        title: 'Gói tập đã hết hạn',
        body: 'Gói tập của bạn đã hết hạn. Hãy gia hạn ngay hôm nay để nhận ưu đãi 10%!',
        idempotencyKey: 'idemp_notif_yf_5',
      },
    ],
  })

  // -------------------------------------------------------------------------
  // 3.15. COMMUNITY POSTS, COMMENTS, REACTIONS & TIERS
  // -------------------------------------------------------------------------
  console.log('  💬 Seeding Community Tier, 2 Posts, Revisions, Comments, and Reactions...')
  const commTier = await prisma.communityAccessTier.create({
    data: {
      id: 'tier_yf_vip',
      organizationId: yfOrg.id,
      name: 'Hội Viên Thân Thiết Yoga Flow',
      description: 'Cộng đồng thảo luận và chia sẻ kinh nghiệm tập luyện Yoga & Pilates.',
      status: 'ACTIVE' as CommunityTierStatus,
    },
  })

  await prisma.communityAccessTierRule.create({
    data: {
      id: 'rule_yf_vip_active_membership',
      organizationId: yfOrg.id,
      tierId: commTier.id,
      ruleType: 'MEMBERSHIP_STATUS' as CommunityRuleType,
      referenceId: 'ACTIVE',
      status: 'ACTIVE' as CommunityRuleStatus,
      effectiveFrom: makeVNRelativeDate(-30, 0, 0),
    },
  })

  // Post 1: Pilates Tips by Huong
  const post1 = await prisma.communityPost.create({
    data: {
      id: 'post_yf_001',
      organizationId: yfOrg.id,
      authorStaffProfileId: 'stf_yf_ins1',
      status: 'PUBLISHED' as CommunityPostStatus,
      publishedAt: makeVNRelativeDate(-2, 10, 0),
      timezone: 'Asia/Ho_Chi_Minh',
    },
  })

  const rev1 = await prisma.communityPostRevision.create({
    data: {
      id: 'rev_yf_001_1',
      organizationId: yfOrg.id,
      postId: post1.id,
      revisionNumber: 1,
      title: '5 bài tập giãn cơ lưng hiệu quả tại nhà cùng Master Mai Hương',
      body: 'Chào các yogi yêu quý! Hôm nay Hương xin chia sẻ chuỗi 5 động tác giãn cơ nhẹ nhàng giúp giải phóng áp lực cột sống thắt lưng sau ngày dài làm việc căng thẳng...',
      bodyFormat: 'TEXT' as CommunityBodyFormat,
      checksum: crypto.createHash('sha256').update('post1_content').digest('hex'),
      createdByStaffProfileId: 'stf_yf_ins1',
    },
  })

  await prisma.communityPost.update({
    where: { id: post1.id },
    data: { currentRevisionId: rev1.id },
  })

  await prisma.communityPostAudience.create({
    data: {
      id: 'aud_yf_001',
      organizationId: yfOrg.id,
      postId: post1.id,
      audienceType: 'ACCESS_TIER' as CommunityAudienceType,
      accessTierId: commTier.id,
    },
  })

  await prisma.communityComment.create({
    data: {
      id: 'cmt_yf_001_1',
      organizationId: yfOrg.id,
      postId: post1.id,
      customerProfileId: 'cp_yf_cust_1',
      body: 'Cảm ơn cô Hương! Em tập theo chuỗi bài này mỗi tối thấy lưng nhẹ nhõm hẳn luôn ạ.',
      status: 'VISIBLE' as CommunityCommentStatus,
    },
  })

  await prisma.communityComment.create({
    data: {
      id: 'cmt_yf_001_2',
      organizationId: yfOrg.id,
      postId: post1.id,
      customerProfileId: 'cp_yf_cust_2',
      body: 'Động tác số 3 rất đã, mong cô sớm ra thêm video hướng dẫn các bài tập mở khớp háng!',
      status: 'VISIBLE' as CommunityCommentStatus,
    },
  })

  await prisma.communityReaction.createMany({
    data: [
      { id: 'react_yf_1', organizationId: yfOrg.id, postId: post1.id, customerProfileId: 'cp_yf_cust_1', type: 'LOVE' as CommunityReactionType },
      { id: 'react_yf_2', organizationId: yfOrg.id, postId: post1.id, customerProfileId: 'cp_yf_cust_2', type: 'LIKE' as CommunityReactionType },
      { id: 'react_yf_3', organizationId: yfOrg.id, postId: post1.id, customerProfileId: 'cp_yf_cust_3', type: 'CELEBRATE' as CommunityReactionType },
    ],
  })

  // Post 2: Workshop Announcement by Nam
  const post2 = await prisma.communityPost.create({
    data: {
      id: 'post_yf_002',
      organizationId: yfOrg.id,
      authorStaffProfileId: 'stf_yf_ins2',
      status: 'PUBLISHED' as CommunityPostStatus,
      publishedAt: makeVNRelativeDate(-1, 14, 0),
      timezone: 'Asia/Ho_Chi_Minh',
    },
  })

  const rev2 = await prisma.communityPostRevision.create({
    data: {
      id: 'rev_yf_002_1',
      organizationId: yfOrg.id,
      postId: post2.id,
      revisionNumber: 1,
      title: 'Thông báo Workshop Chuông Xoay Himalaya Trị Liệu Cuối Tuần Này',
      body: 'Cuối tuần này vào 19:15 Chủ Nhật, Studio tổ chức buổi Sound Bath đặc biệt kết hợp cùng tinh dầu thảo mộc thiên nhiên. Số lượng giới hạn 15 thảm, cả nhà đăng ký sớm nhé!',
      bodyFormat: 'TEXT' as CommunityBodyFormat,
      checksum: crypto.createHash('sha256').update('post2_content').digest('hex'),
      createdByStaffProfileId: 'stf_yf_ins2',
    },
  })

  await prisma.communityPost.update({
    where: { id: post2.id },
    data: { currentRevisionId: rev2.id },
  })

  await prisma.communityPostAudience.create({
    data: {
      id: 'aud_yf_002',
      organizationId: yfOrg.id,
      postId: post2.id,
      audienceType: 'ALL_ACTIVE_CUSTOMERS' as CommunityAudienceType,
    },
  })

  await prisma.communityComment.create({
    data: {
      id: 'cmt_yf_002_1',
      organizationId: yfOrg.id,
      postId: post2.id,
      customerProfileId: 'cp_yf_cust_5',
      body: 'Cho mình đăng ký 1 chỗ tham gia với nha thầy Nam!',
      status: 'VISIBLE' as CommunityCommentStatus,
    },
  })

  await prisma.communityReaction.createMany({
    data: [
      { id: 'react_yf_4', organizationId: yfOrg.id, postId: post2.id, customerProfileId: 'cp_yf_cust_1', type: 'LOVE' as CommunityReactionType },
      { id: 'react_yf_5', organizationId: yfOrg.id, postId: post2.id, customerProfileId: 'cp_yf_cust_5', type: 'LIKE' as CommunityReactionType },
    ],
  })

  // -------------------------------------------------------------------------
  // 3.16. REFERRAL CODES & EVENTS
  // -------------------------------------------------------------------------
  console.log('  🔗 Seeding Referral Codes and Conversion Events...')
  const refCode1 = await prisma.referralCode.create({
    data: {
      id: 'ref_yf_yen',
      organizationId: yfOrg.id,
      customerId: 'cp_yf_cust_1',
      code: 'YENFLOW2026',
      codeHash: crypto.createHash('sha256').update('YENFLOW2026').digest('hex'),
      status: 'ACTIVE' as ReferralCodeStatus,
      totalUses: 2,
    },
  })

  const refCode2 = await prisma.referralCode.create({
    data: {
      id: 'ref_yf_minh',
      organizationId: yfOrg.id,
      customerId: 'cp_yf_cust_2',
      code: 'MINHYOGA88',
      codeHash: crypto.createHash('sha256').update('MINHYOGA88').digest('hex'),
      status: 'ACTIVE' as ReferralCodeStatus,
      totalUses: 1,
    },
  })

  await prisma.referralCode.create({
    data: {
      id: 'ref_yf_mai',
      organizationId: yfOrg.id,
      customerId: 'cp_yf_cust_5',
      code: 'MAIFLOW99',
      codeHash: crypto.createHash('sha256').update('MAIFLOW99').digest('hex'),
      status: 'ACTIVE' as ReferralCodeStatus,
      totalUses: 0,
    },
  })

  await prisma.referralEvent.createMany({
    data: [
      {
        id: 'refe_yf_1',
        organizationId: yfOrg.id,
        referralCodeId: refCode1.id,
        referrerId: 'cp_yf_cust_1',
        refereeId: 'cp_yf_cust_3',
        status: 'QUALIFIED' as ReferralEventStatus,
        qualifiedAt: makeVNRelativeDate(-2, 11, 0),
        idempotencyKey: 'idemp_refe_yf_1',
      },
      {
        id: 'refe_yf_2',
        organizationId: yfOrg.id,
        referralCodeId: refCode2.id,
        referrerId: 'cp_yf_cust_2',
        refereeId: 'cp_yf_cust_7',
        status: 'REWARD_GRANTED' as ReferralEventStatus,
        qualifiedAt: makeVNRelativeDate(-8, 9, 0),
        rewardGrantedAt: makeVNRelativeDate(-7, 10, 0),
        idempotencyKey: 'idemp_refe_yf_2',
      },
    ],
  })

  // -------------------------------------------------------------------------
  // 3.18. UNIFIED INBOX (CONVERSATIONS, PARTICIPANTS, MESSAGES)
  // -------------------------------------------------------------------------
  console.log('  📬 Seeding Unified Inbox Conversations and Messages...')
  const conv1 = await prisma.inboxConversation.create({
    data: {
      id: 'inbox_conv_yf_1',
      organizationId: yfOrg.id,
      subjectType: 'CUSTOMER' as InboxSubjectType,
      subjectId: 'cp_yf_cust_1',
      channel: 'IN_APP' as InboxChannel,
      status: 'OPEN' as InboxConversationStatus,
      assignedStaffProfileId: 'stf_yf_frontdesk',
      latestMessageAt: makeVNRelativeDate(0, 8, 10),
    },
  })

  await prisma.inboxParticipant.createMany({
    data: [
      {
        id: 'inbox_part_yf_1_1',
        organizationId: yfOrg.id,
        conversationId: conv1.id,
        participantType: 'CUSTOMER' as InboxParticipantType,
        participantId: 'cp_yf_cust_1',
        role: 'CUSTOMER_PARTICIPANT' as InboxParticipantRole,
      },
      {
        id: 'inbox_part_yf_1_2',
        organizationId: yfOrg.id,
        conversationId: conv1.id,
        participantType: 'STAFF' as InboxParticipantType,
        participantId: 'stf_yf_frontdesk',
        role: 'STAFF_ASSIGNEE' as InboxParticipantRole,
      },
    ],
  })

  await prisma.inboxMessage.createMany({
    data: [
      {
        id: 'inbox_msg_yf_1',
        organizationId: yfOrg.id,
        conversationId: conv1.id,
        senderType: 'CUSTOMER' as InboxSenderType,
        senderId: 'cp_yf_cust_1',
        direction: 'INBOUND' as InboxMessageDirection,
        channel: 'IN_APP' as InboxChannel,
        purpose: 'SUPPORT' as InboxMessagePurpose,
        body: 'Em chào studio! Chiều nay em có lịch học Reformer 17:45, em có thể đến sớm 15 phút để khởi động trước được không ạ?',
        bodyPreview: 'Em chào studio! Chiều nay em có lịch học...',
        idempotencyKey: 'idemp_msg_yf_1',
        payloadHash: crypto.createHash('sha256').update('msg1').digest('hex'),
        receivedAt: makeVNRelativeDate(0, 8, 5),
      },
      {
        id: 'inbox_msg_yf_2',
        organizationId: yfOrg.id,
        conversationId: conv1.id,
        senderType: 'STAFF' as InboxSenderType,
        senderId: 'stf_yf_frontdesk',
        direction: 'OUTBOUND' as InboxMessageDirection,
        channel: 'IN_APP' as InboxChannel,
        purpose: 'SUPPORT' as InboxMessagePurpose,
        body: 'Dạ được chị Yến ơi! Chị cứ đến sớm nghỉ ngơi tại quầy trà Detox Bar, HLV Mai Hương sẽ hỗ trợ chị vào phòng tập sớm ạ!',
        bodyPreview: 'Dạ được chị Yến ơi! Chị cứ đến sớm nghỉ ngơi...',
        idempotencyKey: 'idemp_msg_yf_2',
        payloadHash: crypto.createHash('sha256').update('msg2').digest('hex'),
        receivedAt: makeVNRelativeDate(0, 8, 10),
      },
    ],
  })

  // 3.25 Seed Intake Forms & Submissions
  const yfForm = await prisma.intakeForm.create({
    data: {
      id: 'form_yf_intake_1',
      organizationId: yfOrg.id,
      title: 'Phiếu khảo sát thể trạng & Cam kết y tế học viên mới',
      description: 'Học viên vui lòng điền đầy đủ thông tin sức khỏe và tiền sử chấn thương trước buổi tập đầu tiên tại Yoga Flow Studio.',
      fields: [
        {
          id: 'field_1',
          label: 'Tiền sử chấn thương hoặc bệnh lý tim mạch, cơ xương khớp',
          type: 'TEXTAREA',
          required: true,
          placeholder: 'Ví dụ: Đau lưng dưới, thoái hóa đốt sống cổ, từng phẫu thuật dây chằng...',
        },
        {
          id: 'field_2',
          label: 'Mục tiêu luyện tập chính của bạn',
          type: 'SELECT',
          required: true,
          options: ['Giảm cân & Săn chắc cơ thể', 'Tăng độ dẻo dai & Thư giãn tinh thần', 'Trị liệu cột sống & Phục hồi chức năng', 'Luyện tập nâng cao (Inversion/Handstand)'],
        },
        {
          id: 'field_3',
          label: 'Kinh nghiệm luyện tập Yoga / Pilates trước đây',
          type: 'SELECT',
          required: true,
          options: ['Chưa từng tập bao giờ (Người mới bắt đầu)', 'Dưới 6 tháng', 'Từ 6 tháng đến 2 năm', 'Trên 2 năm'],
        },
        {
          id: 'field_4',
          label: 'Số điện thoại người liên hệ khẩn cấp (Người thân)',
          type: 'TEXT',
          required: true,
          placeholder: 'Ví dụ: 0912 345 678 (Chồng/Vợ/Bạn thân)',
        },
        {
          id: 'field_5',
          label: 'Cam kết miễn trừ trách nhiệm & An toàn sức khỏe',
          type: 'WAIVER',
          required: true,
          waiverText: 'Tôi xác nhận tình trạng sức khỏe hiện tại của bản thân đủ điều kiện tham gia các lớp học tại STUVIN Yoga Flow Studio. Tôi cam kết luôn lắng nghe cơ thể, thông báo cho giáo viên đứng lớp nếu có bất thường và tự chịu trách nhiệm về các chấn thương xảy ra do không tuân thủ hướng dẫn kỹ thuật an toàn.',
        },
      ],
      isPublished: true,
      isRequired: true,
    },
  })

  await prisma.intakeFormSubmission.create({
    data: {
      id: 'sub_yf_intake_1',
      organizationId: yfOrg.id,
      formId: yfForm.id,
      customerName: 'Nguyễn Hoàng Yến',
      customerEmail: 'customer1@stuvin.com',
      customerPhone: '0901234567',
      responses: {
        field_1: 'Ngồi văn phòng nhiều nên hay mỏi cổ vai gáy, không có tiền sử chấn thương nặng hay phẫu thuật.',
        field_2: 'Trị liệu cột sống & Phục hồi chức năng',
        field_3: 'Dưới 6 tháng',
        field_4: '0909888999 (Chồng - Nguyễn Văn Tuấn)',
        field_5: true,
      },
      signatureUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      status: 'SUBMITTED',
      submittedAt: makeVNRelativeDate(-1, 14, 30),
    },
  })

  console.log('  ✅ Primary Studio "Yoga Flow Studio" 100% provisioned successfully!\n')

  // =========================================================================
  // STEP 4: STUDIO 2 — SAIGON DANCE (slug: saigon-dance, PROFESSIONAL plan)
  // =========================================================================
  console.log('💃 4. Provisioning Secondary Studio: "Saigon Dance" (slug: saigon-dance)...')

  const SD_ORG_ID = 'org_saigon_dance'
  const SD_SLUG = 'saigon-dance'

  const sdOrg = await prisma.organization.create({
    data: {
      id: SD_ORG_ID,
      name: 'Saigon Dance Studio',
      slug: SD_SLUG,
      planTier: 'PROFESSIONAL',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      settings: {
        business: {
          name: 'Saigon Dance Studio',
          address: '112 Võ Văn Tần, Phường Võ Thị Sáu, Quận 3, TP. Hồ Chí Minh',
          phone: '0908112233',
          email: 'contact.dance@stuvin.com',
          bio: 'Học viện đào tạo nhảy hiện đại, Jazz Funk, Choreography và Contemporary Dance hàng đầu Sài Gòn.',
        },
      },
    },
  })

  const sdWorkspace = await prisma.workspace.create({
    data: {
      id: `ws_${SD_ORG_ID}`,
      type: 'STUDIO',
      name: sdOrg.name,
      slug: sdOrg.slug,
      organizationId: sdOrg.id,
    },
  })

  await prisma.platformSubscription.create({
    data: {
      id: 'psub_saigon_dance',
      organizationId: sdOrg.id,
      planTier: 'PROFESSIONAL' as PlanTier,
      billingCycle: 'MONTHLY' as BillingCycle,
      status: 'ACTIVE' as PlatformSubscriptionStatus,
      currentPeriodStart: makeVNRelativeDate(-10, 0, 0),
      currentPeriodEnd: makeVNRelativeDate(20, 23, 59),
    },
  })

  // Feature Flags & Apps
  for (const appId of ['app-classes', 'app-appointments', 'app-pos', 'app-self-checkin', 'app-inbox', 'app-community']) {
    await prisma.appActivation.create({
      data: {
        organizationId: sdOrg.id,
        appId,
        activatedBy: 'usr_sd_owner',
      },
    })
  }

  for (const key of ['feature_customer_portal_enabled', 'feature_offerings_enabled', 'feature_appointments_enabled', 'feature_inbox_enabled', 'feature_community_enabled', 'feature_mobile_push_enabled', 'feature_mobile_qr_attendance_enabled']) {
    await prisma.featureFlag.create({
      data: {
        organizationId: sdOrg.id,
        key,
        enabled: true,
      },
    })
  }

  // Staff (Owner, Operator, Instructor)
  const sdStaffDef = [
    { id: 'usr_sd_owner', email: 'owner.dance@stuvin.com', name: 'Vũ Hoài An (Chủ Dance Studio)', role: 'ADMIN' as Role, wsRole: 'OWNER' as WorkspaceRole, staffId: 'stf_sd_owner' },
    { id: 'usr_sd_operator', email: 'manager.dance@stuvin.com', name: 'Phạm Thanh Tùng (Quản Lý)', role: 'OPERATOR' as Role, wsRole: 'MANAGER' as WorkspaceRole, staffId: 'stf_sd_operator' },
    { id: 'usr_sd_ins1', email: 'instructor.dance@stuvin.com', name: 'Ngô Phương Linh (HLV Dance)', role: 'INSTRUCTOR' as Role, wsRole: 'INSTRUCTOR' as WorkspaceRole, staffId: 'stf_sd_ins1', instructorId: 'ins_sd_linh' },
  ]

  for (const m of sdStaffDef) {
    const user = await upsertUser(m.id, m.email, m.name, false)
    await ensureCredentialAccount(user.id, m.email)

    await prisma.membership.create({
      data: {
        organizationId: sdOrg.id,
        userId: user.id,
        role: m.role,
      },
    })

    await prisma.userWorkspace.create({
      data: {
        userId: user.id,
        workspaceId: sdWorkspace.id,
        role: m.wsRole,
        status: 'ACTIVE',
      },
    })

    const staff = await prisma.staffProfile.create({
      data: {
        id: m.staffId,
        organizationId: sdOrg.id,
        userId: user.id,
        fullName: m.name,
        email: m.email,
        phone: '0908112233',
        status: 'ACTIVE',
      },
    })

    if (m.instructorId) {
      await prisma.instructorProfile.create({
        data: {
          id: m.instructorId,
          organizationId: sdOrg.id,
          userId: user.id,
          staffProfileId: staff.id,
          fullName: m.name,
          specialties: ['Hip Hop', 'Choreography', 'Contemporary Dance'],
          status: 'ACTIVE',
        },
      })
    }
  }

  // Location & Room
  const locSd = await prisma.location.create({
    data: {
      id: 'loc_sd_main',
      organizationId: sdOrg.id,
      name: 'Saigon Dance - Cơ Sở Quận 3',
      address: '112 Võ Văn Tần, Phường Võ Thị Sáu, Quận 3, TP. HCM',
    },
  })

  const roomSd = await prisma.room.create({
    data: {
      id: 'room_sd_dance',
      organizationId: sdOrg.id,
      locationId: locSd.id,
      name: 'Phòng Nhảy Vũ Điệu Sài Gòn',
      capacity: 25,
    },
  })

  // Class Schedules (2)
  await prisma.classSchedule.create({
    data: {
      id: 'cs_sd_hiphop',
      organizationId: sdOrg.id,
      name: 'Lớp Hip Hop Choreo Cơ Bản',
      description: 'Lớp học vũ đạo sôi động dành cho người mới bắt đầu.',
      instructorProfileId: 'ins_sd_linh',
      roomId: roomSd.id,
      locationId: locSd.id,
      maxCapacity: 25,
      recurringRule: 'FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20261231T170000Z',
      enrollmentFeeAmount: 180000,
      enrollmentFeeCurrency: 'VND',
      startAt: makeVNRelativeDate(0, 18, 0),
      endAt: makeVNRelativeDate(60, 19, 30),
      classType: 'CLASS',
      status: 'SCHEDULED' as ClassScheduleStatus,
      tags: ['Dance', 'Hip Hop'],
    },
  })

  await prisma.classSchedule.create({
    data: {
      id: 'cs_sd_contemporary',
      organizationId: sdOrg.id,
      name: 'Lớp Contemporary Dance Đương Đại',
      description: 'Chuyển động cảm xúc kết hợp kỹ thuật múa đương đại mềm mại.',
      instructorProfileId: 'ins_sd_linh',
      roomId: roomSd.id,
      locationId: locSd.id,
      maxCapacity: 20,
      recurringRule: 'FREQ=WEEKLY;BYDAY=SA,SU;UNTIL=20261231T170000Z',
      enrollmentFeeAmount: 200000,
      enrollmentFeeCurrency: 'VND',
      startAt: makeVNRelativeDate(0, 15, 0),
      endAt: makeVNRelativeDate(60, 16, 30),
      classType: 'CLASS',
      status: 'SCHEDULED' as ClassScheduleStatus,
      tags: ['Dance', 'Contemporary'],
    },
  })

  // Customer Profiles (5)
  const sdCustomers = [
    { id: 'cp_sd_cust_1', name: 'Nguyễn Thị Mai Trang', email: 'trang.nguyen@stuvin.com', phone: '0908221101' },
    { id: 'cp_sd_cust_2', name: 'Lê Hoàng Long', email: 'long.le@stuvin.com', phone: '0908221102' },
    { id: 'cp_sd_cust_3', name: 'Trần Bảo Ngọc', email: 'ngoc.tran@stuvin.com', phone: '0908221103' },
    { id: 'cp_sd_cust_4', name: 'Võ Tuấn Kiệt', email: 'kiet.vo@stuvin.com', phone: '0908221104' },
    { id: 'cp_sd_cust_5', name: 'Đặng Thảo Vy', email: 'vy.dang@stuvin.com', phone: '0908221105' },
  ]

  for (const c of sdCustomers) {
    await prisma.customerProfile.create({
      data: {
        id: c.id,
        organizationId: sdOrg.id,
        fullName: c.name,
        email: c.email,
        phone: c.phone,
        status: 'ACTIVE',
      },
    })
  }
  console.log('  ✅ Saigon Dance provisioned for multi-tenant isolation tests.\n')

  // =========================================================================
  // STEP 5: STUDIO 3 — ZEN PILATES (slug: zen-pilates, STARTER plan, TRIALING)
  // =========================================================================
  console.log('🧘 5. Provisioning Trial Studio: "Zen Pilates" (slug: zen-pilates)...')

  const ZP_ORG_ID = 'org_zen_pilates'
  const ZP_SLUG = 'zen-pilates'

  const zpOrg = await prisma.organization.create({
    data: {
      id: ZP_ORG_ID,
      name: 'Zen Pilates Studio',
      slug: ZP_SLUG,
      planTier: 'STARTER',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      settings: {
        business: {
          name: 'Zen Pilates Studio',
          address: '45 Tôn Dật Tiên, Phường Tân Phong, Quận 7, TP. HCM',
          phone: '0907556677',
          email: 'contact.pilates@stuvin.com',
          bio: 'Không gian tập Pilates yên bình giữa lòng khu đô thị Phú Mỹ Hưng.',
        },
      },
    },
  })

  const zpWorkspace = await prisma.workspace.create({
    data: {
      id: `ws_${ZP_ORG_ID}`,
      type: 'STUDIO',
      name: zpOrg.name,
      slug: zpOrg.slug,
      organizationId: zpOrg.id,
    },
  })

  // Platform Subscription in TRIALING status
  await prisma.platformSubscription.create({
    data: {
      id: 'psub_zen_pilates',
      organizationId: zpOrg.id,
      planTier: 'STARTER' as PlanTier,
      billingCycle: 'MONTHLY' as BillingCycle,
      status: 'TRIALING' as PlatformSubscriptionStatus,
      trialEndsAt: makeVNRelativeDate(14, 23, 59),
      currentPeriodStart: makeVNRelativeDate(-2, 0, 0),
      currentPeriodEnd: makeVNRelativeDate(14, 23, 59),
    },
  })

  for (const appId of ['app-classes', 'app-appointments', 'app-pos', 'app-self-checkin']) {
    await prisma.appActivation.create({
      data: {
        organizationId: zpOrg.id,
        appId,
        activatedBy: 'usr_zp_owner',
      },
    })
  }

  for (const key of ['feature_offerings_enabled', 'feature_appointments_enabled']) {
    await prisma.featureFlag.create({
      data: {
        organizationId: zpOrg.id,
        key,
        enabled: true,
      },
    })
  }

  // Staff (Owner & 1 Instructor)
  const zpStaffDef = [
    { id: 'usr_zp_owner', email: 'owner.pilates@stuvin.com', name: 'Hoàng Đức Minh (Chủ Pilates)', role: 'ADMIN' as Role, wsRole: 'OWNER' as WorkspaceRole, staffId: 'stf_zp_owner' },
    { id: 'usr_zp_ins1', email: 'instructor.pilates@stuvin.com', name: 'Lý Thanh Hà (HLV Pilates)', role: 'INSTRUCTOR' as Role, wsRole: 'INSTRUCTOR' as WorkspaceRole, staffId: 'stf_zp_ins1', instructorId: 'ins_zp_ha' },
  ]

  for (const m of zpStaffDef) {
    const user = await upsertUser(m.id, m.email, m.name, false)
    await ensureCredentialAccount(user.id, m.email)

    await prisma.membership.create({
      data: {
        organizationId: zpOrg.id,
        userId: user.id,
        role: m.role,
      },
    })

    await prisma.userWorkspace.create({
      data: {
        userId: user.id,
        workspaceId: zpWorkspace.id,
        role: m.wsRole,
        status: 'ACTIVE',
      },
    })

    const staff = await prisma.staffProfile.create({
      data: {
        id: m.staffId,
        organizationId: zpOrg.id,
        userId: user.id,
        fullName: m.name,
        email: m.email,
        phone: '0907556677',
        status: 'ACTIVE',
      },
    })

    if (m.instructorId) {
      await prisma.instructorProfile.create({
        data: {
          id: m.instructorId,
          organizationId: zpOrg.id,
          userId: user.id,
          staffProfileId: staff.id,
          fullName: m.name,
          specialties: ['Mat Pilates', 'Spine Mobility'],
          status: 'ACTIVE',
        },
      })
    }
  }

  // Location & Room
  const locZp = await prisma.location.create({
    data: {
      id: 'loc_zp_main',
      organizationId: zpOrg.id,
      name: 'Zen Pilates Phú Mỹ Hưng',
      address: '45 Tôn Dật Tiên, Phường Tân Phong, Quận 7, TP. HCM',
    },
  })

  const roomZp = await prisma.room.create({
    data: {
      id: 'room_zp_studio',
      organizationId: zpOrg.id,
      locationId: locZp.id,
      name: 'Phòng Tập Pilates Zen',
      capacity: 10,
    },
  })

  // Class Schedule (1)
  await prisma.classSchedule.create({
    data: {
      id: 'cs_zp_mat_pilates',
      organizationId: zpOrg.id,
      name: 'Lớp Zen Mat Pilates Khởi Đầu',
      description: 'Lớp học Pilates trên thảm kết hợp thở và chỉnh dáng nhẹ nhàng.',
      instructorProfileId: 'ins_zp_ha',
      roomId: roomZp.id,
      locationId: locZp.id,
      maxCapacity: 10,
      recurringRule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261231T170000Z',
      enrollmentFeeAmount: 250000,
      enrollmentFeeCurrency: 'VND',
      startAt: makeVNRelativeDate(0, 9, 0),
      endAt: makeVNRelativeDate(60, 10, 0),
      classType: 'CLASS',
      status: 'SCHEDULED' as ClassScheduleStatus,
      tags: ['Pilates', 'Mat'],
    },
  })

  // Customer Profiles (3)
  const zpCustomers = [
    { id: 'cp_zp_cust_1', name: 'Phạm Quỳnh Anh', email: 'anh.pham@stuvin.com', phone: '0907113301' },
    { id: 'cp_zp_cust_2', name: 'Trương Minh Quân', email: 'quan.truong@stuvin.com', phone: '0907113302' },
    { id: 'cp_zp_cust_3', name: 'Dương Mỹ Linh', email: 'linh.duong@stuvin.com', phone: '0907113303' },
  ]

  for (const c of zpCustomers) {
    await prisma.customerProfile.create({
      data: {
        id: c.id,
        organizationId: zpOrg.id,
        fullName: c.name,
        email: c.email,
        phone: c.phone,
        status: 'ACTIVE',
      },
    })
  }
  console.log('  ✅ Zen Pilates trial studio provisioned successfully!\n')

  // =========================================================================
  // STEP 5.5: FULL-SYSTEM EXTENSIONS (MULTI-ROLE, MARKETING, MEDIA, LOYALTY,
  //           DISCOUNTS, REVIEWS, NETWORK, INTEGRATIONS, PLATFORM ADMIN, BLOG)
  // =========================================================================
  console.log('🧩 5.5. Provisioning Full-System Extension Modules...')

  // A. Co-Owner Alias (pusw@stuvin.com) at Yoga Flow Studio
  const puswUser = await upsertUser('usr_yf_pusw', 'pusw@stuvin.com', 'PUSW Studio Director (Co-Owner)', false)
  await ensureCredentialAccount(puswUser.id, 'pusw@stuvin.com')
  await prisma.membership.create({
    data: { id: 'mem_yf_pusw', userId: puswUser.id, organizationId: yfOrg.id, role: 'ADMIN' as Role },
  })
  await prisma.staffProfile.create({
    data: {
      id: 'stf_yf_pusw',
      organizationId: yfOrg.id,
      userId: puswUser.id,
      fullName: 'PUSW Studio Director',
      email: 'pusw@stuvin.com',
      phone: '0909888777',
      status: 'ACTIVE',
    },
  })
  await prisma.userWorkspace.create({
    data: { userId: puswUser.id, workspaceId: yfWorkspace.id, role: 'OWNER' as WorkspaceRole, status: 'ACTIVE' },
  })

  // B. Multi-Role & Multi-Studio Account (multirole@stuvin.com)
  // OWNER + INSTRUCTOR at Yoga Flow, CUSTOMER at Saigon Dance -> triggers /workspace-selector
  const multiRoleUser = await upsertUser('usr_multirole_demo', 'multirole@stuvin.com', 'Dương Trịnh (Đa Vai Trò & Đa Studio)', false)
  await ensureCredentialAccount(multiRoleUser.id, 'multirole@stuvin.com')
  await prisma.membership.create({
    data: { id: 'mem_yf_multirole', userId: multiRoleUser.id, organizationId: yfOrg.id, role: 'ADMIN' as Role },
  })
  await prisma.staffProfile.create({
    data: {
      id: 'stf_yf_multirole',
      organizationId: yfOrg.id,
      userId: multiRoleUser.id,
      fullName: 'Dương Trịnh (Đa Vai Trò)',
      email: 'multirole@stuvin.com',
      phone: '0909000111',
      status: 'ACTIVE',
    },
  })
  await prisma.userWorkspace.createMany({
    data: [
      { userId: multiRoleUser.id, workspaceId: yfWorkspace.id, role: 'OWNER' as WorkspaceRole, status: 'ACTIVE' },
      { userId: multiRoleUser.id, workspaceId: yfWorkspace.id, role: 'INSTRUCTOR' as WorkspaceRole, status: 'ACTIVE' },
      { userId: multiRoleUser.id, workspaceId: sdWorkspace.id, role: 'CUSTOMER' as WorkspaceRole, status: 'ACTIVE' },
    ],
    skipDuplicates: true,
  })
  const multiSdProfile = await prisma.customerProfile.create({
    data: {
      id: 'cp_sd_multirole',
      organizationId: sdOrg.id,
      userId: multiRoleUser.id,
      fullName: 'Dương Trịnh',
      email: 'multirole@stuvin.com',
      phone: '0909000111',
      status: 'ACTIVE',
    },
  })
  await prisma.customerPortalAccess.create({
    data: {
      organizationId: sdOrg.id,
      userId: multiRoleUser.id,
      customerProfileId: multiSdProfile.id,
      accessRole: 'SELF',
      status: 'ACTIVE',
    },
  })

  // C. Multi-Studio Customer Link for customer1@stuvin.com at Saigon Dance
  const cust1SdProfile = await prisma.customerProfile.create({
    data: {
      id: 'cp_sd_cust1_multi',
      organizationId: sdOrg.id,
      userId: 'usr_cust_1',
      fullName: 'Nguyễn Hoàng Yến',
      email: 'customer1@stuvin.com',
      phone: '0903123456',
      status: 'ACTIVE',
    },
  })
  await prisma.customerPortalAccess.create({
    data: {
      organizationId: sdOrg.id,
      userId: 'usr_cust_1',
      customerProfileId: cust1SdProfile.id,
      accessRole: 'SELF',
      status: 'ACTIVE',
    },
  })
  await prisma.userWorkspace.create({
    data: { userId: 'usr_cust_1', workspaceId: sdWorkspace.id, role: 'CUSTOMER' as WorkspaceRole, status: 'ACTIVE' },
  })

  // D. Discounts / Promo Codes (Yoga Flow)
  await prisma.discount.createMany({
    data: [
      {
        id: 'disc_yf_welcome20',
        organizationId: yfOrg.id,
        code: 'WELCOME20',
        type: 'PERCENTAGE',
        value: 20,
        stackingPolicy: 'EXCLUSIVE',
        maxUsesPerCustomer: 1,
        maxUses: 100,
        uses: 12,
        validFrom: makeVNRelativeDate(-30, 0, 0),
        validUntil: makeVNRelativeDate(60, 23, 59),
        isActive: true,
        eligibleCustomerIds: [],
        eligibleOfferingIds: ['off_yf_pack_10_yoga', 'off_yf_gold_unlimited'],
        eligibleLocationIds: ['loc_yf_q1', 'loc_yf_q2'],
      },
      {
        id: 'disc_yf_yoga200k',
        organizationId: yfOrg.id,
        code: 'YOGA200K',
        type: 'FIXED_AMOUNT',
        value: 200000,
        stackingPolicy: 'STACKABLE',
        maxUsesPerCustomer: 2,
        maxUses: 50,
        uses: 7,
        validFrom: makeVNRelativeDate(-15, 0, 0),
        validUntil: makeVNRelativeDate(45, 23, 59),
        isActive: true,
        eligibleCustomerIds: [],
        eligibleOfferingIds: [],
        eligibleLocationIds: [],
      },
      {
        id: 'disc_yf_vipflash',
        organizationId: yfOrg.id,
        code: 'VIPFLASH',
        type: 'PERCENTAGE',
        value: 15,
        stackingPolicy: 'EXCLUSIVE',
        maxUsesPerCustomer: 1,
        maxUses: 30,
        uses: 3,
        validFrom: makeVNRelativeDate(-5, 0, 0),
        validUntil: makeVNRelativeDate(15, 23, 59),
        isActive: true,
        eligibleCustomerIds: [],
        eligibleOfferingIds: ['off_yf_platinum_all_access', 'off_yf_pack_20_reformer'],
        eligibleLocationIds: [],
      },
    ],
  })

  // E. Marketing Suite: Segments, Templates, Campaigns & Automation Journeys
  const segVip = await prisma.marketingSegment.create({
    data: {
      id: 'seg_yf_vip_active',
      organizationId: yfOrg.id,
      name: 'Hội viên VIP đang hoạt động',
      subjectType: 'CUSTOMER',
      filterDefinition: { status: 'ACTIVE', tags: ['VIP'] },
      status: 'ACTIVE',
      createdBy: 'usr_yf_owner',
    },
  })
  const segLowCredit = await prisma.marketingSegment.create({
    data: {
      id: 'seg_yf_low_credit',
      organizationId: yfOrg.id,
      name: 'Học viên sắp hết buổi tập (≤ 2 buổi)',
      subjectType: 'CUSTOMER',
      filterDefinition: { remainingCreditsLte: 2 },
      status: 'ACTIVE',
      createdBy: 'usr_yf_owner',
    },
  })
  await prisma.marketingSegment.create({
    data: {
      id: 'seg_yf_leads_hot',
      organizationId: yfOrg.id,
      name: 'Khách tiềm năng đã đặt lớp thử',
      subjectType: 'LEAD',
      filterDefinition: { stage: 'trial_booked' },
      status: 'ACTIVE',
      createdBy: 'usr_yf_owner',
    },
  })

  const tplWelcome = await prisma.marketingTemplate.create({
    data: {
      id: 'tpl_yf_welcome',
      organizationId: yfOrg.id,
      name: 'Chào mừng hội viên mới',
      subject: 'Chào mừng {{customerName}} đến với Yoga Flow Studio!',
      content: '<p>Xin chào {{customerName}}, cảm ơn bạn đã đồng hành cùng Yoga Flow Studio trên nền tảng STUVIN. Hẹn gặp bạn trên thảm tập!</p>',
      format: 'HTML',
      status: 'ACTIVE',
    },
  })
  const tplRenewal = await prisma.marketingTemplate.create({
    data: {
      id: 'tpl_yf_renewal',
      organizationId: yfOrg.id,
      name: 'Nhắc gia hạn gói tập + Mã ưu đãi',
      subject: 'Gia hạn ngay gói tập của bạn và nhận ưu đãi 200.000₫',
      content: '<p>Chào {{customerName}}, gói tập của bạn sắp hết hạn. Nhập mã <strong>YOGA200K</strong> để nhận ưu đãi gia hạn ngay hôm nay!</p>',
      format: 'HTML',
      status: 'ACTIVE',
    },
  })
  const tplWinback = await prisma.marketingTemplate.create({
    data: {
      id: 'tpl_yf_winback',
      organizationId: yfOrg.id,
      name: 'Ưu đãi quay lại tập luyện',
      subject: 'Yoga Flow Studio nhớ bạn — Tặng ưu đãi 20% khi trở lại',
      content: '<p>Đã lâu chưa thấy {{customerName}} ghé lớp. Dùng mã <strong>WELCOME20</strong> để quay lại tập luyện tuần này nhé!</p>',
      format: 'HTML',
      status: 'ACTIVE',
    },
  })

  await prisma.marketingCampaign.createMany({
    data: [
      {
        id: 'cmp_yf_autumn_promo',
        organizationId: yfOrg.id,
        name: 'Chiến dịch Tri Ân Hội Viên VIP Tháng Này',
        channel: 'EMAIL',
        segmentId: segVip.id,
        templateId: tplWelcome.id,
        timezone: 'Asia/Ho_Chi_Minh',
        status: 'SENT',
        scheduleAt: makeVNRelativeDate(-4, 9, 0),
        expectedRecipientCount: 18,
        sentCount: 18,
        failedCount: 0,
      },
      {
        id: 'cmp_yf_renewal_push',
        organizationId: yfOrg.id,
        name: 'Nhắc Gia Hạn Thẻ Tập Sắp Hết Buổi',
        channel: 'EMAIL',
        segmentId: segLowCredit.id,
        templateId: tplRenewal.id,
        timezone: 'Asia/Ho_Chi_Minh',
        status: 'SCHEDULED',
        scheduleAt: makeVNRelativeDate(2, 10, 0),
        expectedRecipientCount: 6,
      },
      {
        id: 'cmp_yf_winback_draft',
        organizationId: yfOrg.id,
        name: 'Chiến dịch Win-back Học Viên Vắng > 14 Ngày',
        channel: 'EMAIL',
        segmentId: segLowCredit.id,
        templateId: tplWinback.id,
        timezone: 'Asia/Ho_Chi_Minh',
        status: 'DRAFT',
        expectedRecipientCount: 0,
      },
    ],
  })

  const journeyOnboard = await prisma.automationJourney.create({
    data: {
      id: 'jny_yf_onboarding',
      organizationId: yfOrg.id,
      name: 'Chào mừng & Hướng dẫn Hội viên Mới (7 ngày)',
      subjectType: 'CUSTOMER',
      status: 'PUBLISHED',
      activeVersionId: 'jnyv_yf_onboarding_v1',
      createdBy: 'usr_yf_owner',
    },
  })
  await prisma.automationJourneyVersion.create({
    data: {
      id: 'jnyv_yf_onboarding_v1',
      organizationId: yfOrg.id,
      journeyId: journeyOnboard.id,
      versionNumber: 1,
      triggerDefinition: { event: 'CUSTOMER_CREATED' },
      stepDefinition: [
        { id: 'step_1', type: 'SEND_EMAIL', templateId: tplWelcome.id },
        { id: 'step_2', type: 'DELAY', durationHours: 72 },
        { id: 'step_3', type: 'SEND_IN_APP', message: 'Đặt buổi tập đầu tiên ngay trên ứng dụng STUVIN!' },
      ],
      status: 'PUBLISHED',
      publishedAt: makeVNRelativeDate(-20, 9, 0),
      publishedBy: 'usr_yf_owner',
    },
  })

  const journeyRenew = await prisma.automationJourney.create({
    data: {
      id: 'jny_yf_renewal_auto',
      organizationId: yfOrg.id,
      name: 'Tự động Nhắc Gia Hạn Trước 7 Ngày',
      subjectType: 'CUSTOMER',
      status: 'PUBLISHED',
      activeVersionId: 'jnyv_yf_renewal_v1',
      createdBy: 'usr_yf_owner',
    },
  })
  await prisma.automationJourneyVersion.create({
    data: {
      id: 'jnyv_yf_renewal_v1',
      organizationId: yfOrg.id,
      journeyId: journeyRenew.id,
      versionNumber: 1,
      triggerDefinition: { event: 'MEMBERSHIP_EXPIRING', daysBefore: 7 },
      stepDefinition: [
        { id: 'step_1', type: 'SEND_EMAIL', templateId: tplRenewal.id },
      ],
      status: 'PUBLISHED',
      publishedAt: makeVNRelativeDate(-15, 9, 0),
      publishedBy: 'usr_yf_owner',
    },
  })

  // F. Media / On-Demand Video Library
  await prisma.mediaAsset.createMany({
    data: [
      {
        id: 'med_yf_vinyasa_15m',
        organizationId: yfOrg.id,
        title: 'Morning Vinyasa Flow — 15 Phút Đánh Thức Cơ Thể',
        description: 'Bài tập khởi động nhẹ nhàng buổi sáng cùng Master Lê Hoàng Nam.',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: BigInt(48200000),
        checksumSha256: crypto.createHash('sha256').update('med_yf_vinyasa_15m').digest('hex'),
        storageKey: 'demo/yoga-flow/morning-vinyasa-15m.mp4',
        storageProvider: 'LOCAL_MOCK',
        status: 'READY',
        durationSeconds: 900,
        uploadedByStaffProfileId: 'stf_yf_owner',
        serverVerifiedAt: makeVNRelativeDate(-10, 8, 0),
      },
      {
        id: 'med_yf_core_20m',
        organizationId: yfOrg.id,
        title: 'Pilates Core Stability — 20 Phút Siết Cơ Trọng Tâm',
        description: 'Bài tập Pilates Mat không cần dụng cụ cùng HLV Trần Mai Hương.',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: BigInt(62400000),
        checksumSha256: crypto.createHash('sha256').update('med_yf_core_20m').digest('hex'),
        storageKey: 'demo/yoga-flow/pilates-core-20m.mp4',
        storageProvider: 'LOCAL_MOCK',
        status: 'READY',
        durationSeconds: 1200,
        uploadedByStaffProfileId: 'stf_yf_ins1',
        serverVerifiedAt: makeVNRelativeDate(-8, 10, 0),
      },
      {
        id: 'med_yf_meditation_10m',
        organizationId: yfOrg.id,
        title: 'Thiền Hơi Thở & Chuông Xoay Trước Khi Ngủ (10 Phút)',
        description: 'Audio hướng dẫn hít thở sâu giúp giảm căng thẳng và ngủ ngon hơn.',
        mediaType: 'AUDIO',
        mimeType: 'audio/mpeg',
        fileSizeBytes: BigInt(14500000),
        checksumSha256: crypto.createHash('sha256').update('med_yf_meditation_10m').digest('hex'),
        storageKey: 'demo/yoga-flow/sleep-meditation-10m.mp3',
        storageProvider: 'LOCAL_MOCK',
        status: 'READY',
        durationSeconds: 600,
        uploadedByStaffProfileId: 'stf_yf_ins2',
        serverVerifiedAt: makeVNRelativeDate(-6, 19, 0),
      },
    ],
  })

  await prisma.mediaCollection.createMany({
    data: [
      {
        id: 'mcol_yf_home_yoga',
        organizationId: yfOrg.id,
        title: 'Chuỗi Yoga Phục Hồi Tại Nhà',
        description: 'Bộ video & audio luyện tập nhẹ nhàng mỗi ngày dành cho hội viên Yoga Flow Studio.',
        slug: 'chuoi-yoga-phuc-hoi-tai-nha',
        status: 'PUBLISHED',
        publishedAt: makeVNRelativeDate(-9, 8, 0),
      },
      {
        id: 'mcol_yf_pilates_core',
        organizationId: yfOrg.id,
        title: 'Pilates Core 20 Phút Mỗi Ngày',
        description: 'Tăng sức bền vùng core, cải thiện tư thế ngồi làm việc văn phòng.',
        slug: 'pilates-core-20-phut-moi-ngay',
        status: 'PUBLISHED',
        publishedAt: makeVNRelativeDate(-7, 8, 0),
      },
    ],
  })

  await prisma.mediaCollectionItem.createMany({
    data: [
      { id: 'mci_yf_1', organizationId: yfOrg.id, collectionId: 'mcol_yf_home_yoga', assetId: 'med_yf_vinyasa_15m', sortOrder: 1 },
      { id: 'mci_yf_2', organizationId: yfOrg.id, collectionId: 'mcol_yf_home_yoga', assetId: 'med_yf_meditation_10m', sortOrder: 2 },
      { id: 'mci_yf_3', organizationId: yfOrg.id, collectionId: 'mcol_yf_pilates_core', assetId: 'med_yf_core_20m', sortOrder: 1 },
    ],
  })

  // G. Loyalty Program, Tiers, Accounts & Transactions
  const loyaltyProgram = await prisma.loyaltyProgram.create({
    data: {
      id: 'loy_prog_yf',
      organizationId: yfOrg.id,
      name: 'Yoga Flow Rewards',
      status: 'ACTIVE',
      pointsPer1000Vnd: 1,
      pointsForCheckIn: 10,
      pointsForReferral: 200,
      pointsPerCredit: 100,
    },
  })
  const tierBronze = await prisma.loyaltyTier.create({
    data: { id: 'loy_tier_yf_bronze', organizationId: yfOrg.id, programId: loyaltyProgram.id, name: 'Bronze Member', minPoints: 0, bonusMultiplier: 1.0, position: 1, perks: { discountPercent: 0 } },
  })
  const tierSilver = await prisma.loyaltyTier.create({
    data: { id: 'loy_tier_yf_silver', organizationId: yfOrg.id, programId: loyaltyProgram.id, name: 'Silver Member', minPoints: 500, bonusMultiplier: 1.25, position: 2, perks: { discountPercent: 5, freeGuestPass: 1 } },
  })
  const tierGold = await prisma.loyaltyTier.create({
    data: { id: 'loy_tier_yf_gold', organizationId: yfOrg.id, programId: loyaltyProgram.id, name: 'Gold VIP', minPoints: 1500, bonusMultiplier: 1.5, position: 3, perks: { discountPercent: 10, freeGuestPass: 2, priorityWaitlist: true } },
  })

  const loyAcc1 = await prisma.loyaltyAccount.create({
    data: { id: 'loy_acc_yf_c1', organizationId: yfOrg.id, customerId: 'cp_yf_cust_1', programId: loyaltyProgram.id, currentTierId: tierGold.id, currentPoints: 1850, lifetimePoints: 2350 },
  })
  const loyAcc2 = await prisma.loyaltyAccount.create({
    data: { id: 'loy_acc_yf_c2', organizationId: yfOrg.id, customerId: 'cp_yf_cust_2', programId: loyaltyProgram.id, currentTierId: tierSilver.id, currentPoints: 720, lifetimePoints: 720 },
  })
  await prisma.loyaltyAccount.create({
    data: { id: 'loy_acc_yf_c3', organizationId: yfOrg.id, customerId: 'cp_yf_cust_3', programId: loyaltyProgram.id, currentTierId: tierBronze.id, currentPoints: 150, lifetimePoints: 150 },
  })
  await prisma.loyaltyAccount.create({
    data: { id: 'loy_acc_yf_c5', organizationId: yfOrg.id, customerId: 'cp_yf_cust_5', programId: loyaltyProgram.id, currentTierId: tierGold.id, currentPoints: 1620, lifetimePoints: 1620 },
  })

  await prisma.loyaltyTransaction.createMany({
    data: [
      { id: 'loy_tx_yf_1', organizationId: yfOrg.id, customerId: 'cp_yf_cust_1', accountId: loyAcc1.id, type: 'EARN_PAYMENT', points: 2200, balanceAfter: 2200, lifetimeAfter: 2200, sourceType: 'INVOICE', sourceId: 'inv_yf_1', description: 'Tích điểm thanh toán gói Gold Unlimited', idempotencyKey: 'seed_loy_tx_yf_1' },
      { id: 'loy_tx_yf_2', organizationId: yfOrg.id, customerId: 'cp_yf_cust_1', accountId: loyAcc1.id, type: 'EARN_ATTENDANCE', points: 150, balanceAfter: 2350, lifetimeAfter: 2350, sourceType: 'ATTENDANCE', sourceId: 'att_yf_seed', description: 'Thưởng điểm check-in chuyên cần', idempotencyKey: 'seed_loy_tx_yf_2' },
      { id: 'loy_tx_yf_3', organizationId: yfOrg.id, customerId: 'cp_yf_cust_1', accountId: loyAcc1.id, type: 'REDEEM', points: -500, balanceAfter: 1850, lifetimeAfter: 2350, sourceType: 'POS_ORDER', sourceId: 'pos_yf_1', description: 'Đổi 500 điểm lấy khăn tập & nước detox', idempotencyKey: 'seed_loy_tx_yf_3' },
      { id: 'loy_tx_yf_4', organizationId: yfOrg.id, customerId: 'cp_yf_cust_2', accountId: loyAcc2.id, type: 'EARN_PAYMENT', points: 720, balanceAfter: 720, lifetimeAfter: 720, sourceType: 'INVOICE', sourceId: 'inv_yf_2', description: 'Tích điểm mua gói 10 Buổi Yoga', idempotencyKey: 'seed_loy_tx_yf_4' },
    ],
  })

  // H. Class Reviews
  await prisma.classReview.createMany({
    data: [
      { id: 'rev_yf_1', organizationId: yfOrg.id, classScheduleId: 'cs_yf_vinyasa_morning', customerProfileId: 'cp_yf_cust_1', rating: 5, comment: 'Thầy Nam hướng dẫn nhịp thở rất dễ hiểu, phòng tập sạch sẽ và tràn ngập ánh sáng!' },
      { id: 'rev_yf_2', organizationId: yfOrg.id, classScheduleId: 'cs_yf_reformer_align', customerProfileId: 'cp_yf_cust_2', rating: 5, comment: 'Cô Hương chỉnh từng tư thế trên máy Reformer cực kỳ chi tiết, tập xong nhẹ cả lưng.' },
      { id: 'rev_yf_3', organizationId: yfOrg.id, classScheduleId: 'cs_yf_yin_soundbath', customerProfileId: 'cp_yf_cust_5', rating: 5, comment: 'Workshop chuông xoay thư giãn tuyệt vời sau một tuần làm việc căng thẳng.' },
      { id: 'rev_yf_4', organizationId: yfOrg.id, classScheduleId: 'cs_yf_barre_burn', customerProfileId: 'cp_yf_cust_3', rating: 4, comment: 'Lớp Barre đốt năng lượng rất đã, nhạc hay và không khí cực kỳ tích cực.' },
    ],
  })

  // I. Payment Provider Account (SePay / VietQR) & Messaging Config
  await prisma.paymentProviderAccount.create({
    data: {
      id: 'ppa_yf_sepay',
      organizationId: yfOrg.id,
      provider: 'SEPAY',
      isActive: true,
      bankAccount: '9999088888',
      bankCode: 'MB',
    },
  })
  await prisma.orgMessagingConfig.create({
    data: {
      id: 'msg_cfg_yf',
      organizationId: yfOrg.id,
      routingStrategy: 'AUTO',
      zaloEnabled: false,
      androidGwEnabled: false,
      telnyxEnabled: false,
      twilioEnabled: false,
      updatedByUserId: 'usr_yf_owner',
    },
  })

  // J. Platform Admin Console Data (Invoices, Support Cases, Announcements)
  // Note: Network Membership Networks & Appointment Boards enforce live stuvin_app command-protocol triggers,
  // so both Yoga Flow (SCALE) & Saigon Dance (PRO) are provisioned ready to create/test them via UI/API.
  const pInvYf = await prisma.platformInvoice.create({
    data: {
      id: 'pinv_yf_current',
      subscriptionId: 'psub_yoga_flow',
      organizationId: yfOrg.id,
      amount: 3990000,
      currency: 'VND',
      status: 'PAID',
      planTier: 'SCALE',
      marketingPlanName: 'STUVIN Scale',
      billingInterval: 'MONTHLY',
      unitPrice: 3990000,
      discount: 0,
      finalAmount: 3990000,
      provider: 'SEPAY',
      paymentCode: 'STVYF202611',
      paidAmount: 3990000,
      paidAt: makeVNRelativeDate(-14, 10, 30),
      periodStart: makeVNRelativeDate(-15, 0, 0),
      periodEnd: makeVNRelativeDate(15, 23, 59),
      dueAt: makeVNRelativeDate(-10, 23, 59),
    },
  })
  await prisma.platformInvoiceLine.create({
    data: {
      id: 'pinvl_yf_1',
      platformInvoiceId: pInvYf.id,
      description: 'Gói STUVIN Scale (Hàng tháng) — Yoga Flow Studio',
      quantity: 1,
      unitAmount: 3990000,
      currency: 'VND',
      lineTotal: 3990000,
      planTier: 'SCALE',
    },
  })

  const pInvSd = await prisma.platformInvoice.create({
    data: {
      id: 'pinv_sd_current',
      subscriptionId: 'psub_saigon_dance',
      organizationId: sdOrg.id,
      amount: 1990000,
      currency: 'VND',
      status: 'PAID',
      planTier: 'PRO',
      marketingPlanName: 'STUVIN Pro',
      billingInterval: 'MONTHLY',
      unitPrice: 1990000,
      discount: 0,
      finalAmount: 1990000,
      provider: 'SEPAY',
      paymentCode: 'STVSD202611',
      paidAmount: 1990000,
      paidAt: makeVNRelativeDate(-9, 14, 15),
      periodStart: makeVNRelativeDate(-10, 0, 0),
      periodEnd: makeVNRelativeDate(20, 23, 59),
      dueAt: makeVNRelativeDate(-5, 23, 59),
    },
  })
  await prisma.platformInvoiceLine.create({
    data: {
      id: 'pinvl_sd_1',
      platformInvoiceId: pInvSd.id,
      description: 'Gói STUVIN Pro (Hàng tháng) — Saigon Dance',
      quantity: 1,
      unitAmount: 1990000,
      currency: 'VND',
      lineTotal: 1990000,
      planTier: 'PRO',
    },
  })

  const pInvZp = await prisma.platformInvoice.create({
    data: {
      id: 'pinv_zp_upcoming',
      subscriptionId: 'psub_zen_pilates',
      organizationId: zpOrg.id,
      amount: 990000,
      currency: 'VND',
      status: 'PENDING',
      planTier: 'STARTER',
      marketingPlanName: 'STUVIN Starter',
      billingInterval: 'MONTHLY',
      unitPrice: 990000,
      discount: 0,
      finalAmount: 990000,
      provider: 'SEPAY',
      paymentCode: 'STVZP202611',
      periodStart: makeVNRelativeDate(-2, 0, 0),
      periodEnd: makeVNRelativeDate(28, 23, 59),
      dueAt: makeVNRelativeDate(14, 23, 59),
    },
  })
  await prisma.platformInvoiceLine.create({
    data: {
      id: 'pinvl_zp_1',
      platformInvoiceId: pInvZp.id,
      description: 'Gói STUVIN Starter (Hàng tháng) — Zen Pilates',
      quantity: 1,
      unitAmount: 990000,
      currency: 'VND',
      lineTotal: 990000,
      planTier: 'STARTER',
    },
  })

  await prisma.platformSupportCase.createMany({
    data: [
      {
        id: 'scase_stuvin_1',
        caseNumber: 'CASE-2026-0001',
        organizationId: yfOrg.id,
        userId: 'usr_yf_owner',
        category: 'PAYMENTS',
        severity: 'HIGH',
        status: 'OPEN',
        priority: 1,
        title: 'Hỗ trợ kích hoạt tên miền riêng yogaflow.vn',
        description: 'Studio đã trỏ bản ghi CNAME theo hướng dẫn, nhờ đội ngũ kỹ thuật STUVIN xác minh SSL.',
        assigneeId: 'usr_plt_support',
      },
      {
        id: 'scase_stuvin_2',
        caseNumber: 'CASE-2026-0002',
        organizationId: sdOrg.id,
        userId: 'usr_sd_owner',
        category: 'ONBOARDING',
        severity: 'MEDIUM',
        status: 'ASSIGNED',
        priority: 2,
        title: 'Yêu cầu import danh sách 200 học viên từ Excel',
        description: 'Cần hỗ trợ kiểm tra mẫu file CSV trước khi nhập hàng loạt hội viên sang STUVIN.',
        assigneeId: 'usr_plt_support',
      },
      {
        id: 'scase_stuvin_3',
        caseNumber: 'CASE-2026-0003',
        organizationId: zpOrg.id,
        userId: 'usr_zp_owner',
        category: 'BILLING',
        severity: 'LOW',
        status: 'RESOLVED',
        priority: 3,
        title: 'Hỏi về nâng cấp từ Starter lên Pro sau thời gian dùng thử',
        description: 'Muốn kích hoạt tính năng Automation và Báo cáo nâng cao sau khi kết thúc 14 ngày trial.',
        resolution: 'Đã tư vấn bảng giá STUVIN Pro và gửi hướng dẫn nâng cấp trực tiếp tại mục Billing.',
        assigneeId: 'usr_plt_finance',
        resolvedAt: makeVNRelativeDate(-1, 16, 0),
      },
    ],
  })

  await prisma.systemAnnouncement.createMany({
    data: [
      {
        id: 'ann_stuvin_v3',
        title: 'Ra mắt STUVIN 3.0 — Chợ Ứng Dụng & Quản Lý Học Phí Chuẩn Quốc Tế',
        summary: 'Bật/tắt linh hoạt từng mô-đun theo gói, quản lý học phí trả góp và đối soát VietQR tự động.',
        body: 'STUVIN chính thức nâng cấp hệ thống Chợ Ứng Dụng (App Store), bảng lịch hẹn 1:1 đa phòng và hệ thống đối soát thanh toán VietQR theo thời gian thực.',
        actionUrl: '/apps',
        actionLabel: 'Khám phá Kho Ứng Dụng',
        targetAudience: 'ALL',
        status: 'PUBLISHED',
        publishedAt: makeVNRelativeDate(-3, 9, 0),
        createdById: 'usr_plt_admin',
        authorName: 'STUVIN Team',
      },
      {
        id: 'ann_stuvin_network',
        title: 'Tính năng Thẻ Liên Minh Đa Studio (Network Pass) đã sẵn sàng',
        summary: 'Kết nối nhiều chi nhánh hoặc đối tác studio để bán thẻ tập dùng chung.',
        body: 'Các studio thuộc gói STUVIN Scale hiện có thể tạo liên minh thẻ tập và chia sẻ học viên liền mạch ngay trên cổng quản trị.',
        actionUrl: '/memberships',
        actionLabel: 'Tìm hiểu thêm',
        targetAudience: 'ALL',
        status: 'PUBLISHED',
        publishedAt: makeVNRelativeDate(-1, 10, 0),
        createdById: 'usr_plt_admin',
        authorName: 'STUVIN Team',
      },
    ],
  })

  // L. Public Blog CMS (Categories, Tags, Published Posts)
  const bCatOps = await prisma.blogCategory.create({
    data: { id: 'bcat_ops', name: 'Quản Trị Studio', slug: 'quan-tri-studio', description: 'Kinh nghiệm vận hành và tối ưu doanh thu cho chủ phòng tập.', sortOrder: 1 },
  })
  const bCatGrowth = await prisma.blogCategory.create({
    data: { id: 'bcat_growth', name: 'Tăng Trưởng & Giữ Chân', slug: 'tang-truong-giu-chan', description: 'Chiến lược marketing, chăm sóc và gia hạn hội viên hiệu quả.', sortOrder: 2 },
  })
  const bCatProduct = await prisma.blogCategory.create({
    data: { id: 'bcat_product', name: 'Hướng Dẫn STUVIN', slug: 'huong-dan-stuvin', description: 'Cập nhật tính năng mới và quy trình triển khai STUVIN.', sortOrder: 3 },
  })

  const bTagYoga = await prisma.blogTag.create({ data: { id: 'btag_yoga', name: 'Yoga & Pilates', slug: 'yoga-pilates' } })
  const bTagVietqr = await prisma.blogTag.create({ data: { id: 'btag_vietqr', name: 'VietQR', slug: 'vietqr' } })
  const bTagRetention = await prisma.blogTag.create({ data: { id: 'btag_retention', name: 'Giữ Chân Học Viên', slug: 'giu-chan-hoc-vien' } })
  const bTagPos = await prisma.blogTag.create({ data: { id: 'btag_pos', name: 'POS & Thanh Toán', slug: 'pos-thanh-toan' } })

  const blogPost1 = await prisma.blogPost.create({
    data: {
      id: 'bpost_stuvin_1',
      title: '5 Bước Tự Động Hóa Check-in & Thanh Toán VietQR Cho Studio Yoga',
      slug: '5-buoc-tu-dong-hoa-check-in-vietqr-studio-yoga',
      excerpt: 'Giảm 80% thời gian thao tác tại quầy lễ tân nhờ QR check-in tự động và đối soát chuyển khoản VietQR tức thì trên STUVIN.',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Việc đối soát ảnh chụp chuyển khoản thủ công khiến lễ tân quá tải vào giờ cao điểm. Với STUVIN và VietQR, mọi hóa đơn được gạch nợ tự động trong 3 giây.' }] }] },
      contentHtml: '<p>Việc đối soát ảnh chụp chuyển khoản thủ công khiến lễ tân quá tải vào giờ cao điểm. Với <strong>STUVIN</strong> và VietQR, mọi hóa đơn được gạch nợ tự động trong 3 giây.</p>',
      status: 'PUBLISHED',
      authorId: 'usr_plt_admin',
      authorName: 'STUVIN Editorial',
      primaryCategoryId: bCatOps.id,
      isFeatured: true,
      readingTimeMinutes: 5,
      seoTitle: 'Tự Động Hóa Check-in & VietQR Cho Studio | STUVIN',
      seoDescription: 'Hướng dẫn thiết lập QR check-in và thanh toán VietQR tự động cho phòng tập Yoga, Pilates và Dance.',
      publishedAt: makeVNRelativeDate(-7, 9, 0),
    },
  })
  const blogPost2 = await prisma.blogPost.create({
    data: {
      id: 'bpost_stuvin_2',
      title: 'Bí Quyết Tăng 35% Tỷ Lệ Gia Hạn Gói Tập Nhờ Automation Thông Minh',
      slug: 'bi-quyet-tang-ty-le-gia-han-goi-tap-automation',
      excerpt: 'Thiết lập kịch bản nhắc lịch trước 7 ngày và ưu đãi đúng thời điểm giúp giữ chân học viên bền vững.',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Chăm sóc học viên khi gói tập còn 2 buổi hoặc sắp hết hạn 7 ngày là thời điểm vàng để tăng tỷ lệ gia hạn trên STUVIN.' }] }] },
      contentHtml: '<p>Chăm sóc học viên khi gói tập còn 2 buổi hoặc sắp hết hạn 7 ngày là thời điểm vàng để tăng tỷ lệ gia hạn trên <strong>STUVIN</strong>.</p>',
      status: 'PUBLISHED',
      authorId: 'usr_plt_admin',
      authorName: 'STUVIN Editorial',
      primaryCategoryId: bCatGrowth.id,
      isFeatured: false,
      readingTimeMinutes: 4,
      publishedAt: makeVNRelativeDate(-4, 10, 0),
    },
  })
  const blogPost3 = await prisma.blogPost.create({
    data: {
      id: 'bpost_stuvin_3',
      title: 'Hướng Dẫn Thiết Lập Bảng Lương HLV & Chốt Công Chuẩn Xác Trên STUVIN',
      slug: 'huong-dan-thiet-lap-bang-luong-hlv-tren-stuvin',
      excerpt: 'Tính lương theo ca, thưởng theo sĩ số học viên và khóa điểm danh minh bạch mỗi kỳ lương.',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'STUVIN hỗ trợ đa dạng công thức lương cho HLV: lương cố định theo ca, phụ cấp sĩ số và tính công dạy thay tự động.' }] }] },
      contentHtml: '<p><strong>STUVIN</strong> hỗ trợ đa dạng công thức lương cho HLV: lương cố định theo ca, phụ cấp sĩ số và tính công dạy thay tự động.</p>',
      status: 'PUBLISHED',
      authorId: 'usr_plt_admin',
      authorName: 'STUVIN Editorial',
      primaryCategoryId: bCatProduct.id,
      isFeatured: false,
      readingTimeMinutes: 6,
      publishedAt: makeVNRelativeDate(-2, 14, 0),
    },
  })
  await prisma.blogPostTag.createMany({
    data: [
      { postId: blogPost1.id, tagId: bTagYoga.id },
      { postId: blogPost1.id, tagId: bTagVietqr.id },
      { postId: blogPost1.id, tagId: bTagPos.id },
      { postId: blogPost2.id, tagId: bTagRetention.id },
      { postId: blogPost3.id, tagId: bTagYoga.id },
    ],
  })

  console.log('  ✅ Full-System Extensions provisioned (Multi-Role, Discounts, Marketing, Media, Loyalty, Reviews, Network, Admin Console, Blog CMS)!\n')

  // =========================================================================
  // STEP 6: PRINT SUMMARY & CREDENTIALS MATRIX
  // =========================================================================
  console.log('=========================================================================')
  console.log('🎉 TOÀN BỘ DỮ LIỆU SEED SẠCH CHUẨN FULL-SYSTEM STUVIN ĐÃ KHỞI TẠO THÀNH CÔNG!')
  console.log('=========================================================================\n')

  console.log(`🔑 MẬT KHẨU ĐĂNG NHẬP CHUNG CHO TẤT CẢ TÀI KHOẢN: ${MASTER_PASSWORD}\n`)

  console.log('1. PLATFORM SUPER ADMINS (Cổng Nền Tảng - http://localhost:4001):')
  console.log('   • Super Admin:       admin@stuvin.com            | STUVIN Super Admin (SUPER_ADMIN)')
  console.log('   • Super Admin (Alt): superadmin@stuvin.com       | Trần Quốc Tuấn (SUPER_ADMIN)')
  console.log('   • Support Admin:     support@stuvin.com          | Phạm Minh Hùng (SUPPORT_ADMIN)')
  console.log('   • Finance Admin:     finance@stuvin.com          | Nguyễn Đình Dũng (FINANCE_ADMIN)')
  console.log('   • Security Admin:    security@stuvin.com         | Đặng Văn Long (SECURITY_ADMIN)')
  console.log('   • Operations Admin:  ops@stuvin.com              | Lê Thị Thảo (OPERATIONS_ADMIN)')

  console.log('\n2. STUDIO 1 — YOGA FLOW STUDIO (http://yoga-flow.localhost:4000 - SCALE/ENTERPRISE):')
  console.log('   • Chủ Studio (Owner): owner@stuvin.com            | Trịnh Văn Dương (ADMIN / OWNER)')
  console.log('   • Co-Owner (PUSW):    pusw@stuvin.com             | PUSW Studio Director (ADMIN / OWNER)')
  console.log('   • Đa Vai Trò/Studio:  multirole@stuvin.com        | Dương Trịnh (OWNER+HLV yoga-flow, CUSTOMER saigon-dance)')
  console.log('   • Quản Lý Vận Hành:   operator@stuvin.com         | Nguyễn Lan Anh (OPERATOR / MANAGER)')
  console.log('   • Lễ Tân Tiếp Đón:    frontdesk@stuvin.com        | Võ Thị Mai (FRONT_DESK / STAFF)')
  console.log('   • HLV Trưởng Pilates: instructor1@stuvin.com      | Trần Mai Hương (INSTRUCTOR)')
  console.log('   • Master HLV Yoga:    instructor2@stuvin.com      | Lê Hoàng Nam (INSTRUCTOR)')
  console.log('   • HLV Barre & Múa:    instructor3@stuvin.com      | Đỗ Minh Châu (INSTRUCTOR)')

  console.log('\n3. CUSTOMER PORTAL ACCOUNTS (Cổng Khách Hàng - http://localhost:4000/customer/dashboard):')
  console.log('   • Hội Viên VIP (2 Studio): customer1@stuvin.com   | Nguyễn Hoàng Yến (Unlimited + Multi-Studio)')
  console.log('   • Thẻ 10 Buổi (6/10):      customer2@stuvin.com   | Trần Đức Minh (Còn 6 Credits)')
  console.log('   • Khách Mới Trial:         customer3@stuvin.com   | Lê Thu Hà (Gói Trải Nghiệm 3 Buổi, chưa ký Waiver)')
  console.log('   • Thẻ Đã Hết Hạn/Quá Hạn:  customer4@stuvin.com   | Phạm Quốc Bảo (Expired + Overdue Invoice)')
  console.log('   • Phụ Huynh Bảo Lãnh:      customer5@stuvin.com   | Bùi Tuyết Mai (Bảo lãnh 2 bé Khang & Châu)')
  console.log('   • Thẻ Đang Bảo Lưu:        customer6@stuvin.com   | Đặng Ngọc Trinh (Frozen 14 ngày)')
  console.log('   • Còn Đúng 1 Buổi:         customer7@stuvin.com   | Ngô Minh Khôi (1 Credit Left)')
  console.log('   • Đã Hết Buổi (0 Credit):  customer8@stuvin.com   | Võ Hoàng Nam (0 Credits)')

  console.log('\n4. STUDIO 2 — SAIGON DANCE (http://saigon-dance.localhost:4000 - PRO):')
  console.log('   • Chủ Studio:         owner.dance@stuvin.com      | Vũ Hoài An (ADMIN)')
  console.log('   • Quản Lý:            manager.dance@stuvin.com    | Phạm Thanh Tùng (OPERATOR)')
  console.log('   • HLV Dance:          instructor.dance@stuvin.com | Ngô Phương Linh (INSTRUCTOR)')

  console.log('\n5. STUDIO 3 — ZEN PILATES (http://zen-pilates.localhost:4000 - STARTER TRIALING):')
  console.log('   • Chủ Studio:         owner.pilates@stuvin.com    | Hoàng Đức Minh (ADMIN)')
  console.log('   • HLV Pilates:        instructor.pilates@stuvin.com | Lý Thanh Hà (INSTRUCTOR)')

  console.log('\n=========================================================================\n')
}

// Direct execution trigger
if (process.argv[1]?.includes('seed-clean-production')) {
  seedCleanProduction()
    .catch((err) => {
      console.error('❌ SEED EXECUTION FAILED:', err)
      process.exit(1)
    })
    .finally(async () => {
      await prisma.$disconnect()
    })
}
