/**
 * apps/web/app/api/auth/claim-profile/route.ts
 *
 * Secure Customer Profile Claim API (GAP-001 Containment)
 *
 * Allows an authenticated universal User to claim and link an unverified
 * guest CustomerProfile using a one-time cryptographic claimToken.
 *
 * Guarantees:
 * 1. Requires authenticated session.
 * 2. Matches authenticated user's email with claim record email.
 * 3. Prevents replay attacks (verification token is consumed/deleted in a transaction).
 * 4. Rejects expired claims (410 GONE).
 * 5. Rejects already claimed or mismatched claims (403 FORBIDDEN / 409 CONFLICT).
 */

import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { platformPrisma } from '@stuvin/db'
import { auth } from '@stuvin/auth'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    // 1. Authenticate caller
    let headerList: Headers
    try {
      headerList = request.headers || (await headers())
    } catch {
      headerList = request.headers || new Headers()
    }
    const session = await auth.api.getSession({ headers: headerList }).catch(() => null)

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Vui lòng đăng nhập để xác nhận và liên kết tài khoản.', code: 'UNAUTHORIZED' },
        { status: 401 },
      )
    }

    const body = await request.json()
    const { claimToken, customerProfileId } = body

    if (!claimToken || !customerProfileId) {
      return NextResponse.json(
        { error: 'Thiếu thông tin claimToken hoặc customerProfileId.', code: 'BAD_REQUEST' },
        { status: 400 },
      )
    }

    // 2. Find Verification record
    const identifier = `claim_profile:${customerProfileId}`
    const record = await platformPrisma.verification.findFirst({
      where: { identifier },
    })

    if (!record) {
      return NextResponse.json(
        {
          error: 'Mã xác nhận liên kết tài khoản không tồn tại hoặc đã được sử dụng.',
          code: 'CLAIM_ALREADY_USED',
        },
        { status: 404 },
      )
    }

    // 3. Check expiration
    if (record.expiresAt < new Date()) {
      await platformPrisma.verification.delete({ where: { id: record.id } }).catch(() => {})
      return NextResponse.json(
        {
          error: 'Mã xác nhận liên kết tài khoản đã hết hạn.',
          code: 'CLAIM_EXPIRED',
        },
        { status: 410 },
      )
    }

    // 4. Parse and verify token (Supports SHA-256 tokenHash and legacy raw claimToken)
    let payload: {
      customerProfileId: string
      email: string
      claimToken?: string
      tokenHash?: string
      organizationId: string
    }

    try {
      payload = JSON.parse(record.value)
    } catch {
      return NextResponse.json(
        { error: 'Dữ liệu mã xác nhận bị hỏng.', code: 'INVALID_CLAIM_DATA' },
        { status: 500 },
      )
    }

    const submittedHash = crypto.createHash('sha256').update(claimToken).digest('hex')
    const isTokenValid = (payload.tokenHash && payload.tokenHash === submittedHash) || payload.claimToken === claimToken

    if (!isTokenValid) {
      return NextResponse.json(
        { error: 'Mã xác nhận liên kết không chính xác.', code: 'INVALID_CLAIM_TOKEN' },
        { status: 400 },
      )
    }

    // 5. Verify email ownership match
    const sessionEmail = session.user.email?.trim().toLowerCase()
    const claimEmail = payload.email?.trim().toLowerCase()

    if (!sessionEmail || sessionEmail !== claimEmail) {
      return NextResponse.json(
        {
          error: 'Tài khoản đang đăng nhập không khớp với email của hồ sơ cần liên kết.',
          code: 'CLAIM_EMAIL_MISMATCH',
        },
        { status: 403 },
      )
    }

    // 6. Execute atomic claim and delete verification record to prevent replay
    const result = await platformPrisma.$transaction(async (tx) => {
      // Re-verify and delete verification record atomically
      await tx.verification.delete({
        where: { id: record.id },
      })

      const targetCustomer = await tx.customerProfile.findUnique({
        where: { id: customerProfileId },
      })

      if (!targetCustomer) {
        throw new Error('CUSTOMER_NOT_FOUND')
      }

      if (payload.organizationId && targetCustomer.organizationId !== payload.organizationId) {
        throw new Error('STUDIO_MISMATCH')
      }

      if (body.organizationId && targetCustomer.organizationId !== body.organizationId) {
        throw new Error('STUDIO_MISMATCH')
      }

      if (targetCustomer.userId && targetCustomer.userId !== session.user.id) {
        throw new Error('ALREADY_LINKED_TO_OTHER_USER')
      }

      await tx.$executeRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        `${targetCustomer.organizationId}:${session.user.id}:reg_cust_lock`
      )

      const existingUserCustomer = await tx.customerProfile.findFirst({
        where: {
          organizationId: targetCustomer.organizationId,
          userId: session.user.id,
          deletedAt: null,
          id: { not: customerProfileId },
        },
      })
      if (existingUserCustomer) {
        throw new Error('USER_ALREADY_HAS_PROFILE_IN_TENANT')
      }

      // Link customer profile to verified user
      const updatedCustomer = await tx.customerProfile.update({
        where: { id: customerProfileId },
        data: {
          userId: session.user.id,
        },
      })

      // Link or create workspace membership
      let studioWorkspace = await tx.workspace.findFirst({
        where: { organizationId: targetCustomer.organizationId, deletedAt: null },
      })

      if (!studioWorkspace) {
        const org = await tx.organization.findUnique({
          where: { id: targetCustomer.organizationId },
          select: { name: true, slug: true },
        })
        if (org) {
          studioWorkspace = await tx.workspace.create({
            data: {
              organizationId: targetCustomer.organizationId,
              name: org.name,
              slug: org.slug,
              type: 'STUDIO',
            },
          })
        }
      }

      if (studioWorkspace) {
        await tx.userWorkspace.upsert({
          where: {
            userId_workspaceId_role: {
              userId: session.user.id,
              workspaceId: studioWorkspace.id,
              role: 'CUSTOMER',
            },
          },
          create: {
            userId: session.user.id,
            workspaceId: studioWorkspace.id,
            role: 'CUSTOMER',
            status: 'ACTIVE',
          },
          update: {
            status: 'ACTIVE',
            deletedAt: null,
          },
        })
      }

      return updatedCustomer
    })

    return NextResponse.json({
      success: true,
      data: {
        customerProfileId: result.id,
        linkedUserId: session.user.id,
        organizationId: result.organizationId,
        message: 'Liên kết hồ sơ hội viên thành công.',
      },
    })
  } catch (error: any) {
    if (error?.message?.includes('CUSTOMER_NOT_FOUND')) {
      return NextResponse.json({ error: 'Hồ sơ khách hàng không tồn tại.', code: 'CUSTOMER_NOT_FOUND' }, { status: 404 })
    }
    if (error?.message?.includes('STUDIO_MISMATCH')) {
      return NextResponse.json(
        { error: 'Mã xác nhận không thuộc về cơ sở này.', code: 'STUDIO_MISMATCH' },
        { status: 403 },
      )
    }
    if (error?.message?.includes('ALREADY_LINKED_TO_OTHER_USER')) {
      return NextResponse.json(
        { error: 'Hồ sơ đã được liên kết với một tài khoản khác.', code: 'ALREADY_LINKED' },
        { status: 409 },
      )
    }
    if (error?.message?.includes('USER_ALREADY_HAS_PROFILE_IN_TENANT')) {
      return NextResponse.json(
        { error: 'Tài khoản đã có hồ sơ khách hàng tại cơ sở này.', code: 'DUPLICATE_TENANT_PROFILE' },
        { status: 409 },
      )
    }

    console.error('[Claim Profile API Error]:', error)
    return NextResponse.json(
      { error: 'Đã có lỗi xảy ra khi xác nhận hồ sơ.', code: 'INTERNAL_ERROR' },
      { status: 500 },
    )
  }
}
