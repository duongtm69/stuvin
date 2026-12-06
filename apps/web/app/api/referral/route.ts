import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { platformPrisma } from '@stuvin/db'
import { auth } from '@stuvin/auth'
import { getTenantContext } from '@/lib/tenant'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest) {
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

    // Query real studio referrals for this org or user email
    const referrals = await platformPrisma.platformStudioReferral.findMany({
      where: {
        OR: [
          { referrerOrgId: organizationId },
          { referrerEmail: session.user.email.toLowerCase().trim() },
        ],
      },
      orderBy: { createdAt: 'desc' },
    })

    const rootAppUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:4000'
    const referralLink = `${rootAppUrl}/referral?ref=${tenant.slug || organizationId}`

    const stats = {
      total: referrals.length,
      pending: referrals.filter((r) => r.status === 'PENDING' || r.status === 'CONTACTED').length,
      qualified: referrals.filter((r) => r.status === 'QUALIFIED' || r.status === 'CONVERTED').length,
      rewarded: referrals.filter((r) => r.status === 'REWARDED').length,
      totalMonthsEarned: referrals
        .filter((r) => r.status === 'REWARDED')
        .reduce((sum, r) => sum + (r.referrerRewardMonths || 2), 0),
    }

    return NextResponse.json({
      success: true,
      data: {
        organization: {
          id: organizationId,
          name: tenant.name,
          slug: tenant.slug,
        },
        referrals,
        stats,
        referralLink,
      },
    })
  } catch (err) {
    console.error('[API /api/referral GET] Error:', err)
    return NextResponse.json(
      { error: 'Không thể tải dữ liệu giới thiệu studio.' },
      { status: 500 },
    )
  }
}

const referralSubmissionSchema = z.object({
  referralFirstName: z.string().trim().min(1, 'Vui lòng nhập tên người được giới thiệu'),
  referralLastName: z.string().trim().min(1, 'Vui lòng nhập họ người được giới thiệu'),
  referralEmail: z.string().trim().email('Email người được giới thiệu không hợp lệ'),
  referralPhone: z.string().trim().min(8, 'Số điện thoại không hợp lệ'),
  referralStudioName: z.string().trim().min(1, 'Vui lòng nhập tên studio được giới thiệu'),
  referralLocation: z.string().trim().min(1, 'Vui lòng nhập vị trí/thành phố của studio'),
  referrerName: z.string().trim().min(1, 'Vui lòng nhập tên của bạn'),
  referrerEmail: z.string().trim().email('Email của bạn không hợp lệ'),
  referrerStudioName: z.string().trim().min(1, 'Vui lòng nhập tên studio của bạn'),
  referrerOrgId: z.string().trim().optional(),
})

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const parsed = referralSubmissionSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Dữ liệu không hợp lệ. Vui lòng kiểm tra lại các trường thông tin.',
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 },
      )
    }

    const data = parsed.data
    const normalizedReferralEmail = data.referralEmail.toLowerCase().trim()
    const normalizedReferrerEmail = data.referrerEmail.toLowerCase().trim()

    // 1. Kiểm tra xem studio này đã được ai giới thiệu trước đó chưa
    const existing = await platformPrisma.platformStudioReferral.findFirst({
      where: {
        referralEmail: normalizedReferralEmail,
      },
    })

    if (existing) {
      return NextResponse.json({
        success: true,
        message: 'Studio này đã nằm trong danh sách tiếp nhận của STUVIN. Đội ngũ chuyên gia sẽ sớm liên hệ trực tiếp.',
        referralCode: existing.referralCode,
      })
    }

    // 2. Tạo mã tra cứu duy nhất: REF-2026-XXXX
    const randomSuffix = Math.floor(1000 + Math.random() * 9000)
    const referralCode = `REF-${new Date().getFullYear()}-${randomSuffix}`

    // 3. Tra cứu xem studio người giới thiệu đã có trên hệ thống STUVIN chưa
    let matchedOrg = data.referrerOrgId
      ? await platformPrisma.organization.findUnique({
          where: { id: data.referrerOrgId, deletedAt: null },
          select: { id: true, name: true },
        })
      : null

    if (!matchedOrg) {
      matchedOrg = await platformPrisma.organization.findFirst({
        where: {
          OR: [
            { name: { equals: data.referrerStudioName.trim(), mode: 'insensitive' } },
            { slug: { equals: data.referrerStudioName.trim(), mode: 'insensitive' } },
          ],
          deletedAt: null,
        },
        select: { id: true, name: true },
      })
    }

    // 4. Lưu trực tiếp vào cơ sở dữ liệu PostgreSQL chuẩn production 100%
    const record = await platformPrisma.platformStudioReferral.create({
      data: {
        referralCode,
        referralFirstName: data.referralFirstName.trim(),
        referralLastName: data.referralLastName.trim(),
        referralEmail: normalizedReferralEmail,
        referralPhone: data.referralPhone.trim(),
        referralStudioName: data.referralStudioName.trim(),
        referralLocation: data.referralLocation.trim(),
        referrerName: data.referrerName.trim(),
        referrerEmail: normalizedReferrerEmail,
        referrerStudioName: data.referrerStudioName.trim(),
        referrerOrgId: matchedOrg?.id ?? null,
        status: 'PENDING',
        referrerRewardMonths: 2,
        referralRewardMonths: 3,
        notes: `Nguồn đăng ký: Landing page /referral lúc ${new Date().toLocaleString('vi-VN')}. Khách hàng liên kết: ${matchedOrg ? `Org ${matchedOrg.name} (${matchedOrg.id})` : 'Chưa có tài khoản studio STUVIN'}.`,
      },
    })

    return NextResponse.json({
      success: true,
      message: 'Thông tin giới thiệu đã được ghi nhận vào hệ thống thành công.',
      referralCode: record.referralCode,
      rewardDetails: {
        referrerBonus: '2 months free subscription',
        referralBonus: '3 months free subscription',
      },
    })
  } catch (err) {
    console.error('[API /api/referral] Database write error:', err)
    return NextResponse.json(
      { error: 'Không thể xử lý yêu cầu, vui lòng thử lại sau.' },
      { status: 500 },
    )
  }
}
