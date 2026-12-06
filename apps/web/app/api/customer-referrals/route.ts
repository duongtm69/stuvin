import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth, requirePermission, ForbiddenError } from '@stuvin/auth'
import { Prisma, platformPrisma } from '@stuvin/db'
import { getTenantContext } from '@/lib/tenant'

export const dynamic = 'force-dynamic'

export interface CustomerReferralsPlan {
  enabled: boolean
  referrerRewardType: 'MONEY_CREDIT' | 'CLASS_CREDIT'
  referrerRewardAmount: number
  refereeRewardType: 'MONEY_CREDIT' | 'CLASS_CREDIT'
  refereeRewardAmount: number
  qualifyCondition: 'FIRST_CLASS_ATTENDED' | 'FIRST_PURCHASE'
  autoDeductRenewal: boolean
  nurtureSequenceEnabled: boolean
}

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const headersList = await headers()
    const session = await auth.api.getSession({ headers: headersList })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const tenant = await getTenantContext()
    if (!tenant) {
      return NextResponse.json({ error: 'Tenant context required' }, { status: 404 })
    }

    const organizationId = tenant.organizationId

    // Verify user is a member of this studio
    const membership = await platformPrisma.membership.findFirst({
      where: { userId: session.user.id, organizationId, deletedAt: null },
      select: { id: true },
    })

    if (!membership) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    // 1. Host Referral Plan (STUVIN Standard: Money Credits vs Class Credits, No Loyalty Points)
    const org = await platformPrisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true, currency: true },
    })

    const orgSettings = (org?.settings as Record<string, any>) || {}
    const rawPlan = orgSettings.customerReferrals || {}
    const currency = org?.currency || 'VND'

    const plan: CustomerReferralsPlan = {
      enabled: rawPlan.enabled !== false,
      referrerRewardType: rawPlan.referrerRewardType === 'CLASS_CREDIT' ? 'CLASS_CREDIT' : 'MONEY_CREDIT',
      referrerRewardAmount: Number(rawPlan.referrerRewardAmount) > 0 ? Number(rawPlan.referrerRewardAmount) : (rawPlan.referrerRewardType === 'CLASS_CREDIT' ? 1 : 100000),
      refereeRewardType: rawPlan.refereeRewardType === 'CLASS_CREDIT' ? 'CLASS_CREDIT' : 'MONEY_CREDIT',
      refereeRewardAmount: Number(rawPlan.refereeRewardAmount) > 0 ? Number(rawPlan.refereeRewardAmount) : (rawPlan.refereeRewardType === 'CLASS_CREDIT' ? 1 : 100000),
      qualifyCondition: rawPlan.qualifyCondition === 'FIRST_PURCHASE' ? 'FIRST_PURCHASE' : 'FIRST_CLASS_ATTENDED',
      autoDeductRenewal: rawPlan.autoDeductRenewal !== false,
      nurtureSequenceEnabled: rawPlan.nurtureSequenceEnabled !== false,
    }

    // Format human-readable descriptions
    const referrerRewardFormatted = plan.referrerRewardType === 'MONEY_CREDIT'
      ? `${plan.referrerRewardAmount.toLocaleString('vi-VN')} ₫ credit`
      : `${plan.referrerRewardAmount} buổi tập`

    const refereeRewardFormatted = plan.refereeRewardType === 'MONEY_CREDIT'
      ? `${plan.refereeRewardAmount.toLocaleString('vi-VN')} ₫ credit`
      : `${plan.refereeRewardAmount} buổi trải nghiệm miễn phí`

    const description = `Tặng ${refereeRewardFormatted} cho bạn mới khi đăng ký. Người giới thiệu nhận ngay ${referrerRewardFormatted} khi bạn bè ${plan.qualifyCondition === 'FIRST_PURCHASE' ? 'mua gói tập đầu tiên' : 'hoàn thành buổi tập đầu tiên'}.`

    // 2. Fetch all customer referral codes for this host
    const referralCodes = await platformPrisma.referralCode.findMany({
      where: { organizationId, deletedAt: null },
      orderBy: { totalUses: 'desc' },
    })

    const customerIds = Array.from(new Set(referralCodes.map((c) => c.customerId)))
    const customers = customerIds.length > 0
      ? await platformPrisma.customerProfile.findMany({
          where: { id: { in: customerIds }, organizationId },
          select: { id: true, fullName: true, email: true, phone: true, avatarUrl: true },
        })
      : []
    const customerMap = new Map(customers.map((c) => [c.id, c]))

    const memberReferrers = referralCodes.map((c) => {
      const cust = customerMap.get(c.customerId)
      const earnedAmount = c.totalUses * plan.referrerRewardAmount
      const earnedRewardFormatted = plan.referrerRewardType === 'MONEY_CREDIT'
        ? `${earnedAmount.toLocaleString('vi-VN')} ₫`
        : `${c.totalUses * plan.referrerRewardAmount} buổi`

      return {
        id: c.id,
        code: c.code,
        customerId: c.customerId,
        memberName: cust?.fullName || 'Hội viên',
        memberEmail: cust?.email || 'N/A',
        memberPhone: cust?.phone || 'N/A',
        memberAvatar: cust?.avatarUrl || null,
        totalUses: c.totalUses,
        status: c.status,
        earnedRewardFormatted,
        createdAt: c.createdAt.toISOString(),
      }
    })

    // 3. Fetch all referral events (actual customer-to-customer referrals)
    const referralEvents = await platformPrisma.referralEvent.findMany({
      where: { organizationId },
      include: {
        referralCode: true,
      },
      orderBy: { createdAt: 'desc' },
    })

    const allPartyIds = Array.from(
      new Set([
        ...referralEvents.map((e) => e.referrerId),
        ...referralEvents.map((e) => e.refereeId),
      ]),
    )

    const allParties = allPartyIds.length > 0
      ? await platformPrisma.customerProfile.findMany({
          where: { id: { in: allPartyIds }, organizationId },
          select: { id: true, fullName: true, email: true, phone: true, avatarUrl: true },
        })
      : []
    const partyMap = new Map(allParties.map((p) => [p.id, p]))

    const eventsList = referralEvents.map((e) => {
      const referrer = partyMap.get(e.referrerId)
      const referee = partyMap.get(e.refereeId)
      return {
        id: e.id,
        code: e.referralCode?.code || 'N/A',
        referrerName: referrer?.fullName || 'Hội viên giới thiệu',
        referrerEmail: referrer?.email || 'N/A',
        referrerAvatar: referrer?.avatarUrl || null,
        refereeName: referee?.fullName || 'Người bạn mới',
        refereeEmail: referee?.email || 'N/A',
        refereePhone: referee?.phone || 'N/A',
        status: e.status, // PENDING, QUALIFIED, REWARDED, EXPIRED, CANCELLED
        rewardFormatted: `+${referrerRewardFormatted}`,
        qualifiedAt: e.qualifiedAt ? e.qualifiedAt.toISOString() : null,
        rewardGrantedAt: e.rewardGrantedAt ? e.rewardGrantedAt.toISOString() : null,
        createdAt: e.createdAt.toISOString(),
      }
    })

    // 4. Construct canonical host events and portal links
    const reqHost = req.headers.get('host') || 'localhost:4000'
    const protocol = req.headers.get('x-forwarded-proto') || 'http'
    const isLocal = reqHost.includes('localhost')
    const portSuffix = reqHost.includes(':') ? `:${reqHost.split(':')[1]}` : ''

    const hostOrigin = isLocal
      ? `${protocol}://${tenant.slug}.localhost${portSuffix || ':4000'}`
      : `${protocol}://${tenant.slug}.${process.env.NEXT_PUBLIC_APP_DOMAIN || 'stuvin.com'}`

    const eventsUrl = `${hostOrigin}/schedule`
    const portalReferralUrl = `${hostOrigin}/customer/referral`

    const qualifiedCount = eventsList.filter((e) => e.status === 'REWARD_GRANTED' || e.rewardGrantedAt !== null).length
    const totalRewardValueIssued = qualifiedCount * plan.referrerRewardAmount

    const stats = {
      totalCodes: memberReferrers.length,
      totalFriendsReferred: eventsList.length,
      qualifiedReferrals: qualifiedCount,
      rewardsGranted: qualifiedCount,
      totalRewardValueIssued,
      rewardFormatted: plan.referrerRewardType === 'MONEY_CREDIT'
        ? `${totalRewardValueIssued.toLocaleString('vi-VN')} ₫`
        : `${totalRewardValueIssued} buổi tập`,
    }

    return NextResponse.json({
      success: true,
      data: {
        organization: {
          id: organizationId,
          name: tenant.name,
          slug: tenant.slug,
          currency,
        },
        plan: {
          ...plan,
          referrerRewardFormatted,
          refereeRewardFormatted,
          description,
        },
        urls: {
          eventsUrl,
          portalReferralUrl,
        },
        stats,
        events: eventsList,
        memberReferrers,
      },
    })
  } catch (err) {
    console.error('[API /api/customer-referrals GET] Error:', err)
    return NextResponse.json({ error: 'Không thể tải dữ liệu giới thiệu khách hàng.' }, { status: 500 })
  }
}

export async function PUT(req: NextRequest): Promise<Response> {
  try {
    const headersList = await headers()
    const session = await auth.api.getSession({ headers: headersList })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const tenant = await getTenantContext()
    if (!tenant) {
      return NextResponse.json({ error: 'Tenant context required' }, { status: 404 })
    }

    const organizationId = tenant.organizationId

    const membership = await platformPrisma.membership.findFirst({
      where: { userId: session.user.id, organizationId, deletedAt: null },
      select: { id: true },
    })
    if (!membership) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    try {
      await requirePermission(session.user.id, organizationId, 'marketing.manage')
    } catch (permErr) {
      if (permErr instanceof ForbiddenError) {
        return NextResponse.json({ error: permErr.message }, { status: 403 })
      }
      throw permErr
    }

    const body = await req.json()

    const org = await platformPrisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    })

    const currentSettings = (org?.settings as Record<string, any>) || {}

    const updatedPlan: CustomerReferralsPlan = {
      enabled: body.enabled !== false,
      referrerRewardType: body.referrerRewardType === 'CLASS_CREDIT' ? 'CLASS_CREDIT' : 'MONEY_CREDIT',
      referrerRewardAmount: Math.max(1, Number(body.referrerRewardAmount) || (body.referrerRewardType === 'CLASS_CREDIT' ? 1 : 100000)),
      refereeRewardType: body.refereeRewardType === 'CLASS_CREDIT' ? 'CLASS_CREDIT' : 'MONEY_CREDIT',
      refereeRewardAmount: Math.max(1, Number(body.refereeRewardAmount) || (body.refereeRewardType === 'CLASS_CREDIT' ? 1 : 100000)),
      qualifyCondition: body.qualifyCondition === 'FIRST_PURCHASE' ? 'FIRST_PURCHASE' : 'FIRST_CLASS_ATTENDED',
      autoDeductRenewal: body.autoDeductRenewal !== false,
      nurtureSequenceEnabled: body.nurtureSequenceEnabled !== false,
    }

    const updatedSettings: Prisma.InputJsonObject = {
      ...currentSettings,
      customerReferrals: { ...updatedPlan },
    }

    await platformPrisma.organization.update({
      where: { id: organizationId },
      data: { settings: updatedSettings },
    })

    return NextResponse.json({
      success: true,
      message: 'Cập nhật chính sách giới thiệu khách hàng chuẩn STUVIN thành công.',
      data: updatedPlan,
    })
  } catch (err) {
    console.error('[API /api/customer-referrals PUT] Error:', err)
    return NextResponse.json({ error: 'Không thể cập nhật chính sách giới thiệu.' }, { status: 500 })
  }
}
