import { prisma } from './index'

export const PLATFORM_PERMISSIONS = [
  // Organization
  { key: 'organization.read', name: 'Xem thông tin Studio', category: 'ORGANIZATION', description: 'Xem danh sách và chi tiết các studio' },
  { key: 'organization.create', name: 'Tạo Studio', category: 'ORGANIZATION', description: 'Tạo tổ chức studio mới' },
  { key: 'organization.update', name: 'Cập nhật Studio', category: 'ORGANIZATION', description: 'Chỉnh sửa thông tin, cấu hình studio' },
  { key: 'organization.suspend', name: 'Tạm dừng Studio', category: 'ORGANIZATION', description: 'Tạm dừng quyền truy cập của studio' },
  { key: 'organization.restore', name: 'Khôi phục Studio', category: 'ORGANIZATION', description: 'Khôi phục hoạt động studio đã tạm dừng' },
  { key: 'organization.delete', name: 'Xóa Studio', category: 'ORGANIZATION', description: 'Xóa vĩnh viễn dữ liệu studio' },
  { key: 'organization.export', name: 'Xuất dữ liệu Studio', category: 'ORGANIZATION', description: 'Tải về bản sao lưu dữ liệu studio' },

  // Users & Sessions
  { key: 'user.read', name: 'Xem người dùng', category: 'USER', description: 'Xem danh sách tài khoản người dùng' },
  { key: 'user.update', name: 'Cập nhật người dùng', category: 'USER', description: 'Chỉnh sửa hồ sơ người dùng' },
  { key: 'user.disable', name: 'Khóa tài khoản', category: 'USER', description: 'Khóa tài khoản người dùng' },
  { key: 'user.enable', name: 'Mở khóa tài khoản', category: 'USER', description: 'Mở khóa tài khoản người dùng' },
  { key: 'user.password_reset', name: 'Đặt lại mật khẩu', category: 'USER', description: 'Gửi liên kết đặt lại mật khẩu' },
  { key: 'user.2fa.reset', name: 'Reset 2FA', category: 'USER', description: 'Xóa cấu hình 2FA để hỗ trợ người dùng' },
  { key: 'session.revoke', name: 'Thu hồi phiên đăng nhập', category: 'USER', description: 'Đăng xuất tài khoản khỏi thiết bị' },

  // Impersonation
  { key: 'impersonation.start', name: 'Bắt đầu Impersonate', category: 'IMPERSONATION', description: 'Truy cập Studio với tư cách quản trị viên' },
  { key: 'impersonation.audit', name: 'Xem lịch sử Impersonate', category: 'IMPERSONATION', description: 'Xem nhật ký các phiên impersonate' },

  // Plans & Features
  { key: 'plan.read', name: 'Xem gói dịch vụ', category: 'PLAN', description: 'Xem bảng giá và hạn mức gói' },
  { key: 'plan.update', name: 'Cập nhật gói dịch vụ', category: 'PLAN', description: 'Chỉnh sửa cấu hình gói' },
  { key: 'plan.quota.update', name: 'Điều chỉnh hạn mức Quota', category: 'PLAN', description: 'Tăng giảm hạn mức tài nguyên' },
  { key: 'feature.read', name: 'Xem Feature Flags', category: 'FEATURE', description: 'Xem danh sách cờ tính năng' },
  { key: 'feature.override', name: 'Gán Feature Flag', category: 'FEATURE', description: 'Bật tắt tính năng theo tenant' },

  // Billing
  { key: 'billing.read', name: 'Xem hóa đơn & doanh thu', category: 'BILLING', description: 'Xem danh sách hóa đơn B2B' },
  { key: 'billing.invoice.create', name: 'Tạo hóa đơn B2B', category: 'BILLING', description: 'Phát hành hóa đơn mới' },
  { key: 'billing.invoice.void', name: 'Hủy hóa đơn', category: 'BILLING', description: 'Hủy bỏ hóa đơn chưa thanh toán' },
  { key: 'billing.mark_paid', name: 'Duyệt thanh toán thủ công', category: 'BILLING', description: 'Xác nhận thu tiền với bằng chứng' },
  { key: 'billing.refund', name: 'Hoàn tiền B2B', category: 'BILLING', description: 'Thực hiện hoàn tiền hóa đơn' },
  { key: 'billing.subscription.change', name: 'Đổi gói đăng ký SaaS', category: 'BILLING', description: 'Nâng/hạ gói dịch vụ Studio' },

  // Operations
  { key: 'operations.read', name: 'Xem hệ thống vận hành', category: 'OPERATIONS', description: 'Xem trạng thái hàng đợi và worker' },
  { key: 'operations.job.retry', name: 'Thử lại tác vụ lỗi', category: 'OPERATIONS', description: 'Chạy lại job trong hàng đợi lỗi' },
  { key: 'operations.webhook.replay', name: 'Gửi lại Webhook', category: 'OPERATIONS', description: 'Replay webhook dispatch' },

  // Security & Settings
  { key: 'security.read', name: 'Xem sự kiện bảo mật', category: 'SECURITY', description: 'Xem nhật ký bảo mật' },
  { key: 'security.role.manage', name: 'Quản lý vai trò Admin', category: 'SECURITY', description: 'Phân quyền và quản lý Platform Roles' },
  { key: 'security.2fa.manage', name: 'Quản lý chính sách 2FA', category: 'SECURITY', description: 'Bật tắt 2FA bắt buộc' },
  { key: 'audit.read', name: 'Xem Admin Audit Log', category: 'SECURITY', description: 'Xem nhật ký can thiệp hệ thống' },
  { key: 'platform.setting.read', name: 'Xem cài đặt nền tảng', category: 'SETTINGS', description: 'Xem cấu hình hệ thống' },
  { key: 'platform.setting.write', name: 'Chỉnh sửa cài đặt nền tảng', category: 'SETTINGS', description: 'Cập nhật cấu hình hệ thống' },

  // P2.4 Support Operations
  { key: 'support.read', name: 'Xem Support Cases', category: 'SUPPORT', description: 'Xem danh sách và chi tiết các yêu cầu hỗ trợ' },
  { key: 'support.manage', name: 'Quản lý Support Cases', category: 'SUPPORT', description: 'Tạo, gán, xử lý và đóng yêu cầu hỗ trợ' },

  // P2.4 Impersonation Modes
  { key: 'impersonation.observe', name: 'Impersonate Chỉ Đọc (Observe)', category: 'IMPERSONATION', description: 'Truy cập studio ở chế độ quan sát, không thực hiện mutation' },
  { key: 'impersonation.act', name: 'Impersonate Thao Tác (Act)', category: 'IMPERSONATION', description: 'Truy cập studio ở chế độ can thiệp thao tác có kiểm soát' },

  // P2.4 Billing & Approvals
  { key: 'billing.adjust', name: 'Điều chỉnh hóa đơn & số dư', category: 'BILLING', description: 'Điều chỉnh giá trị hóa đơn hoặc số dư Studio' },
  { key: 'billing.approve', name: 'Phê duyệt tài chính B2B', category: 'BILLING', description: 'Phê duyệt hoàn tiền hoặc thanh toán vượt ngưỡng' },
  { key: 'approval.request', name: 'Yêu cầu phê duyệt', category: 'GOVERNANCE', description: 'Tạo yêu cầu kiểm soát kép cho hành động rủi ro' },
  { key: 'approval.approve', name: 'Phê duyệt kiểm soát kép (Dual Control)', category: 'GOVERNANCE', description: 'Duyệt hoặc từ chối yêu cầu phê duyệt của người khác' },

  // P2.4 Security & Privacy
  { key: 'security.respond', name: 'Phản hồi sự kiện bảo mật', category: 'SECURITY', description: 'Hạ mức nguy cơ hoặc thu hồi phiên khi có sự cố' },
  { key: 'security.manage', name: 'Quản lý chính sách bảo mật', category: 'SECURITY', description: 'Cấu hình ngưỡng bảo mật và can thiệp break-glass' },
  { key: 'privacy.read', name: 'Xem yêu cầu dữ liệu riêng tư', category: 'PRIVACY', description: 'Xem yêu cầu xuất/xóa dữ liệu GDPR/PDP' },
  { key: 'privacy.manage', name: 'Xử lý yêu cầu dữ liệu riêng tư', category: 'PRIVACY', description: 'Thực thi xuất hoặc ẩn danh hóa dữ liệu người dùng' },

  // P2.4 Feature Flags & Config
  { key: 'feature_flags.read', name: 'Xem Feature Flags toàn hệ thống', category: 'FEATURE', description: 'Xem danh sách và giải quyết cờ tính năng' },
  { key: 'feature_flags.manage', name: 'Quản lý Feature Flags', category: 'FEATURE', description: 'Cấu hình phạm vi rollout và ghi đè cờ tính năng' },
  { key: 'config.read', name: 'Xem cấu hình runtime', category: 'SETTINGS', description: 'Xem các tham số runtime hệ thống' },
  { key: 'config.manage', name: 'Quản lý cấu hình runtime', category: 'SETTINGS', description: 'Chỉnh sửa tham số runtime và xoay vòng bí mật' },
  { key: 'operations.execute', name: 'Thực thi lệnh vận hành', category: 'OPERATIONS', description: 'Chạy tác vụ bảo trì, đồng bộ và can thiệp vận hành' },
]

export const ROLE_PRESETS = [
  {
    name: 'SUPER_ADMIN',
    description: 'Toàn quyền quản trị cao nhất trên nền tảng STUVIN',
    isSystem: true,
    permissionKeys: PLATFORM_PERMISSIONS.map((p) => p.key),
  },
  {
    name: 'PLATFORM_ADMIN',
    description: 'Quản trị viên vận hành nền tảng toàn diện',
    isSystem: true,
    permissionKeys: PLATFORM_PERMISSIONS.filter(
      (p) => !['security.role.manage', 'organization.delete'].includes(p.key),
    ).map((p) => p.key),
  },
  {
    name: 'OPERATIONS_ADMIN',
    description: 'Kỹ sư vận hành hệ thống, hàng đợi và webhook',
    isSystem: true,
    permissionKeys: [
      'organization.read',
      'operations.read',
      'operations.job.retry',
      'operations.webhook.replay',
      'operations.execute',
      'config.read',
      'config.manage',
      'audit.read',
      'security.read',
    ],
  },
  {
    name: 'SUPPORT_ADMIN',
    description: 'Hỗ trợ khách hàng, tài khoản và impersonation có kiểm soát',
    isSystem: true,
    permissionKeys: [
      'organization.read',
      'organization.update',
      'user.read',
      'user.password_reset',
      'user.2fa.reset',
      'session.revoke',
      'impersonation.start',
      'impersonation.observe',
      'impersonation.act',
      'impersonation.audit',
      'support.read',
      'support.manage',
      'approval.request',
      'audit.read',
    ],
  },
  {
    name: 'CUSTOMER_SUCCESS',
    description: 'Chăm sóc khách hàng và theo dõi sức khỏe Studio',
    isSystem: true,
    permissionKeys: [
      'organization.read',
      'organization.update',
      'user.read',
      'feature.read',
      'support.read',
      'audit.read',
    ],
  },
  {
    name: 'BILLING_ADMIN',
    description: 'Quản lý thu phí, hóa đơn B2B và thanh toán thủ công',
    isSystem: true,
    permissionKeys: [
      'organization.read',
      'billing.read',
      'billing.invoice.create',
      'billing.mark_paid',
      'billing.subscription.change',
      'billing.adjust',
      'approval.request',
      'audit.read',
    ],
  },
  {
    name: 'FINANCE_ADMIN',
    description: 'Giám đốc tài chính & đối soát doanh thu nền tảng',
    isSystem: true,
    permissionKeys: [
      'organization.read',
      'organization.export',
      'billing.read',
      'billing.invoice.create',
      'billing.invoice.void',
      'billing.mark_paid',
      'billing.refund',
      'billing.subscription.change',
      'billing.adjust',
      'billing.approve',
      'approval.request',
      'approval.approve',
      'audit.read',
      'platform.setting.read',
    ],
  },
  {
    name: 'SECURITY_ADMIN',
    description: 'Kiểm toán bảo mật, 2FA và rà soát phiên truy cập',
    isSystem: true,
    permissionKeys: [
      'security.read',
      'security.2fa.manage',
      'security.role.manage',
      'security.respond',
      'security.manage',
      'privacy.read',
      'privacy.manage',
      'approval.approve',
      'audit.read',
      'user.read',
      'user.disable',
      'user.enable',
      'session.revoke',
      'impersonation.audit',
    ],
  },
  {
    name: 'PRODUCT_ADMIN',
    description: 'Quản lý tính năng, gói dịch vụ và quota tài nguyên',
    isSystem: true,
    permissionKeys: [
      'organization.read',
      'plan.read',
      'plan.update',
      'plan.quota.update',
      'feature.read',
      'feature.override',
      'feature_flags.read',
      'feature_flags.manage',
      'audit.read',
    ],
  },
  {
    name: 'DEVELOPER_ADMIN',
    description: 'Quản lý tích hợp API và kiểm thử webhook',
    isSystem: true,
    permissionKeys: [
      'operations.read',
      'operations.webhook.replay',
      'feature.read',
      'feature_flags.read',
      'platform.setting.read',
      'config.read',
    ],
  },
  {
    name: 'AUDITOR',
    description: 'Kiểm toán viên độc lập (Chỉ đọc toàn bộ)',
    isSystem: true,
    permissionKeys: [
      'organization.read',
      'user.read',
      'billing.read',
      'support.read',
      'privacy.read',
      'feature_flags.read',
      'config.read',
      'audit.read',
      'security.read',
    ],
  },
  {
    name: 'READ_ONLY',
    description: 'Người xem cơ bản',
    isSystem: true,
    permissionKeys: ['organization.read', 'user.read', 'plan.read', 'billing.read'],
  },
]

export async function seedPlatformRbac() {
  console.log('Seeding Platform RBAC Permissions...')

  // 1. Seed Permissions
  for (const perm of PLATFORM_PERMISSIONS) {
    await prisma.platformPermission.upsert({
      where: { key: perm.key },
      create: perm,
      update: {
        name: perm.name,
        category: perm.category,
        description: perm.description,
      },
    })
  }

  // 2. Seed Roles & RolePermissions
  console.log('Seeding Platform Roles & RolePermissions...')
  for (const roleDef of ROLE_PRESETS) {
    const role = await prisma.platformRole.upsert({
      where: { name: roleDef.name },
      create: {
        name: roleDef.name,
        description: roleDef.description,
        isSystem: roleDef.isSystem,
      },
      update: {
        description: roleDef.description,
        isSystem: roleDef.isSystem,
      },
    })

    // Get permission IDs
    const permissions = await prisma.platformPermission.findMany({
      where: { key: { in: roleDef.permissionKeys } },
      select: { id: true },
    })

    for (const perm of permissions) {
      await prisma.platformRolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: role.id,
            permissionId: perm.id,
          },
        },
        create: {
          roleId: role.id,
          permissionId: perm.id,
        },
        update: {},
      })
    }
  }

  // 3. Deterministic Backfill: Assign SUPER_ADMIN role to all existing SuperAdmin users
  console.log('Backfilling existing isSuperAdmin users with SUPER_ADMIN role...')
  const superAdminRole = await prisma.platformRole.findUnique({
    where: { name: 'SUPER_ADMIN' },
  })

  if (superAdminRole) {
    const existingSuperAdmins = await prisma.user.findMany({
      where: { isSuperAdmin: true },
      select: { id: true, email: true },
    })

    for (const adminUser of existingSuperAdmins) {
      await prisma.platformRoleAssignment.upsert({
        where: {
          userId_roleId: {
            userId: adminUser.id,
            roleId: superAdminRole.id,
          },
        },
        create: {
          userId: adminUser.id,
          roleId: superAdminRole.id,
          assignedBy: 'system-migration',
        },
        update: {},
      })
      console.log(`  Assigned SUPER_ADMIN role to ${adminUser.email}`)
    }
  }

  console.log('✅ Platform RBAC Seed & Backfill completed successfully!')
}

if (process.argv[1]?.includes('seed-platform-rbac')) {
  seedPlatformRbac().catch(console.error).finally(() => prisma.$disconnect())
}
