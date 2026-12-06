/**
 * apps/web/app/api/customer/referral/route.ts
 *
 * STUVIN Customer Refer & Earn Engine (STUVIN Parity)
 * Direct value credits (Money Credits & Class Credits) — Zero Loyalty Points.
 * 100% real database data — zero mocks.
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { createHash, randomBytes } from 'crypto'
import { auth } from '@stuvin/auth'
import { platformPrisma as prisma } from '@stuvin/db'
import { createReferralService } from '@/lib/service-factory'

function generateProductionReferralCode(fullName?: string | null): string {
  let nameTag = 'MEMBER'
  if (fullName) {
    const clean = fullName.replace(/\s*\([^)]*\)/g, '').trim()
    const ascii = clean
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, (m) => (m === 'đ' ? 'd' : 'D'))
      .replace(/[^a-zA-Z0-9\s]/g, '')
      .trim()

    const words = ascii.split(/\s+/).filter(Boolean)
    if (words.length > 0) {
      const lastWord = (words[words.length - 1] ?? '').toUpperCase()
      if (lastWord.length >= 2) {
        nameTag = lastWord
      } else {
        nameTag = (words[0] ?? 'MEMBER').toUpperCase()
      }
    }
  }

  return `${nameTag}-${randomBytes(8).toString('hex').toUpperCase()}`
}

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const hostIdParam = searchParams.get('hostId') || searchParams.get('organizationId') || req.headers.get('x-tenant-id')

    // 1. Fetch all customer profiles for this user across all studios
    const userCustomerProfiles = await prisma.customerProfile.findMany({
      where: { userId: session.user.id, status: 'ACTIVE', deletedAt: null },
      include: {
        organization: {
          select: {
            id: true,
            name: true,
            slug: true,
            logo: true,
            settings: true,
            currency: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    })

    // Group distinct hosts
    const hostMap = new Map<string, { id: string; name: string; slug: string; logo: string | null; settings: any; currency: string }>()
    for (const cp of userCustomerProfiles) {
      if (cp.organization && !hostMap.has(cp.organization.id)) {
        hostMap.set(cp.organization.id, cp.organization)
      }
    }

    const availableHosts = Array.from(hostMap.values())

    // 2. Select host
    if (hostIdParam && !availableHosts.some((h) => h.id === hostIdParam || h.slug === hostIdParam)) {
      return Response.json({ error: 'Bạn không có quyền truy cập studio này', code: 'STUDIO_ACCESS_DENIED' }, { status: 403 })
    }
    const selectedHost = hostIdParam
      ? availableHosts.find((h) => h.id === hostIdParam || h.slug === hostIdParam)
      : availableHosts[0]

    if (!selectedHost) {
      return Response.json({
        success: true,
        hosts: [],
        selectedHost: null,
        referralCode: null,
        referralLink: null,
        rewardPolicy: '',
        stats: { totalReferred: 0, successfulReferrals: 0, earnedRewardFormatted: '0 ₫' },
        referredFriends: [],
        b2bReferrals: [],
      })
    }

    // Profile identity is established by authentication
    const customer = userCustomerProfiles.find((profile) => profile.organizationId === selectedHost.id)
    if (!customer) return Response.json({ error: 'Không tìm thấy hồ sơ hội viên' }, { status: 403 })

    // 3. Resolve or generate referral code for this customer in selected host
    let referral = await prisma.referralCode.findFirst({
      where: {
        organizationId: selectedHost.id,
        customerId: customer.id,
        status: 'ACTIVE',
        deletedAt: null,
      },
      include: {
        events: {
          orderBy: { createdAt: 'desc' },
        },
      },
    })

    if (!referral) {
      const codeStr = generateProductionReferralCode(customer.fullName)
      const codeHash = createHash('sha256').update(codeStr).digest('hex')

      referral = await prisma.referralCode.create({
        data: {
          organizationId: selectedHost.id,
          customerId: customer.id,
          code: codeStr,
          codeHash,
          status: 'ACTIVE',
        },
        include: {
          events: {
            orderBy: { createdAt: 'desc' },
          },
        },
      })
    } else if (/[^\p{ASCII}]/u.test(referral.code)) {
      // Auto-sanitize legacy non-ASCII codes
      const newCodeStr = generateProductionReferralCode(customer.fullName)
      const newCodeHash = createHash('sha256').update(newCodeStr).digest('hex')
      referral = await prisma.referralCode.update({
        where: { id: referral.id },
        data: {
          code: newCodeStr,
          codeHash: newCodeHash,
        },
        include: {
          events: {
            orderBy: { createdAt: 'desc' },
          },
        },
      })
    }

    // 4. Query host's Referral Plan from Organization.settings (STUVIN Standard: Money Credits & Class Credits)
    const orgSettings = (selectedHost.settings as Record<string, any>) || {}
    const rawPlan = orgSettings.customerReferrals || {}
    const isClassCredit = rawPlan.referrerRewardType === 'CLASS_CREDIT'
    const referrerRewardAmount = Number(rawPlan.referrerRewardAmount) > 0 ? Number(rawPlan.referrerRewardAmount) : (isClassCredit ? 1 : 100000)
    const isRefereeClassCredit = rawPlan.refereeRewardType === 'CLASS_CREDIT'
    const refereeRewardAmount = Number(rawPlan.refereeRewardAmount) > 0 ? Number(rawPlan.refereeRewardAmount) : (isRefereeClassCredit ? 1 : 100000)

    const referrerRewardFormatted = isClassCredit
      ? `${referrerRewardAmount} buổi tập`
      : `${referrerRewardAmount.toLocaleString('vi-VN')} ₫ credit`

    const refereeRewardFormatted = isRefereeClassCredit
      ? `${refereeRewardAmount} buổi trải nghiệm miễn phí`
      : `${refereeRewardAmount.toLocaleString('vi-VN')} ₫ credit`

    const rewardPolicy = `Tặng ${refereeRewardFormatted} cho bạn mới khi đăng ký. Bạn nhận ngay ${referrerRewardFormatted} khi bạn bè hoàn thành buổi tập đầu tiên tại ${selectedHost.name}.`

    // 5. Resolve referred friends from ReferralEvents
    const events = referral.events || []
    const refereeIds = events.map((e) => e.refereeId)
    const referees = refereeIds.length > 0
      ? await prisma.customerProfile.findMany({
          where: { id: { in: refereeIds }, organizationId: selectedHost.id },
          select: { id: true, fullName: true, email: true, avatarUrl: true },
        })
      : []
    const refereeMap = new Map(referees.map((r) => [r.id, r]))

    const referredFriends = events.map((e) => {
      const ref = refereeMap.get(e.refereeId)
      return {
        id: e.id,
        name: ref?.fullName || 'Học viên mới',
        email: ref?.email || 'N/A',
        avatarUrl: ref?.avatarUrl || null,
        status: e.status, // PENDING, QUALIFIED, REWARD_GRANTED
        createdAt: e.createdAt.toISOString(),
        rewardFormatted: `+${referrerRewardFormatted}`,
      }
    })

    const successfulReferrals = events.filter((e) => e.status === 'REWARD_GRANTED' || e.rewardGrantedAt !== null).length
    const totalEarned = successfulReferrals * referrerRewardAmount
    const earnedRewardFormatted = isClassCredit
      ? `${totalEarned} buổi tập`
      : `${totalEarned.toLocaleString('vi-VN')} ₫`

    // 6. Format canonical referral links
    const reqHost = req.headers.get('host') || 'localhost:4000'
    const protocol = req.headers.get('x-forwarded-proto') || 'http'
    const isLocal = reqHost.includes('localhost')

    const hostOrigin = isLocal
      ? `${protocol}://${selectedHost.slug}.localhost:4000`
      : `${protocol}://${selectedHost.slug}.${process.env.NEXT_PUBLIC_APP_DOMAIN || 'stuvin.com'}`

    const referralLink = `${hostOrigin}/sign-up/member?hostId=${selectedHost.id}&ref=${referral.code}`

    // 7. Query B2B Studio Recommendations submitted by this user
    const userEmail = session.user.email?.toLowerCase().trim()
    const b2bReferralsRaw = userEmail ? await prisma.platformStudioReferral.findMany({
      where: { referrerEmail: userEmail },
      orderBy: { createdAt: 'desc' },
      take: 20,
    }) : []

    const b2bReferrals = b2bReferralsRaw.map((b) => ({
      id: b.id,
      referralCode: b.referralCode,
      studioName: b.referralStudioName,
      contactName: `${b.referralFirstName} ${b.referralLastName}`.trim(),
      contactEmail: b.referralEmail,
      contactPhone: b.referralPhone,
      location: b.referralLocation,
      status: b.status,
      createdAt: b.createdAt.toISOString(),
      referrerRewardMonths: b.referrerRewardMonths,
      referralRewardMonths: b.referralRewardMonths,
    }))

    return Response.json({
      success: true,
      hosts: availableHosts.map((h) => ({ id: h.id, name: h.name, slug: h.slug, logo: h.logo })),
      selectedHost: { id: selectedHost.id, name: selectedHost.name, slug: selectedHost.slug, logo: selectedHost.logo },
      referralCode: referral.code,
      referralLink,
      rewardPolicy,
      plan: {
        referrerRewardType: isClassCredit ? 'CLASS_CREDIT' : 'MONEY_CREDIT',
        referrerRewardAmount,
        referrerRewardFormatted,
        refereeRewardType: isRefereeClassCredit ? 'CLASS_CREDIT' : 'MONEY_CREDIT',
        refereeRewardAmount,
        refereeRewardFormatted,
      },
      stats: {
        totalReferred: events.length,
        successfulReferrals,
        earnedRewardFormatted,
      },
      referredFriends,
      b2bReferrals,
    })
  } catch (err) {
    console.error('[API /api/customer/referral] Error:', err)
    return Response.json(
      {
        error: 'Internal server error',
        success: false,
        hosts: [],
        selectedHost: null,
        referralCode: null,
        referralLink: null,
        stats: { totalReferred: 0, successfulReferrals: 0, earnedRewardFormatted: '0 ₫' },
        referredFriends: [],
        b2bReferrals: [],
      },
      { status: 500 },
    )
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    const { code, hostId } = body

    if (!code || typeof code !== 'string') {
      return Response.json({ error: 'Mã giới thiệu không hợp lệ' }, { status: 400 })
    }

    // Resolve customer profile
    const hostIdParam = hostId || req.headers.get('x-tenant-id')
    const customerProfiles = await prisma.customerProfile.findMany({
      where: { userId: session.user.id, status: 'ACTIVE', deletedAt: null },
    })

    const customer = hostIdParam
      ? customerProfiles.find((cp) => cp.organizationId === hostIdParam)
      : customerProfiles[0]

    if (!customer) {
      return Response.json({ error: 'Không tìm thấy hồ sơ hội viên STUVIN' }, { status: 404 })
    }

    const referralService = createReferralService()
    const result = await referralService.registerReferral({
      organizationId: customer.organizationId,
      referralCode: code,
      refereeCustomerId: customer.id,
      idempotencyKey: `ref_apply:${customer.organizationId}:${customer.id}:${code.trim().toUpperCase()}`,
    })

    return Response.json({
      success: true,
      message: 'Áp dụng mã giới thiệu STUVIN thành công!',
      data: result,
    })
  } catch (err: any) {
    if (err?.name === 'ReferralCodeNotFoundError') {
      return Response.json({ error: 'Mã giới thiệu không tồn tại hoặc đã hết hạn' }, { status: 404 })
    }
    if (err?.name === 'SelfReferralError') {
      return Response.json({ error: 'Bạn không thể tự giới thiệu chính mình' }, { status: 400 })
    }
    if (err?.name === 'ReferralAlreadyUsedError') {
      return Response.json({ error: 'Bạn đã sử dụng mã giới thiệu cho studio này rồi' }, { status: 409 })
    }
    console.error('[API /api/customer/referral POST] Error:', err)
    return Response.json({ error: err?.message || 'Lỗi áp dụng mã giới thiệu' }, { status: 500 })
  }
}
