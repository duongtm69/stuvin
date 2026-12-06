/**
 * apps/web/app/api/public/offering-checkout/route.ts
 *
 * Public Checkout API for Memberships, Credit Packs, Private Appointments,
 * Products, and Gift Cards (100% Production, backed by PostgreSQL & VietQR).
 */

import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import crypto from 'node:crypto'
import { platformPrisma, withTenantContext } from '@stuvin/db'
import { auth } from '@stuvin/auth'
import { getTenantContext } from '@/lib/tenant'
import { generateVietQRUrl } from '@/lib/integrations/vietqr'
import { CustomerProfileService, normalizeEmail, normalizePhone } from '@stuvin/customer'

export const dynamic = 'force-dynamic'

function generatePaymentCode(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  let result = 'STV'
  for (let i = 0; i < 10; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return result
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const {
      offeringId,
      firstName,
      lastName,
      email,
      phone,
      quantity = 1,
      appointmentDate,
      appointmentTime,
      locationId,
      durationMinutes,
      teacherId,
      instructorProfileId,
      notes,
      recipientName,
      idempotencyKey,
    } = body

    if (!offeringId || !email || !firstName || !lastName) {
      return NextResponse.json(
        { error: 'Vui lòng cung cấp đầy đủ thông tin: Tên, Email và Dịch vụ cần mua.' },
        { status: 400 },
      )
    }

    const parsedQuantity = Number(quantity)
    if (!Number.isInteger(parsedQuantity) || parsedQuantity < 1 || parsedQuantity > 99) {
      return NextResponse.json({ error: 'Số lượng phải từ 1 đến 99.' }, { status: 400 })
    }

    // 1. Fetch Offering and Price (Platform DB discovery for public entry point)
    const now = new Date()
    const offering = await platformPrisma.offering.findFirst({
      where: { id: offeringId, status: 'ACTIVE', deletedAt: null },
      include: {
        prices: {
          where: {
            status: 'ACTIVE', deletedAt: null,
            effectiveFrom: { lte: now },
            OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
          },
          orderBy: { effectiveFrom: 'desc' },
          take: 1,
        },
      },
    })

    if (!offering) {
      return NextResponse.json({ error: 'Gói dịch vụ không tồn tại hoặc đã ngừng cung cấp.' }, { status: 404 })
    }
    if (offering.type === 'RETAIL_PRODUCT' || offering.type === 'GIFT_CARD') {
      return NextResponse.json({ error: 'Vui lòng liên hệ studio để mua sản phẩm này.' }, { status: 409 })
    }
    if (!offering.prices[0] || Number(offering.prices[0].amount) < 0) {
      return NextResponse.json({ error: 'Dịch vụ chưa có giá đang hiệu lực.' }, { status: 409 })
    }

    // Tenant Subdomain Context Guard
    const tenantCtx = await getTenantContext()
    if (tenantCtx && tenantCtx.organizationId !== offering.organizationId) {
      return NextResponse.json(
        { error: 'Offering does not belong to this studio' },
        { status: 403 },
      )
    }

    const org = await platformPrisma.organization.findFirst({
      where: { id: offering.organizationId, deletedAt: null },
      select: {
        id: true,
        name: true,
        slug: true,
        currency: true,
        country: true,
        timezone: true,
        settings: true,
      },
    })

    if (!org) {
      return NextResponse.json({ error: 'Studio không tồn tại.' }, { status: 404 })
    }

    // 2. Identity Verification & Safe Tenant Profile Resolution (GAP-001 Containment)
    // Universal User accounts MUST NOT be linked anonymously based solely on email.
    const normalizedEmail = email.trim().toLowerCase()
    const fullName = `${firstName.trim()} ${lastName.trim()}`
    const cleanPhone = phone ? phone.trim() : null

    // Check if caller has an active, authenticated session matching this email
    let isIdentityVerified = false
    let verifiedUserId: string | null = null

    try {
      const headerList = await headers()
      const session = await auth.api.getSession({ headers: headerList })
      if (session?.user?.id && session.user.email?.toLowerCase() === normalizedEmail) {
        isIdentityVerified = true
        verifiedUserId = session.user.id
      }
    } catch {
      // Unauthenticated caller
    }

    // 3. Execute Checkout in Tenant Context
    const result = await withTenantContext(offering.organizationId, async (tx) => {
      // Find or create CustomerProfile in target studio with D05 canonical identity
      let customer = null
      const emailNorm = normalizeEmail(normalizedEmail)
      const phoneNorm = normalizePhone(cleanPhone, org.country || 'VN')

      if (isIdentityVerified && verifiedUserId) {
        customer = await tx.customerProfile.findFirst({
          where: {
            organizationId: org.id,
            status: 'ACTIVE',
            deletedAt: null,
            userId: verifiedUserId,
          },
        })
        if (!customer) {
          const matchingGuests = await tx.customerProfile.findMany({
            where: {
              organizationId: org.id,
              userId: null,
              status: 'ACTIVE',
              deletedAt: null,
              OR: [
                ...(emailNorm ? [{ emailNormalized: emailNorm }] : []),
                { email: normalizedEmail },
              ],
            },
          })
          const firstGuest = matchingGuests[0]
          if (matchingGuests.length === 1 && firstGuest && firstGuest.fullName.trim().toLowerCase() === fullName.trim().toLowerCase()) {
            customer = await tx.customerProfile.update({
              where: { id: firstGuest.id },
              data: {
                userId: verifiedUserId,
                emailNormalized: firstGuest.emailNormalized || emailNorm,
                phoneNormalized: firstGuest.phoneNormalized || phoneNorm,
              },
            })
          }
        }
      } else {
        // Anonymous / unverified guest:
        // Contact alone (email/phone) is NOT identity authority.
        // DO NOT use findFirst(email) as identity authority.
        // If two or more profiles share this contact, or name does not match:
        // create a safe guest identity!
        const matchingGuests = await tx.customerProfile.findMany({
          where: {
            organizationId: org.id,
            userId: null,
            status: 'ACTIVE',
            deletedAt: null,
            OR: [
              ...(emailNorm ? [{ emailNormalized: emailNorm }] : []),
              { email: normalizedEmail },
            ],
          },
        })
        const firstGuest = matchingGuests[0]
        if (matchingGuests.length === 1 && firstGuest && firstGuest.fullName.trim().toLowerCase() === fullName.trim().toLowerCase()) {
          customer = firstGuest
        } else {
          customer = null
        }
      }

      if (!customer) {
        customer = await CustomerProfileService.createProfile(
          {
            organizationId: org.id,
            userId: isIdentityVerified && verifiedUserId ? verifiedUserId : undefined,
            fullName,
            email: normalizedEmail || undefined,
            phone: cleanPhone || undefined,
            country: org.country || 'VN',
          },
          tx
        )
      }

      if (isIdentityVerified && verifiedUserId) {
        let studioWorkspace = await tx.workspace.findFirst({
          where: { organizationId: org.id, deletedAt: null },
        })
        if (!studioWorkspace) {
          studioWorkspace = await tx.workspace.create({
            data: {
              organizationId: org.id,
              name: org.name,
              slug: org.slug,
              type: 'STUDIO',
            },
          })
        }
        await tx.userWorkspace.upsert({
          where: {
            userId_workspaceId_role: {
              userId: verifiedUserId,
              workspaceId: studioWorkspace.id,
              role: 'CUSTOMER',
            },
          },
          create: {
            userId: verifiedUserId,
            workspaceId: studioWorkspace.id,
            role: 'CUSTOMER',
            status: 'ACTIVE',
          },
          update: {
            status: 'ACTIVE',
            deletedAt: null,
          },
        }).catch(() => {})
      }

      let claimToken: string | null = null
      let claimExpiresAt: Date | null = null

      if (!isIdentityVerified) {
        claimToken = crypto.randomBytes(32).toString('hex')
        const tokenHash = crypto.createHash('sha256').update(claimToken).digest('hex')
        claimExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)

        await tx.verification.create({
          data: {
            identifier: `claim_profile:${customer.id}`,
            value: JSON.stringify({
              customerProfileId: customer.id,
              organizationId: org.id,
              email: normalizedEmail,
              tokenHash,
              createdAt: new Date().toISOString(),
            }),
            expiresAt: claimExpiresAt,
          },
        })
      }

      const unitPrice = Number(offering.prices[0]!.amount)
      const qty = parsedQuantity
      const totalAmount = unitPrice * qty
      const paymentCode = generatePaymentCode()

      const targetInstructorId = instructorProfileId || teacherId || null

      let appointmentRecordId: string | null = null
      if (offering.type === 'SERVICE' && appointmentDate && appointmentTime) {
        const startDateTime = new Date(`${appointmentDate}T${appointmentTime}:00.000Z`)
        const dur = Number(durationMinutes) > 0 ? Number(durationMinutes) : 60
        const endDateTime = new Date(startDateTime.getTime() + dur * 60 * 1000)

        let targetLocationId = locationId
        if (!targetLocationId) {
          const loc = await tx.location.findFirst({
            where: { organizationId: org.id, status: 'ACTIVE', deletedAt: null },
            select: { id: true },
          })
          targetLocationId = loc?.id || null
        }

        if (targetLocationId) {
          const apt = await tx.appointment.create({
            data: {
              organizationId: org.id,
              customerId: customer.id,
              customerProfileId: customer.id,
              offeringId: offering.id,
              instructorProfileId: targetInstructorId,
              locationId: targetLocationId,
              status: 'REQUESTED',
              startAt: startDateTime,
              endAt: endDateTime,
              durationMinutes: dur,
              priceAmount: totalAmount,
              currency: offering.prices[0]?.currency || org.currency || 'VND',
              notes: notes || `Đặt lịch dịch vụ trực tuyến (${fullName})`,
            },
          })
          appointmentRecordId = apt.id
        }
      }

      const cleanIdempotencyKey = idempotencyKey ? String(idempotencyKey).trim() : null
      let invoice = null

      if (cleanIdempotencyKey) {
        invoice = await tx.invoice.findFirst({
          where: {
            organizationId: org.id,
            sourceKey: `offering_checkout:${cleanIdempotencyKey}`,
          },
        })
        if (invoice) {
          const isSameCustomer = invoice.customerProfileId === customer.id
          const isSameOffering = invoice.sourceId === offering.id
          const isSameAmount = Number(invoice.amount) === totalAmount

          if (!isSameCustomer || !isSameOffering || !isSameAmount) {
            throw new Error('IDEMPOTENCY_CONFLICT: Khóa idempotency đã được sử dụng với thông tin đặt dịch vụ khác')
          }
        }
      }

      if (!invoice) {
        const dueDate = new Date()
        dueDate.setDate(dueDate.getDate() + 3)

        const sourceKey = cleanIdempotencyKey
          ? `offering_checkout:${cleanIdempotencyKey}`
          : `offering:${offering.id}:${Date.now()}`

        invoice = await tx.invoice.create({
          data: {
            organizationId: org.id,
            customerProfileId: customer.id,
            sourceType: 'PACKAGE',
            sourceId: offering.id,
            sourceKey,
            amount: totalAmount,
            currency: offering.prices[0]!.currency,
            status: totalAmount === 0 ? 'PAID' : 'PENDING',
            paidAt: totalAmount === 0 ? new Date() : null,
            dueAt: dueDate,
            description: `${offering.name} (${fullName})${recipientName ? ` - Tặng: ${recipientName}` : ''}`.slice(0, 500),
            pricingSourceType: 'OFFERING',
            pricingSourceId: offering.id,
            paymentCode,
          },
        })

        // Emit OutboxEvent in the same transaction
        await tx.outboxEvent.create({
          data: {
            organizationId: org.id,
            eventType: 'OFFERING_PURCHASED',
            aggregateType: 'OFFERING',
            aggregateId: offering.id,
            idempotencyKey: `outbox:offering:${invoice.id}`,
            status: 'PENDING',
            payload: {
              organizationId: org.id,
              invoiceId: invoice.id,
              offeringId: offering.id,
              customerProfileId: customer.id,
              customerEmail: normalizedEmail,
              amount: totalAmount,
              appointmentId: appointmentRecordId,
            },
          },
        }).catch(() => {})
      }

      const providerAccount = await tx.paymentProviderAccount.findFirst({
        where: {
          organizationId: org.id,
          isActive: true,
          bankAccount: { not: null },
        },
      })

      const orgSettings = (typeof org.settings === 'object' && org.settings !== null ? org.settings : {}) as Record<string, unknown>
      const financeSettings = (typeof orgSettings.finance === 'object' && orgSettings.finance !== null ? orgSettings.finance : {}) as Record<string, unknown>
      const bankAccount = providerAccount?.bankAccount || (financeSettings.bankAccount as string | undefined) || null
      const bankCode = providerAccount?.bankCode || (financeSettings.bankCode as string | undefined) || null
      const accountName = (financeSettings.accountName as string | undefined) || org.name.toUpperCase()

      const effectivePaymentCode = invoice.paymentCode || paymentCode
      const effectiveAmount = Number(invoice.amount)
      const bankInfo = (bankAccount && bankCode) ? { bankAccount, bankCode, accountName } : null

      return {
        invoice,
        customer,
        claimToken,
        claimExpiresAt,
        appointmentRecordId,
        bankInfo,
        effectivePaymentCode,
        effectiveAmount,
      }
    })

    const {
      invoice,
      customer,
      claimToken,
      claimExpiresAt,
      appointmentRecordId,
      bankInfo,
      effectivePaymentCode,
      effectiveAmount,
    } = result

    const qrUrl = (bankInfo && bankInfo.bankCode && bankInfo.bankAccount) ? generateVietQRUrl({
      bankCode: bankInfo.bankCode,
      bankAccount: bankInfo.bankAccount,
      accountName: bankInfo.accountName,
      amount: effectiveAmount,
      paymentCode: effectivePaymentCode,
      template: 'compact2',
    }) : null

    return NextResponse.json({
      success: true,
      data: {
        invoiceId: invoice.id,
        paymentCode: effectivePaymentCode,
        totalAmount: effectiveAmount,
        currency: invoice.currency,
        customerId: customer.id,
        offeringName: offering.name,
        offeringType: offering.type,
        customerName: fullName,
        customerEmail: normalizedEmail,
        customerPhone: cleanPhone,
        studentName: fullName,
        studentEmail: normalizedEmail,
        studentPhone: cleanPhone,
        appointmentId: appointmentRecordId,
        identityVerification: {
          verified: isIdentityVerified,
          userId: verifiedUserId,
          claimToken: claimToken ?? null,
          claimExpiresAt: claimExpiresAt ? claimExpiresAt.toISOString() : null,
          message: isIdentityVerified
            ? 'Tài khoản hội viên đã được xác thực.'
            : 'Đơn hàng được ghi nhận dưới dạng Khách vãng lai (Guest). Vui lòng xác nhận qua đường dẫn bảo mật để liên kết vào tài khoản hội viên.',
        },
        vietqr: bankInfo ? {
          qrUrl,
          bankAccount: bankInfo.bankAccount,
          bankCode: bankInfo.bankCode,
          accountName: bankInfo.accountName,
          amount: effectiveAmount,
          transferContent: effectivePaymentCode,
        } : null,
      },
    })
  } catch (error: unknown) {
    if (error instanceof Error && error.message.startsWith('IDEMPOTENCY_CONFLICT:')) {
      return NextResponse.json({ error: error.message.replace('IDEMPOTENCY_CONFLICT: ', '') }, { status: 409 })
    }
    console.error('[Public Offering Checkout Error]:', error)
    return NextResponse.json(
      { error: 'Có lỗi xảy ra khi xử lý đặt mua dịch vụ. Vui lòng thử lại sau.' },
      { status: 500 },
    )
  }
}
