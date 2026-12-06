/**
 * seed-p2-4-acceptance.ts — Deterministic acceptance scenarios for P2.4 Production Control Plane.
 * Can be run repeatedly (idempotent upserts / clean resets).
 */
import { PrismaClient } from './index'
import crypto from 'crypto'

const prisma = new PrismaClient()

async function main() {
  console.log('🚀 Seeding P2.4 Production Control Plane Acceptance Scenarios...')

  // 1. Get or pick an active super admin user and organization
  const superAdmin = await prisma.user.findFirst({
    where: { isSuperAdmin: true },
  })

  if (!superAdmin) {
    console.error('❌ Super Admin user not found. Please run seed-platform-rbac first.')
    return
  }

  const sampleOrg = await prisma.organization.findFirst()

  // 2. Seed Canonical Multi-Scope Feature Flags
  console.log('📦 Seeding Platform Feature Flags...')
  const flags = [
    {
      key: 'native_app',
      name: 'Ứng dụng Di động Khách hàng (iOS & Android)',
      description: 'Bật quyền truy cập và liên kết tài khoản cho ứng dụng mobile native.',
      isEnabled: true,
      rolloutPercentage: 100,
      scopes: ['GLOBAL', 'PLAN', 'ORGANIZATION'],
      rules: {
        planOverrides: { SCALE: true, ENTERPRISE: true, PRO: true, PROFESSIONAL: true, STARTER: true, FREE: false },
      },
    },
    {
      key: 'ai_retention',
      name: 'Trợ lý AI Giữ chân Học viên (Churn Prevention)',
      description: 'Phân tích nguy cơ học viên bỏ học và đề xuất can thiệp tự động.',
      isEnabled: false,
      rolloutPercentage: 25,
      scopes: ['GLOBAL', 'PLAN', 'PERCENTAGE'],
      rules: {
        planOverrides: { SCALE: true, ENTERPRISE: true, PRO: false, PROFESSIONAL: false },
      },
    },
    {
      key: 'new_pos_checkout',
      name: 'Giao diện Bán hàng POS v2 (Quick Pay)',
      description: 'Giao diện POS tối ưu thao tác nhanh tại quầy lễ tân.',
      isEnabled: true,
      rolloutPercentage: 50,
      scopes: ['GLOBAL', 'ORGANIZATION', 'PERCENTAGE'],
      rules: {},
    },
    {
      key: 'zalo_notifications',
      name: 'Thông báo Zalo ZNS (Omnichannel)',
      description: 'Gửi xác nhận đặt lịch và nhắc hẹn qua Zalo thay vì SMS.',
      isEnabled: false,
      rolloutPercentage: 0,
      scopes: ['GLOBAL', 'COUNTRY'],
      rules: {
        countryOverrides: { VN: true },
      },
    },
    {
      key: 'finance_reconciliation_v2',
      name: 'Động cơ Đối soát Tài chính Tự động v2',
      description: 'Đối soát 10 trạng thái và phân tách phí giao dịch cổng thanh toán.',
      isEnabled: true,
      rolloutPercentage: 100,
      scopes: ['GLOBAL'],
      rules: {},
    },
  ]

  for (const f of flags) {
    await prisma.platformFeatureFlag.upsert({
      where: { key: f.key },
      create: f as never,
      update: {
        name: f.name,
        description: f.description,
        isEnabled: f.isEnabled,
        rolloutPercentage: f.rolloutPercentage,
        scopes: f.scopes,
        rules: f.rules as never,
      },
    })
  }

  // 3. Seed Runtime Configuration & Masked Secrets
  console.log('⚙️ Seeding Runtime Configurations...')
  const configs = [
    {
      key: 'system.maintenance_mode',
      category: 'MAINTENANCE',
      value: { enabled: false, message: 'Hệ thống hoạt động bình thường' },
      isSecret: false,
      description: 'Chế độ bảo trì hệ thống toàn cục',
    },
    {
      key: 'rate_limit.customer_api_per_minute',
      category: 'LIMITS',
      value: 120,
      isSecret: false,
      description: 'Giới hạn tần suất gọi API từ ứng dụng khách hàng (req/min)',
    },
    {
      key: 'rate_limit.admin_api_per_minute',
      category: 'LIMITS',
      value: 300,
      isSecret: false,
      description: 'Giới hạn tần suất gọi API từ Admin Console (req/min)',
    },
    {
      key: 'providers.sepay.webhook_secret',
      category: 'PROVIDERS',
      value: { configured: true, maskedSuffix: '****-7890' },
      isSecret: true,
      maskedSuffix: '****-7890',
      description: 'Mã bí mật xác thực webhook từ cổng thanh toán SePay',
    },
    {
      key: 'providers.stripe.webhook_secret',
      category: 'PROVIDERS',
      value: { configured: true, maskedSuffix: '****-4321' },
      isSecret: true,
      maskedSuffix: '****-4321',
      description: 'Khóa chữ ký webhook Stripe Live Endpoint',
    },
  ]

  for (const c of configs) {
    await prisma.platformRuntimeConfig.upsert({
      where: { key: c.key },
      create: {
        ...c,
        value: c.value as never,
        updatedBy: superAdmin.id,
      },
      update: {
        category: c.category,
        value: c.value as never,
        isSecret: c.isSecret,
        maskedSuffix: c.maskedSuffix ?? null,
        description: c.description,
        updatedBy: superAdmin.id,
      },
    })
  }

  // 4. Seed Support Case Scenario
  console.log('🎧 Seeding Support Case Scenario...')
  const caseNumber = 'CASE-2026-0001'
  const existingCase = await prisma.platformSupportCase.findUnique({
    where: { caseNumber },
  })

  if (!existingCase) {
    const newCase = await prisma.platformSupportCase.create({
      data: {
        caseNumber,
        title: 'Studio Yoga Life: Webhook thanh toán VietQR chậm hơn 5 phút',
        description:
          'Khách hàng quét mã VietQR thành công lúc 14:02 nhưng đến 14:08 hệ thống Studio mới nhận được xác nhận thanh toán. Yêu cầu kiểm tra log queue và ngân hàng.',
        category: 'BILLING',
        severity: 'HIGH',
        priority: 2,
        organizationId: sampleOrg?.id ?? null,
        userId: superAdmin.id,
        assigneeId: superAdmin.id,
        status: 'ASSIGNED',
        timeline: {
          create: [
            {
              actorId: superAdmin.id,
              eventType: 'STATUS_CHANGE',
              payload: { status: 'OPEN', note: 'Tiếp nhận yêu cầu từ cổng hỗ trợ Studio' },
            },
            {
              actorId: superAdmin.id,
              eventType: 'ASSIGNMENT',
              payload: { assigneeId: superAdmin.id, note: 'Gán cho nhóm On-Call Platform Finance' },
            },
          ],
        },
        notes: {
          create: [
            {
              authorId: superAdmin.id,
              content:
                'Đã kiểm tra log SePay: webhook gửi đúng giờ nhưng Redis queue worker tại cụm worker-2 bị nghẽn trong 4 phút do batch job đồng bộ báo cáo.',
              isInternal: true,
            },
          ],
        },
      },
    })

    if (sampleOrg) {
      await prisma.platformSupportCaseResource.create({
        data: {
          caseId: newCase.id,
          resourceType: 'ORGANIZATION',
          resourceId: sampleOrg.id,
          metadata: { orgName: sampleOrg.name },
        },
      })
    }
  }

  // 5. Seed Dual Control Approval Request Scenario
  console.log('⚖️ Seeding Dual Control Approval Scenario...')
  const approvalReason = 'Hoàn tiền hóa đơn B2B do sự cố cổng thanh toán ghi nhận 2 lần (Double Charge)'
  const approvalPayload = {
    invoiceId: 'inv_acceptance_sample',
    amount: 1490000,
    currency: 'VND',
    reason: approvalReason,
    studioName: sampleOrg?.name ?? 'Studio Mẫu',
  }
  const payloadHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(approvalPayload))
    .digest('hex')

  const existingApproval = await prisma.platformApprovalRequest.findFirst({
    where: { payloadHash },
  })

  if (!existingApproval) {
    await prisma.platformApprovalRequest.create({
      data: {
        actionType: 'REFUND',
        resourceType: 'PlatformInvoice',
        resourceId: 'inv_acceptance_sample',
        organizationId: sampleOrg?.id ?? null,
        requestedBy: superAdmin.id,
        reason: approvalReason,
        evidence: 'https://storage.stuvin.vn/evidence/bank_statement_duplicate_tx.pdf',
        payloadHash,
        payloadSnapshot: approvalPayload as never,
        status: 'REQUESTED',
      },
    })
  }

  // 6. Seed Security Event Scenario
  console.log('🛡️ Seeding Security Operations Event Scenario...')
  await prisma.platformSecurityEvent.create({
    data: {
      severity: 'HIGH',
      eventType: 'WEBHOOK_SIGNATURE_FAILURE',
      source: 'GATEWAY_WEBHOOK_INGRESS',
      description: 'Phát hiện 12 yêu cầu webhook gửi tới /api/webhooks/sepay với chữ ký HMAC không hợp lệ từ dải IP lạ.',
      affectedOrgId: sampleOrg?.id ?? null,
      ipAddress: '113.161.72.19',
      userAgent: 'curl/7.88.1',
      status: 'OPEN',
      metadata: { failedAttempts: 12, windowSeconds: 60 },
    },
  })

  // 7. Seed Privacy Request Scenario
  console.log('🔒 Seeding Privacy Operations Scenario...')
  await prisma.platformPrivacyRequest.create({
    data: {
      requestType: 'EXPORT',
      subjectUserId: superAdmin.id,
      organizationId: sampleOrg?.id ?? null,
      requestedBy: superAdmin.id,
      reason: 'Yêu cầu trích xuất toàn bộ dữ liệu cá nhân theo quy định bảo vệ dữ liệu PDP',
      status: 'REQUESTED',
    },
  })

  console.log('✅ P2.4 Production Control Plane Acceptance Scenarios seeded cleanly!')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
