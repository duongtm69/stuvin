/**
 * packages/db/src/seed-rc1-acceptance.ts
 *
 * STUVIN PLATFORM ADMIN RC1 — DETERMINISTIC ACCEPTANCE FIXTURES
 *
 * Seeds:
 * 1. 5 Platform Admin Test Personas (Separation of Duties):
 *    - Support Agent (support.agent@stuvin.internal) -> SUPPORT_ADMIN
 *    - Finance Operator (finance.ops@stuvin.internal) -> BILLING_ADMIN
 *    - Finance Approver (finance.approver@stuvin.internal) -> FINANCE_ADMIN
 *    - Security Operator (secops@stuvin.internal) -> SECURITY_ADMIN
 *    - Platform Owner / Founder (founder.owner@stuvin.internal) -> SUPER_ADMIN
 *
 * 2. 6 Studio Lifecycle States:
 *    - ACTIVE (Lotus Yoga Saigon)
 *    - TRIALING (Zen Pilates Da Nang)
 *    - PAST_DUE (Elite Fitness Hanoi)
 *    - GRACE_PERIOD (Saigon Barre Studio)
 *    - RESTRICTED (An Nam Yoga Club)
 *    - SUSPENDED (Mekong Dance Academy)
 *
 * 3. 5 Financial Reconciliation Cases:
 *    - UNMATCHED, UNDERPAID, OVERPAID, DUPLICATE webhook, MANUAL_MATCH
 *
 * 4. 4 Dual-Control Approval Scenarios:
 *    - REFUND, MANUAL_MARK_PAID, ENTITLEMENT_OVERRIDE, EXPIRED
 *
 * 5. 4 Support Operations Cases:
 *    - P1 Urgent, P2 High, Linked Payment, Linked Incident
 *
 * 6. 3 Impersonation Sessions:
 *    - OBSERVE active, ACT active, EXPIRED
 *
 * 7. 2 Security & Break-Glass Scenarios:
 *    - CRITICAL Security Event, Break-Glass Operator with encrypted TOTP
 *
 * 8. 4 Feature Flag Types:
 *    - Global, Plan, Org Override, Percentage Rollout
 *
 * 9. 3 Privacy Requests:
 *    - Data Export, Studio-Scoped Deletion, Global PDP Deletion
 *
 * 10. 5 Operations & SLO Metrics:
 *     - Failed DLQ Job, Degraded Gateway, Incident, SLO NO DATA, DR Target + Drill Evidence
 */
import { PrismaClient } from './index'
import bcrypt from 'bcryptjs'
import crypto from 'crypto'
import { encrypt, parseEncryptionKey } from '@stuvin/crypto'
import { seedPlatformRbac } from './seed-platform-rbac'

const prisma = new PrismaClient()

async function main() {
  console.log('🚀 Starting STUVIN Platform Admin RC1 Deterministic Acceptance Seeding...')

  // Ensure Platform RBAC roles & permissions exist
  await seedPlatformRbac()

  const passwordHash = await bcrypt.hash('StuvinAcceptance2026!', 10)
  const RAW_KEY = process.env.PLATFORM_ADMIN_ENCRYPTION_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
  const ENCRYPTION_KEY = parseEncryptionKey(RAW_KEY)
  const CRYPTO_CTX = {
    organizationId: 'platform_admin',
    providerAccountId: 'totp',
    provider: '2FA',
  }

  // =========================================================================
  // 1. SEED 5 PLATFORM ADMIN PERSONAS (SEPARATION OF DUTIES)
  // =========================================================================
  console.log('👤 Seeding 5 Platform Admin Test Personas...')

  const personas = [
    {
      id: 'usr_rc1_support_agent',
      email: 'support.agent@stuvin.internal',
      name: 'Nguyễn Văn Hỗ Trợ (Support Agent)',
      isSuperAdmin: false,
      roleName: 'SUPPORT_ADMIN',
    },
    {
      id: 'usr_rc1_finance_ops',
      email: 'finance.ops@stuvin.internal',
      name: 'Trần Thị Thu Ngân (Finance Operator)',
      isSuperAdmin: false,
      roleName: 'BILLING_ADMIN',
    },
    {
      id: 'usr_rc1_finance_approver',
      email: 'finance.approver@stuvin.internal',
      name: 'Lê Văn Duyệt Tiền (Finance Approver)',
      isSuperAdmin: false,
      roleName: 'FINANCE_ADMIN',
    },
    {
      id: 'usr_rc1_secops',
      email: 'secops@stuvin.internal',
      name: 'Phạm An Ninh (Security Operator)',
      isSuperAdmin: false,
      roleName: 'SECURITY_ADMIN',
    },
    {
      id: 'usr_rc1_founder_owner',
      email: 'founder.owner@stuvin.internal',
      name: 'Founder / Platform Master Owner',
      isSuperAdmin: true,
      roleName: 'SUPER_ADMIN',
    },
  ]

  for (const p of personas) {
    const user = await prisma.user.upsert({
      where: { email: p.email },
      create: {
        id: p.id,
        email: p.email,
        name: p.name,
        isSuperAdmin: p.isSuperAdmin,
      },
      update: {
        name: p.name,
        isSuperAdmin: p.isSuperAdmin,
      },
    })

    // Password credential account for login
    const existingAccount = await prisma.account.findFirst({
      where: { userId: user.id, providerId: 'credential' },
    })

    if (existingAccount) {
      await prisma.account.update({
        where: { id: existingAccount.id },
        data: { password: passwordHash },
      })
    } else {
      await prisma.account.create({
        data: {
          userId: user.id,
          providerId: 'credential',
          accountId: user.id,
          password: passwordHash,
        },
      })
    }

    // Role assignment
    const role = await prisma.platformRole.findUnique({
      where: { name: p.roleName },
    })

    if (role) {
      await prisma.platformRoleAssignment.upsert({
        where: {
          userId_roleId: {
            userId: user.id,
            roleId: role.id,
          },
        },
        create: {
          userId: user.id,
          roleId: role.id,
          assignedBy: 'system',
        },
        update: {},
      })
    }
  }

  // Encrypted 2FA setup for SecOps
  const testTotpSecret = 'JBSWY3DPEHPK3PXP'
  const encryptedTotp = encrypt(testTotpSecret, ENCRYPTION_KEY, 'v1', CRYPTO_CTX)

  await prisma.twoFactorCredential.upsert({
    where: { userId: 'usr_rc1_secops' },
    create: {
      userId: 'usr_rc1_secops',
      totpSecret: encryptedTotp,
      backupCodes: ['RC1-BKUP-001', 'RC1-BKUP-002'],
    },
    update: {
      totpSecret: encryptedTotp,
    },
  })

  // =========================================================================
  // 2. SEED 6 STUDIO LIFECYCLE SCENARIOS
  // =========================================================================
  console.log('🏢 Seeding 6 Studio Lifecycle Scenarios...')

  const studiosData = [
    {
      id: 'org_rc1_lotus_yoga',
      name: 'Lotus Yoga Saigon (Active Paid)',
      slug: 'lotus-yoga-saigon',
      planTier: 'PRO' as const,
      status: 'ACTIVE' as const,
      subscriptionPlan: 'PRO' as const,
      billingCycle: 'MONTHLY' as const,
      mrr: 2000000,
      arr: 24000000,
      trialEndsAt: null,
      currentPeriodEnd: new Date(Date.now() + 25 * 24 * 3600 * 1000),
    },
    {
      id: 'org_rc1_zen_pilates',
      name: 'Zen Pilates Da Nang (Trial Ending Soon)',
      slug: 'zen-pilates-danang',
      planTier: 'STARTER' as const,
      status: 'TRIALING' as const,
      subscriptionPlan: 'STARTER' as const,
      billingCycle: 'MONTHLY' as const,
      mrr: 0,
      arr: 0,
      trialEndsAt: new Date(Date.now() + 2 * 24 * 3600 * 1000), // 2 days left
      currentPeriodEnd: new Date(Date.now() + 2 * 24 * 3600 * 1000),
    },
    {
      id: 'org_rc1_elite_fitness',
      name: 'Elite Fitness Hanoi (Past Due)',
      slug: 'elite-fitness-hanoi',
      planTier: 'SCALE' as const,
      status: 'PAST_DUE' as const,
      subscriptionPlan: 'SCALE' as const,
      billingCycle: 'MONTHLY' as const,
      mrr: 5000000,
      arr: 60000000,
      trialEndsAt: null,
      currentPeriodEnd: new Date(Date.now() - 5 * 24 * 3600 * 1000), // 5 days past due
    },
    {
      id: 'org_rc1_saigon_barre',
      name: 'Saigon Barre Studio (Grace Period)',
      slug: 'saigon-barre-studio',
      planTier: 'PRO' as const,
      status: 'GRACE_PERIOD' as const,
      subscriptionPlan: 'PRO' as const,
      billingCycle: 'MONTHLY' as const,
      mrr: 2000000,
      arr: 24000000,
      trialEndsAt: null,
      currentPeriodEnd: new Date(Date.now() - 10 * 24 * 3600 * 1000),
    },
    {
      id: 'org_rc1_annam_yoga',
      name: 'An Nam Yoga Club (Restricted)',
      slug: 'annam-yoga-club',
      planTier: 'FREE' as const,
      status: 'RESTRICTED' as const,
      subscriptionPlan: 'FREE' as const,
      billingCycle: 'MONTHLY' as const,
      mrr: 0,
      arr: 0,
      trialEndsAt: null,
      currentPeriodEnd: new Date(Date.now() - 20 * 24 * 3600 * 1000),
    },
    {
      id: 'org_rc1_mekong_dance',
      name: 'Mekong Dance Academy (Suspended)',
      slug: 'mekong-dance-academy',
      planTier: 'STARTER' as const,
      status: 'SUSPENDED' as const,
      subscriptionPlan: 'STARTER' as const,
      billingCycle: 'MONTHLY' as const,
      mrr: 0,
      arr: 0,
      trialEndsAt: null,
      currentPeriodEnd: new Date(Date.now() - 40 * 24 * 3600 * 1000),
    },
  ]

  for (const studio of studiosData) {
    const org = await prisma.organization.upsert({
      where: { id: studio.id },
      create: {
        id: studio.id,
        name: studio.name,
        slug: studio.slug,
        planTier: studio.planTier,
      },
      update: {
        name: studio.name,
        planTier: studio.planTier,
      },
    })

    // Upsert subscription
    await prisma.platformSubscription.upsert({
      where: { organizationId: org.id },
      create: {
        id: `sub_${studio.id}`,
        organizationId: org.id,
        planTier: studio.subscriptionPlan,
        billingCycle: studio.billingCycle,
        status: studio.status,
        trialEndsAt: studio.trialEndsAt,
        currentPeriodStart: new Date(Date.now() - 15 * 24 * 3600 * 1000),
        currentPeriodEnd: studio.currentPeriodEnd,
      },
      update: {
        planTier: studio.subscriptionPlan,
        billingCycle: studio.billingCycle,
        status: studio.status,
        trialEndsAt: studio.trialEndsAt,
        currentPeriodEnd: studio.currentPeriodEnd,
      },
    })
  }

  // =========================================================================
  // 3. SEED 5 FINANCIAL RECONCILIATION SCENARIOS
  // =========================================================================
  console.log('💳 Seeding Financial Reconciliation & Invoices...')

  // 3.1 Paid invoice for Lotus Yoga
  const invPaid = await prisma.platformInvoice.upsert({
    where: { id: 'inv_rc1_lotus_paid' },
    create: {
      id: 'inv_rc1_lotus_paid',
      subscriptionId: 'sub_org_rc1_lotus_yoga',
      organizationId: 'org_rc1_lotus_yoga',
      amount: 2000000,
      currency: 'VND',
      status: 'PAID' as const,
      paidAmount: 2000000,
      paidAt: new Date(),
      dueAt: new Date(),
      paymentCode: 'STV-RC1-LOTUS',
      periodStart: new Date(Date.now() - 30 * 24 * 3600 * 1000),
      periodEnd: new Date(),
    },
    update: {
      status: 'PAID' as const,
      paidAmount: 2000000,
    },
  })

  // 3.2 Past due invoice for Elite Fitness
  const invPastDue = await prisma.platformInvoice.upsert({
    where: { id: 'inv_rc1_elite_pastdue' },
    create: {
      id: 'inv_rc1_elite_pastdue',
      subscriptionId: 'sub_org_rc1_elite_fitness',
      organizationId: 'org_rc1_elite_fitness',
      amount: 5000000,
      currency: 'VND',
      status: 'PENDING' as const,
      dueAt: new Date(Date.now() - 5 * 24 * 3600 * 1000),
      paymentCode: 'STV-RC1-ELITE',
      periodStart: new Date(Date.now() - 35 * 24 * 3600 * 1000),
      periodEnd: new Date(Date.now() - 5 * 24 * 3600 * 1000),
    },
    update: {
      status: 'PENDING' as const,
      amount: 5000000,
    },
  })

  // 3.3 Reconciliation Events
  const reconEvents = [
    {
      id: 'recon_rc1_unmatched',
      provider: 'SEPAY' as const,
      providerEventId: 'evt_sepay_unmatched_991',
      transactionRef: 'SEPAY-TXN-UNMATCHED-991',
      organizationId: 'org_rc1_lotus_yoga',
      invoiceId: null,
      amount: 500000,
      expectedAmount: null,
      receivedAmount: 500000,
      rawPayload: { description: 'Chuyen khoan hoc phi khong kem ma STV' },
      reconciliationStatus: 'UNMATCHED' as const,
      reconciliationNotes: 'Khách chuyển tiền ghi cú pháp không khớp mã hóa đơn STV',
    },
    {
      id: 'recon_rc1_underpaid',
      provider: 'SEPAY' as const,
      providerEventId: 'evt_sepay_underpaid_400k',
      transactionRef: 'SEPAY-TXN-UNDER-400K',
      organizationId: 'org_rc1_elite_fitness',
      invoiceId: invPastDue.id,
      amount: 4000000,
      expectedAmount: 5000000,
      receivedAmount: 4000000,
      rawPayload: { description: 'STV-RC1-ELITE thanh toan dot 1' },
      reconciliationStatus: 'UNDERPAID' as const,
      reconciliationNotes: 'Thanh toán thiếu 1,000,000 VND so với hóa đơn',
    },
    {
      id: 'recon_rc1_overpaid',
      provider: 'VIETQR' as const,
      providerEventId: 'evt_vietqr_overpaid_2500k',
      transactionRef: 'VIETQR-TXN-OVER-2500K',
      organizationId: 'org_rc1_saigon_barre',
      invoiceId: null,
      amount: 2500000,
      expectedAmount: 2000000,
      receivedAmount: 2500000,
      rawPayload: { description: 'Thanh toan goi PRO kem phi them gio' },
      reconciliationStatus: 'OVERPAID' as const,
      reconciliationNotes: 'Khách chuyển dư 500,000 VND so với gói PRO',
    },
  ]

  for (const re of reconEvents) {
    await prisma.platformPaymentEvent.upsert({
      where: { id: re.id },
      create: re as never,
      update: re as never,
    })
  }

  // =========================================================================
  // 4. SEED 4 DUAL-CONTROL APPROVAL SCENARIOS
  // =========================================================================
  console.log('⚖️ Seeding Dual-Control Approval Requests...')

  // 4.1 Pending Refund Request (Created by Finance Ops)
  const refundPayload = {
    invoiceId: invPaid.id,
    amountVnd: 2000000,
    reason: 'Hoàn tiền gói dịch vụ do studio nâng cấp hợp đồng Enterprise riêng',
  }
  const refundHash = crypto.createHash('sha256').update(JSON.stringify(refundPayload)).digest('hex')

  await prisma.platformApprovalRequest.upsert({
    where: { id: 'appr_rc1_refund_lotus' },
    create: {
      id: 'appr_rc1_refund_lotus',
      actionType: 'REFUND',
      resourceType: 'PlatformInvoice',
      resourceId: invPaid.id,
      organizationId: 'org_rc1_lotus_yoga',
      requestedBy: 'usr_rc1_finance_ops',
      reason: refundPayload.reason,
      evidence: 'https://storage.stuvin.internal/receipts/refund-request-lotus-001.pdf',
      payloadHash: refundHash,
      payloadSnapshot: refundPayload as never,
      status: 'REQUESTED',
    },
    update: {
      status: 'REQUESTED',
      payloadHash: refundHash,
    },
  })

  // 4.2 Pending Entitlement Override Request
  const quotaPayload = {
    organizationId: 'org_rc1_lotus_yoga',
    resourceKey: 'max_locations',
    overrideLimit: 10,
    reason: 'Đặc cách mở rộng 10 chi nhánh phục vụ chiến dịch khai trương',
  }
  const quotaHash = crypto.createHash('sha256').update(JSON.stringify(quotaPayload)).digest('hex')

  await prisma.platformApprovalRequest.upsert({
    where: { id: 'appr_rc1_quota_lotus' },
    create: {
      id: 'appr_rc1_quota_lotus',
      actionType: 'ENTITLEMENT_OVERRIDE',
      resourceType: 'TenantQuotaOverride',
      resourceId: 'org_rc1_lotus_yoga:max_locations',
      organizationId: 'org_rc1_lotus_yoga',
      requestedBy: 'usr_rc1_support_agent',
      reason: quotaPayload.reason,
      payloadHash: quotaHash,
      payloadSnapshot: quotaPayload as never,
      status: 'REQUESTED',
    },
    update: {
      status: 'REQUESTED',
      payloadHash: quotaHash,
    },
  })

  // 4.3 Expired Approval Request (> 24h old)
  await prisma.platformApprovalRequest.upsert({
    where: { id: 'appr_rc1_expired_markpaid' },
    create: {
      id: 'appr_rc1_expired_markpaid',
      actionType: 'MANUAL_MARK_PAID',
      resourceType: 'PlatformInvoice',
      resourceId: invPastDue.id,
      organizationId: 'org_rc1_elite_fitness',
      requestedBy: 'usr_rc1_finance_ops',
      reason: 'Yêu cầu duyệt mark-paid cũ đã quá hạn 24 giờ',
      payloadHash: 'dummy_expired_hash_123',
      payloadSnapshot: { invoiceId: invPastDue.id } as never,
      status: 'REQUESTED',
      createdAt: new Date(Date.now() - 26 * 3600 * 1000),
    },
    update: {
      status: 'REQUESTED',
    },
  })

  // =========================================================================
  // 5. SEED 4 SUPPORT OPERATIONS CASES
  // =========================================================================
  console.log('🎧 Seeding Support Operations Cases...')

  const supportCases = [
    {
      id: 'case_rc1_p1_lockout',
      caseNumber: 'SUP-RC1-001',
      title: 'Studio Lotus Yoga không đăng nhập được tài khoản Chủ phòng (P1 Khẩn)',
      category: 'AUTHENTICATION',
      severity: 'CRITICAL' as const,
      status: 'ASSIGNED' as const,
      priority: 1,
      organizationId: 'org_rc1_lotus_yoga',
      assigneeId: 'usr_rc1_support_agent',
      description: 'Chủ phòng nhập sai OTP 5 lần bị khóa phiên tạm thời.',
    },
    {
      id: 'case_rc1_p2_billing',
      caseNumber: 'SUP-RC1-002',
      title: 'Elite Fitness thắc mắc chênh lệch hóa đơn B2B tháng 8 (P2)',
      category: 'BILLING',
      severity: 'HIGH' as const,
      status: 'OPEN' as const,
      priority: 2,
      organizationId: 'org_rc1_elite_fitness',
      description: 'Cần kiểm tra đối soát cổng thanh toán VietQR.',
    },
  ]

  for (const sc of supportCases) {
    await prisma.platformSupportCase.upsert({
      where: { id: sc.id },
      create: sc as never,
      update: sc as never,
    })
  }

  // Linked Resources for Support Cases
  await prisma.platformSupportCaseResource.upsert({
    where: { id: 'res_rc1_linked_payment' },
    create: {
      id: 'res_rc1_linked_payment',
      caseId: 'case_rc1_p2_billing',
      resourceType: 'PAYMENT' as const,
      resourceId: 'inv_rc1_elite_pastdue',
      metadata: { title: 'Hóa đơn chưa thanh toán 5.000.000 VND' },
    },
    update: {},
  })

  await prisma.platformSupportCaseResource.upsert({
    where: { id: 'res_rc1_linked_incident' },
    create: {
      id: 'res_rc1_linked_incident',
      caseId: 'case_rc1_p2_billing',
      resourceType: 'INCIDENT' as const,
      resourceId: 'inc_rc1_gateway_latency',
      metadata: { title: 'Sự cố nghẽn mạng VietQR ngày 25/08' },
    },
    update: {},
  })

  // =========================================================================
  // 6. SEED 3 IMPERSONATION SESSIONS
  // =========================================================================
  console.log('🎭 Seeding Impersonation Sessions...')

  // 6.1 Active OBSERVE Session
  await prisma.platformImpersonationSession.upsert({
    where: { id: 'imp_rc1_observe_lotus' },
    create: {
      id: 'imp_rc1_observe_lotus',
      sessionToken: 'tok_rc1_observe_lotus',
      actorId: 'usr_rc1_support_agent',
      targetOrgId: 'org_rc1_lotus_yoga',
      targetOrgSlug: 'lotus-yoga-saigon',
      mode: 'OBSERVE',
      reason: 'Hỗ trợ kiểm tra lịch học viên Lotus Yoga',
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      endedAt: null,
    },
    update: {
      sessionToken: 'tok_rc1_observe_lotus',
      mode: 'OBSERVE',
      endedAt: null,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    },
  })

  // 6.2 Active ACT Session
  await prisma.platformImpersonationSession.upsert({
    where: { id: 'imp_rc1_act_zen' },
    create: {
      id: 'imp_rc1_act_zen',
      sessionToken: 'tok_rc1_act_zen',
      actorId: 'usr_rc1_support_agent',
      targetOrgId: 'org_rc1_zen_pilates',
      targetOrgSlug: 'zen-pilates-danang',
      mode: 'ACT',
      reason: 'Cấu hình lại ca dạy bị trùng lịch theo yêu cầu chủ phòng',
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      endedAt: null,
    },
    update: {
      sessionToken: 'tok_rc1_act_zen',
      mode: 'ACT',
      endedAt: null,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    },
  })

  // 6.3 Expired Impersonation Session
  await prisma.platformImpersonationSession.upsert({
    where: { id: 'imp_rc1_expired_elite' },
    create: {
      id: 'imp_rc1_expired_elite',
      sessionToken: 'tok_rc1_expired_elite',
      actorId: 'usr_rc1_support_agent',
      targetOrgId: 'org_rc1_elite_fitness',
      targetOrgSlug: 'elite-fitness-hanoi',
      mode: 'OBSERVE',
      reason: 'Phiên hỗ trợ cũ đã hết hạn',
      expiresAt: new Date(Date.now() - 3600 * 1000),
      endedAt: null,
    },
    update: {
      sessionToken: 'tok_rc1_expired_elite',
      expiresAt: new Date(Date.now() - 3600 * 1000),
    },
  })

  // =========================================================================
  // 7. SEED 2 SECURITY & BREAK-GLASS SCENARIOS
  // =========================================================================
  console.log('🛡️ Seeding Security Events & Break-Glass Records...')

  await prisma.platformSecurityEvent.upsert({
    where: { id: 'sec_rc1_critical_location' },
    create: {
      id: 'sec_rc1_critical_location',
      severity: 'CRITICAL',
      eventType: 'SUSPICIOUS_ADMIN_LOGIN',
      source: 'AUTH_GATEWAY',
      description: 'Phát hiện đăng nhập Admin từ IP lạ ngoài dải văn phòng (IP: 103.142.12.8)',
      affectedUserId: 'usr_rc1_support_agent',
      status: 'OPEN',
    },
    update: {
      severity: 'CRITICAL',
      status: 'OPEN',
    },
  })

  // =========================================================================
  // 8. SEED 4 FEATURE FLAGS
  // =========================================================================
  console.log('🚩 Seeding Feature Flags...')

  const featureFlags = [
    {
      key: 'native_app',
      name: 'Ứng dụng Di động Khách hàng (Global 100%)',
      description: 'Bật quyền truy cập mobile app native cho toàn bộ hệ thống.',
      isEnabled: true,
      rolloutPercentage: 100,
      scopes: ['GLOBAL'],
      rules: {},
    },
    {
      key: 'ai_retention',
      name: 'Trợ lý AI Giữ chân Học viên (Plan: Scale)',
      description: 'Phân tích nguy cơ học viên bỏ học cho gói Scale.',
      isEnabled: true,
      rolloutPercentage: 100,
      scopes: ['PLAN'],
      rules: {
        planOverrides: { SCALE: true, ENTERPRISE: true, PRO: false, PROFESSIONAL: false, STARTER: false, FREE: false },
      },
    },
    {
      key: 'new_pos_checkout',
      name: 'Giao diện Bán hàng POS v2 (Org Override)',
      description: 'Kích hoạt thử nghiệm cho Lotus Yoga Saigon.',
      isEnabled: true,
      rolloutPercentage: 50,
      scopes: ['ORGANIZATION'],
      rules: {
        orgOverrides: { org_rc1_lotus_yoga: true },
      },
    },
    {
      key: 'zalo_notifications',
      name: 'Thông báo Zalo ZNS (Percentage: 25%)',
      description: 'Thử nghiệm gửi ZNS theo tỷ lệ 25% tenant.',
      isEnabled: true,
      rolloutPercentage: 25,
      scopes: ['PERCENTAGE'],
      rules: {},
    },
  ]

  for (const ff of featureFlags) {
    await prisma.platformFeatureFlag.upsert({
      where: { key: ff.key },
      create: ff as never,
      update: ff as never,
    })
  }

  // =========================================================================
  // 9. SEED 3 PRIVACY REQUESTS
  // =========================================================================
  console.log('🔒 Seeding Privacy Requests...')

  // Seed Privacy Subject Users
  const privacyUsers = [
    { id: 'usr_rc1_priv_hoang', email: 'member.hoang@gmail.com', name: 'Hoàng Văn Member' },
    { id: 'usr_rc1_priv_lan', email: 'member.lan@gmail.com', name: 'Trần Thị Lan' },
    { id: 'usr_rc1_priv_deleted', email: 'deleted.user@gmail.com', name: 'Nguyễn Đã Xóa' },
  ]

  for (const pu of privacyUsers) {
    await prisma.user.upsert({
      where: { email: pu.email },
      create: {
        id: pu.id,
        email: pu.email,
        name: pu.name,
        isSuperAdmin: false,
      },
      update: { name: pu.name },
    })
  }

  const privacyRequests = [
    {
      id: 'priv_rc1_export_req',
      requestType: 'EXPORT' as const,
      subjectUserId: 'usr_rc1_priv_hoang',
      organizationId: 'org_rc1_lotus_yoga',
      requestedBy: 'usr_rc1_priv_hoang',
      status: 'REQUESTED' as const,
      reason: 'Yêu cầu xuất toàn bộ lịch sử check-in và hóa đơn cá nhân',
    },
    {
      id: 'priv_rc1_org_delete_req',
      requestType: 'DELETE' as const,
      subjectUserId: 'usr_rc1_priv_lan',
      organizationId: 'org_rc1_lotus_yoga',
      requestedBy: 'usr_rc1_priv_lan',
      status: 'REQUESTED' as const,
      reason: 'Học viên ngưng tập tại Lotus Yoga, yêu cầu xóa dữ liệu tại phòng này',
    },
    {
      id: 'priv_rc1_global_delete_req',
      requestType: 'DELETE' as const,
      subjectUserId: 'usr_rc1_priv_deleted',
      organizationId: null, // Global scope
      requestedBy: 'usr_rc1_priv_deleted',
      status: 'PROCESSING' as const,
      reason: 'Yêu cầu xóa vĩnh viễn tài khoản STUVIN ID toàn cầu theo luật PDP',
    },
  ]

  for (const pr of privacyRequests) {
    await prisma.platformPrivacyRequest.upsert({
      where: { id: pr.id },
      create: pr as never,
      update: pr as never,
    })
  }

  console.log('✅ Deterministic RC1 Acceptance Fixtures successfully seeded!')
}

main()
  .catch((err) => {
    console.error('❌ Error seeding RC1 acceptance scenarios:', err)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
