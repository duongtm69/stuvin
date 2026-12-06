/**
 * apps/web/app/api/customer/growth/recommendations/route.ts
 *
 * STUVIN P1.6 — Personalized Growth, Upsell, and Trial Conversion Recommendations
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma as prisma } from '@stuvin/db'

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', recommendations: [] }, { status: 401 })
    }

    const { searchParams } = new URL(_req.url)
    const reqHeaders = await headers()
    const targetOrgId = searchParams.get('organizationId') || reqHeaders.get('x-organization-id') || undefined

    const userCustomerProfiles = await prisma.customerProfile.findMany({
      where: { userId: session.user.id, deletedAt: null },
      select: { organizationId: true },
    })
    const enrolledOrgIds = Array.from(new Set(userCustomerProfiles.map((p) => p.organizationId)))

    if (targetOrgId && !enrolledOrgIds.includes(targetOrgId)) {
      return Response.json(
        { error: 'Bạn không có quyền truy cập studio này', code: 'STUDIO_ACCESS_DENIED', recommendations: [] },
        { status: 403 },
      )
    }

    const orgId = targetOrgId || enrolledOrgIds[0]
    if (!orgId) {
      return Response.json({ success: true, recommendations: [] })
    }

    const customer = await prisma.customerProfile.findFirst({
      where: {
        organizationId: orgId,
        userId: session.user.id,
        deletedAt: null,
      },
    })

    if (!customer) {
      return Response.json({ success: true, recommendations: [] })
    }

    const recommendations = []

    // 1. Check if user is on Trial
    const trialEnrollment = await prisma.enrollment.findFirst({
      where: { customerProfileId: customer.id, isTrial: true },
    })

    if (trialEnrollment) {
      recommendations.push({
        type: 'TRIAL_CONVERSION',
        title: 'Ưu đãi chuyển đổi hội viên chính thức',
        description: 'Bạn vừa hoàn thành buổi tập thử! Nhận ngay ưu đãi giảm 25% khi đăng ký gói 1 tháng không giới hạn.',
        discountPercent: 25,
        targetPlan: 'Thẻ 1 Tháng Unlimited',
        ctaText: 'Đăng ký ngay (-25%)',
        badge: 'ƯU ĐÃI DÙNG THỬ',
      })
    }

    // 2. Check Pass Utilization for Upsell
    const activePass = await prisma.entitlement.findFirst({
      where: { customerId: customer.id, status: 'ACTIVE', deletedAt: null },
      include: { offering: true },
    })

    if (activePass && activePass.remainingCredits !== null && activePass.remainingCredits <= 3) {
      recommendations.push({
        type: 'UPSELL',
        title: 'Thẻ tập của bạn sắp hết lượt!',
        description: `Bạn chỉ còn ${activePass.remainingCredits} buổi trong gói ${activePass.offering.name}. Gia hạn hoặc nâng cấp ngay để nhận thêm 2 buổi PT 1:1.`,
        targetPlan: 'Gói 20 Buổi Pilates Master',
        ctaText: 'Nâng cấp nhận thêm 2 buổi PT',
        badge: 'GỢI Ý NÂNG CẤP',
      })
    }

    // 3. Referral Recommendation
    recommendations.push({
      type: 'REFERRAL',
      title: 'Mời bạn cùng tập — Nhận ngay 2 buổi miễn phí',
      description: 'Chia sẻ mã giới thiệu cho bạn bè để cùng tập luyện và cả hai đều nhận quà tặng.',
      ctaText: 'Lấy mã giới thiệu',
      badge: 'QUÀ TẶNG BẠN BÈ',
    })

    return Response.json({
      success: true,
      recommendations,
    })
  } catch (err) {
    console.error('[API /api/customer/growth/recommendations] Error:', err)
    return Response.json({ error: 'Internal server error', recommendations: [] }, { status: 500 })
  }
}
