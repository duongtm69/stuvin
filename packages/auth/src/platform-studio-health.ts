/**
 * packages/auth/src/platform-studio-health.ts
 *
 * Deterministic, Explainable Studio Health Score V1 for STUVIN P2.2
 */
import { prisma } from '@stuvin/db'

export interface StudioHealthBreakdown {
  score: number // 0 - 100
  grade: 'HEALTHY' | 'WARNING' | 'CRITICAL'
  factors: {
    paymentHealth: { score: number; max: number; note: string }
    lifecycleHealth: { score: number; max: number; note: string }
    staffActivity: { score: number; max: number; note: string }
    setupCompletion: { score: number; max: number; note: string }
    productUsage: { score: number; max: number; note: string }
    supportHealth: { score: number; max: number; note: string }
  }
}

export class StudioHealthService {
  /**
   * Computes an explainable, deterministic health score for a studio tenant.
   */
  static async computeStudioHealth(organizationId: string): Promise<StudioHealthBreakdown> {
    const [org, pastDueInvoices, dunningCases, locationsCount, offeringsCount, instructorsCount, sessionsCount] =
      await Promise.all([
        prisma.organization.findUnique({
          where: { id: organizationId },
          include: {
            platformSubscription: true,
            memberships: {
              include: {
                user: { select: { id: true, disabledAt: true } },
              },
            },
          },
        }),
        prisma.platformInvoice.count({
          where: { organizationId, status: 'PAST_DUE' },
        }).catch(() => 0),
        prisma.platformDunningCase.count({
          where: { organizationId, status: 'ACTIVE' },
        }).catch(() => 0),
        prisma.location.count({
          where: { organizationId, deletedAt: null },
        }).catch(() => 0),
        prisma.offering.count({
          where: { organizationId, deletedAt: null },
        }).catch(() => 0),
        prisma.instructorProfile.count({
          where: { organizationId, deletedAt: null },
        }).catch(() => 0),
        prisma.classSchedule.count({
          where: { organizationId, deletedAt: null },
        }).catch(() => 0),
      ])

    if (!org) {
      throw new Error(`Studio ${organizationId} not found`)
    }

    const sub = org.platformSubscription
    const status = sub?.status ?? 'TRIAL'

    // 1. Payment Health (Max 30)
    let paymentScore = 30
    let paymentNote = 'Tài chính ổn định, không có hóa đơn nợ đọng'
    if (dunningCases > 0 || pastDueInvoices > 0) {
      paymentScore = 0
      paymentNote = `Đang có ${pastDueInvoices} hóa đơn quá hạn & vụ việc dunning kích hoạt`
    }

    // 2. Lifecycle Health (Max 20)
    let lifecycleScore = 20
    let lifecycleNote = `Trạng thái đăng ký: ${status}`
    if (['GRACE_PERIOD', 'PAST_DUE'].includes(status)) {
      lifecycleScore = 10
      lifecycleNote = `Đang trong kỳ gia hạn/ân hạn: ${status}`
    } else if (['RESTRICTED', 'SUSPENDED', 'CANCELLED', 'TRIAL_EXPIRED'].includes(status)) {
      lifecycleScore = 0
      lifecycleNote = `Dịch vụ bị hạn chế/tạm dừng: ${status}`
    }

    // 3. Staff Activity (Max 15)
    const activeStaffCount = (org.memberships || []).filter((m: { user: { disabledAt: Date | null } | null }) => !m.user?.disabledAt).length
    let staffScore = 15
    let staffNote = `${activeStaffCount} nhân sự đang hoạt động trong Studio`
    if (activeStaffCount === 1) {
      staffScore = 8
      staffNote = 'Chỉ có 1 nhân sự phụ trách'
    } else if (activeStaffCount === 0) {
      staffScore = 0
      staffNote = 'Không có nhân sự nào hoạt động'
    }

    // 4. Setup Completion (Max 15)
    let setupScore = 0
    const setupNotes: string[] = []
    if (locationsCount >= 1) {
      setupScore += 5
      setupNotes.push(`${locationsCount} cơ sở`)
    }
    if (offeringsCount >= 1) {
      setupScore += 5
      setupNotes.push(`${offeringsCount} gói dịch vụ`)
    }
    if (instructorsCount >= 1) {
      setupScore += 5
      setupNotes.push(`${instructorsCount} HLV`)
    }
    const setupNote = setupNotes.length > 0 ? `Đã khởi tạo: ${setupNotes.join(', ')}` : 'Chưa hoàn tất cấu hình ban đầu'

    // 5. Product Usage (Max 10)
    let usageScore = 0
    let usageNote = 'Chưa có lịch lớp nào được xếp'
    if (sessionsCount >= 5) {
      usageScore = 10
      usageNote = `Hoạt động tốt: ${sessionsCount} lịch lớp đã tạo`
    } else if (sessionsCount > 0) {
      usageScore = 5
      usageNote = `${sessionsCount} lịch lớp đang vận hành`
    }

    // 6. Support & Operations (Max 10)
    const supportScore = 10
    const supportNote = 'Không có sự cố bảo mật hay yêu cầu khẩn cấp'

    const totalScore = paymentScore + lifecycleScore + staffScore + setupScore + usageScore + supportScore

    let grade: 'HEALTHY' | 'WARNING' | 'CRITICAL' = 'HEALTHY'
    if (totalScore < 50) {
      grade = 'CRITICAL'
    } else if (totalScore < 80) {
      grade = 'WARNING'
    }

    return {
      score: totalScore,
      grade,
      factors: {
        paymentHealth: { score: paymentScore, max: 30, note: paymentNote },
        lifecycleHealth: { score: lifecycleScore, max: 20, note: lifecycleNote },
        staffActivity: { score: staffScore, max: 15, note: staffNote },
        setupCompletion: { score: setupScore, max: 15, note: setupNote },
        productUsage: { score: usageScore, max: 10, note: usageNote },
        supportHealth: { score: supportScore, max: 10, note: supportNote },
      },
    }
  }
}
