/**
 * apps/web/app/api/public/checkout/route.ts
 *
 * Public Online Booking Checkout API for Class Sessions (STUVIN Parity).
 * Creates/matches CustomerProfile, enrolls in class, and generates VietQR invoice.
 */

import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { platformPrisma, withTenantContext, type Enrollment, type OnlineCheckoutSession, type Invoice } from '@stuvin/db'
import { auth } from '@stuvin/auth'
import { getTenantContext } from '@/lib/tenant'
import { getPublicClassPaymentInstructions } from '@/lib/public-class-payment-instructions'
import {
  acquireSessionLock,
  getOccurrenceOccupancyAndCapacity,
  checkDuplicateBooking,
  getClassInvoiceFulfillmentProjection,
} from '@stuvin/class'
import { CustomerProfileService, normalizeEmail, normalizePhone } from '@stuvin/customer'
import { CheckoutStatusConfigurationError, checkoutStatusSigningKey, signCheckoutStatus } from '@/lib/public-checkout-status-token'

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
      sessionId,
      firstName,
      lastName,
      email,
      phone,
      spotsCount = 1,
      promoCode,
      idempotencyKey,
    } = body

    if (!sessionId || !email || !firstName || !lastName) {
      return NextResponse.json(
        { error: 'Missing required booking information' },
        { status: 400 },
      )
    }

    const normalizedEmail = email.trim().toLowerCase()
    const fullName = `${firstName.trim()} ${lastName.trim()}`
    const cleanPhone = phone ? phone.trim() : null
    const cleanIdempotencyKey = idempotencyKey ? String(idempotencyKey).trim() : null
    if (cleanIdempotencyKey) {
      const existingInvoice = await platformPrisma.invoice.findFirst({
        where: {
          sourceKey: `checkout:${cleanIdempotencyKey}`,
        },
      })
      if (existingInvoice) {
        const parsedSpots = parseInt(String(spotsCount), 10)
        if (parsedSpots > 1) {
          return NextResponse.json(
            { error: 'Khóa idempotency đã được sử dụng với thông tin đặt chỗ khác' },
            { status: 409 },
          )
        }
      }
    }

    const parsedSpots = parseInt(String(spotsCount), 10)
    if (isNaN(parsedSpots) || parsedSpots <= 0) {
      return NextResponse.json(
        { error: 'Số lượng vé không hợp lệ', code: 'INVALID_SPOTS_COUNT' },
        { status: 400 },
      )
    }
    if (parsedSpots > 1) {
      return NextResponse.json(
        {
          error: 'Đặt nhiều chỗ cùng lúc hiện chưa được hỗ trợ. Vui lòng đặt từng chỗ một cho mỗi học viên.',
          code: 'MULTI_SEAT_UNSUPPORTED',
        },
        { status: 400 },
      )
    }
    const numSpots = 1
    const statusSigningKey = checkoutStatusSigningKey()

    // 1. Fetch Session (Platform DB discovery for public entry point)
    const session = await platformPrisma.classSession.findFirst({
      where: { id: sessionId, deletedAt: null },
    })

    if (!session) {
      return NextResponse.json({ error: 'Class session not found' }, { status: 404 })
    }

    // 2. Tenant Subdomain Context Guard
    const tenantCtx = await getTenantContext()
    if (tenantCtx && tenantCtx.organizationId !== session.organizationId) {
      return NextResponse.json(
        { error: 'Class session does not belong to this studio' },
        { status: 403 },
      )
    }

    // 3. Resolve Organization and Schedule
    const [targetSchedule, targetOrg] = await Promise.all([
      platformPrisma.classSchedule.findFirst({
        where: { id: session.classScheduleId, deletedAt: null },
      }),
      platformPrisma.organization.findFirst({
        where: { id: session.organizationId, deletedAt: null },
        select: {
          id: true,
          name: true,
          slug: true,
          currency: true,
          country: true,
          timezone: true,
          settings: true,
        },
      }),
    ])

    if (!targetSchedule || !targetOrg) {
      return NextResponse.json({ error: 'Class or Organization not found or inactive' }, { status: 404 })
    }

    // 4. GAP-001 Identity Immunity: Verify caller session
    let isIdentityVerified = false
    let verifiedUserId: string | null = null

    try {
      const headerList = await headers()
      const callerSession = await auth.api.getSession({ headers: headerList })
      if (callerSession?.user?.id && callerSession.user.email?.toLowerCase() === normalizedEmail) {
        isIdentityVerified = true
        verifiedUserId = callerSession.user.id
      }
    } catch {
      // Unauthenticated caller
    }

    // 5. Execute Atomic Checkout Transaction with PostgreSQL Advisory Lock inside Tenant Context
    const result = await withTenantContext(session.organizationId, async (tx) => {
      // Advisory lock on session occurrence to serialize concurrent bookings
      await acquireSessionLock(tx, targetOrg.id, session.id)

      // Authoritative occurrence occupancy and capacity check under lock
      const capInfo = await getOccurrenceOccupancyAndCapacity(
        tx,
        targetOrg.id,
        session.id,
        targetSchedule.id,
      )
      const price = capInfo.schedule.enrollmentFeeAmount
      if (price === null || !Number.isFinite(Number(price)) || Number(price) < 0) {
        throw new Error('PRICING_NOT_CONFIGURED: Studio chưa cấu hình học phí cho buổi học này.')
      }
      const unitPrice = Number(price)

      // Resolve CustomerProfile with GAP-001 defense & D05 canonical identity
      let customer = null
      const emailNorm = normalizeEmail(normalizedEmail)
      const phoneNorm = normalizePhone(cleanPhone, targetOrg.country || 'VN')

      if (isIdentityVerified && verifiedUserId) {
        // Authenticated user matching email: can bind/link
        customer = await tx.customerProfile.findFirst({
          where: {
            organizationId: targetOrg.id,
            status: 'ACTIVE',
            deletedAt: null,
            userId: verifiedUserId,
          },
        })
        if (!customer) {
          const matchingGuests = await tx.customerProfile.findMany({
            where: {
              organizationId: targetOrg.id,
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
            organizationId: targetOrg.id,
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
            organizationId: targetOrg.id,
            userId: isIdentityVerified && verifiedUserId ? verifiedUserId : undefined,
            fullName,
            email: normalizedEmail || undefined,
            phone: cleanPhone || undefined,
            country: targetOrg.country || 'VN',
          },
          tx
        )
      }

      // 1. Generate Claim Token for Guest Checkout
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
              organizationId: targetOrg.id,
              email: normalizedEmail,
              tokenHash,
              createdAt: new Date().toISOString(),
            }),
            expiresAt: claimExpiresAt,
          },
        }).catch(() => {})
      }

      // 2. Authoritative server-side price & promo validation
      let discountAmount = 0
      let discountToApply: {
        id: string
        version: number
        maxUses: number | null
        maxUsesPerCustomer: number | null
        eligibleCustomerIds: string[]
        eligibleOfferingIds: string[]
        eligibleLocationIds: string[]
      } | null = null

      if (promoCode && String(promoCode).trim()) {
        const cleanCode = String(promoCode).trim()
        const now = new Date()
        const discountWhere = {
          organizationId: targetOrg.id,
          isActive: true,
          deletedAt: null,
          OR: [{ validFrom: null }, { validFrom: { lte: now } }],
          AND: [{ OR: [{ validUntil: null }, { validUntil: { gte: now } }] }],
        }
        const discount = await tx.discount.findFirst({
          where: {
            ...discountWhere,
            code: cleanCode,
          },
        }) || (cleanCode !== cleanCode.toUpperCase()
          ? await tx.discount.findFirst({ where: { ...discountWhere, code: cleanCode.toUpperCase() } })
          : null)

        if (!discount) {
          throw new Error('INVALID_PROMO_CODE: Mã giảm giá không hợp lệ hoặc đã hết hạn')
        }
        discountToApply = discount

        if (discount.type === 'PERCENTAGE') {
          discountAmount = Math.round((unitPrice * numSpots * Number(discount.value)) / 100)
        } else {
          discountAmount = Math.min(unitPrice * numSpots, Number(discount.value))
        }
      }

      const totalAmount = Math.max(0, unitPrice * numSpots - discountAmount)
      const customerProfileId = customer.id
      const projectInvoice = async (invoiceId: string) => {
        const projection = await getClassInvoiceFulfillmentProjection(tx, { organizationId: targetOrg.id, customerProfileId, invoiceId, classSessionId: session.id })
        if (!projection) throw new Error('CHECKOUT_PROJECTION_UNAVAILABLE')
        return { ...projection, paymentInstructions: await getPublicClassPaymentInstructions(tx, targetOrg.id, projection) }
      }

      // 3. Check Idempotency with Payload Binding (Must run before duplicate check to allow idempotent retries)
      const cleanIdempotencyKey = idempotencyKey ? String(idempotencyKey).trim() : null
      if (cleanIdempotencyKey) {
        const existingInvoice = await tx.invoice.findFirst({
          where: {
            organizationId: targetOrg.id,
            sourceKey: `checkout:${cleanIdempotencyKey}`,
          },
        })
        if (existingInvoice) {
          const priorCheckouts = await tx.onlineCheckoutSession.findMany({ where: { organizationId: targetOrg.id, customerProfileId: customer.id, invoiceId: existingInvoice.id, sessionType: 'CLASS_ENROLLMENT' }, select: { classSessionId: true }, take: 2 })
          const priorEnrollment = priorCheckouts.length === 0 ? await tx.enrollment.findFirst({ where: { id: existingInvoice.sourceId, organizationId: targetOrg.id, customerProfileId: customer.id, classSessionId: session.id }, select: { id: true } }) : null
          // Payload binding check:
          const isSameCustomer = existingInvoice.customerProfileId === customer.id
          const isSameSchedule = existingInvoice.pricingSourceId === targetSchedule.id
          const isSameOccurrence = (priorCheckouts.length === 1 && priorCheckouts[0]?.classSessionId === session.id) || (priorCheckouts.length === 0 && priorEnrollment !== null)
          const isSameAmount = Number(existingInvoice.amount) === totalAmount
          const isSameDiscount = existingInvoice.discountId === discountToApply?.id ||
            (existingInvoice.discountId === null && discountToApply === null)

          if (!isSameCustomer || !isSameSchedule || !isSameOccurrence || !isSameAmount || !isSameDiscount) {
            throw new Error('IDEMPOTENCY_CONFLICT: Khóa idempotency đã được sử dụng với thông tin đặt chỗ khác')
          }

          return {
            isIdempotentReplay: true,
            invoice: existingInvoice,
            projection: await projectInvoice(existingInvoice.id),
            customer,
            schedule: targetSchedule,
            session,
            org: targetOrg,
            claimToken,
            claimExpiresAt,
          }
        }
      }

      // 4. Duplicate booking check: prevent double booking on same occurrence for new checkouts
      const duplicate = await checkDuplicateBooking(
        tx,
        targetOrg.id,
        session.id,
        customer.id,
      )
      if (duplicate) {
        throw new Error('ALREADY_ENROLLED: Học viên đã được ghi danh vào buổi học này')
      }

      const priorAttempts = await tx.onlineCheckoutSession.findMany({ where: { organizationId: targetOrg.id, customerProfileId: customer.id, classSessionId: session.id, sessionType: 'CLASS_ENROLLMENT', status: { in: ['HELD', 'EXPIRED', 'FAILED', 'CANCELLED'] }, invoiceId: { not: null } }, select: { invoiceId: true, status: true, holdExpiresAt: true } })
      const priorPaid = await tx.invoice.findFirst({ where: { organizationId: targetOrg.id, customerProfileId: customer.id, id: { in: priorAttempts.flatMap(attempt => attempt.invoiceId ? [attempt.invoiceId] : []) }, status: 'PAID' }, select: { id: true } })
      if (priorPaid) throw new Error('CHECKOUT_REVIEW_REQUIRED: Yêu cầu đặt lớp trước cần được studio xử lý. Vui lòng liên hệ studio để tiếp tục.')
      const pendingHold = await tx.invoice.findFirst({ where: { organizationId: targetOrg.id, customerProfileId: customer.id, status: 'PENDING', id: { in: priorAttempts.flatMap(attempt => attempt.invoiceId && attempt.status === 'HELD' && attempt.holdExpiresAt && attempt.holdExpiresAt > new Date() ? [attempt.invoiceId] : []) } }, select: { id: true } })
      if (pendingHold) throw new Error('CHECKOUT_ALREADY_OPEN: Người học đang có phiên giữ chỗ cho buổi học này. Vui lòng quay lại phiên đó hoặc liên hệ studio.')
      if (capInfo.isCapacityFull) throw new Error('CAPACITY_EXCEEDED: Lớp học đã đầy chỗ. Vui lòng chọn buổi học khác.')

      if (discountToApply) {
        if (
          (discountToApply.eligibleCustomerIds.length > 0 && !discountToApply.eligibleCustomerIds.includes(customer.id)) ||
          (discountToApply.eligibleOfferingIds.length > 0 && (!targetSchedule.offeringId || !discountToApply.eligibleOfferingIds.includes(targetSchedule.offeringId))) ||
          (discountToApply.eligibleLocationIds.length > 0 && (!targetSchedule.locationId || !discountToApply.eligibleLocationIds.includes(targetSchedule.locationId)))
        ) {
          throw new Error('INVALID_PROMO_CODE: Mã giảm giá không áp dụng cho học viên hoặc lớp này')
        }
        if (discountToApply.maxUsesPerCustomer !== null) {
          const customerUses = await tx.invoice.count({
            where: {
              organizationId: targetOrg.id,
              customerProfileId: customer.id,
              discountId: discountToApply.id,
              status: { in: ['PENDING', 'PAID'] },
            },
          })
          if (customerUses >= discountToApply.maxUsesPerCustomer) {
            throw new Error('INVALID_PROMO_CODE: Học viên đã dùng hết lượt của mã giảm giá')
          }
        }
        const reserved = await tx.discount.updateMany({
          where: {
            id: discountToApply.id,
            organizationId: targetOrg.id,
            version: discountToApply.version,
            ...(discountToApply.maxUses !== null ? { uses: { lt: discountToApply.maxUses } } : {}),
          },
          data: { uses: { increment: 1 }, version: { increment: 1 } },
        })
        if (reserved.count !== 1) {
          throw new Error('INVALID_PROMO_CODE: Mã giảm giá đã hết lượt sử dụng, vui lòng thử lại')
        }
      }

      const nowCommit = new Date()
      const paymentCode = generatePaymentCode()
      const dueDate = new Date(Math.min(Date.now() + 3 * 24 * 60 * 60 * 1000, session.startsAt.getTime()))

      let enrollment: Enrollment | null = null
      let checkoutSession: OnlineCheckoutSession | null = null
      let invoice: Invoice | null = null

      if (totalAmount === 0) {
        // Free checkout: create confirmed Enrollment and PAID invoice
        enrollment = await tx.enrollment.create({
          data: {
            organizationId: targetOrg.id,
            classScheduleId: targetSchedule.id,
            classSessionId: session.id,
            customerProfileId: customer.id,
            status: 'ACTIVE',
            enrollmentFeeAmountSnapshot: 0,
            enrollmentFeeCurrencySnapshot: targetSchedule.enrollmentFeeCurrency || targetOrg.currency,
            pricingSourceType: 'CLASS_SCHEDULE',
            pricingSourceId: targetSchedule.id,
            enrolledAt: nowCommit,
            activatedAt: nowCommit,
          },
        })

        const sourceKey = cleanIdempotencyKey
          ? `checkout:${cleanIdempotencyKey}`
          : `enrollment:${enrollment.id}:booking:${Date.now()}`

        invoice = await tx.invoice.create({
          data: {
            organizationId: targetOrg.id,
            customerProfileId: customer.id,
            sourceType: 'ENROLLMENT',
            sourceId: enrollment.id,
            sourceKey,
            amount: 0,
            discountId: discountToApply?.id ?? null,
            discountAmount,
            currency: targetSchedule.enrollmentFeeCurrency || targetOrg.currency || 'VND',
            status: 'PAID',
            paidAt: nowCommit,
            dueAt: dueDate,
            description: `${targetSchedule.name} - 1 vé (${fullName})`.slice(0, 500),
            pricingSourceType: 'CLASS_SCHEDULE',
            pricingSourceId: targetSchedule.id,
            paymentCode,
          },
        })

        await tx.outboxEvent.create({
          data: {
            organizationId: targetOrg.id,
            eventType: 'BOOKING_CREATED',
            aggregateType: 'ENROLLMENT',
            aggregateId: enrollment.id,
            idempotencyKey: `outbox:booking:${enrollment.id}`,
            status: 'PENDING',
            payload: {
              organizationId: targetOrg.id,
              bookingId: `BK_${invoice.id}`,
              invoiceId: invoice.id,
              enrollmentId: enrollment.id,
              customerProfileId: customer.id,
              customerEmail: normalizedEmail,
              amount: 0,
              sessionId: session.id,
            },
          },
        }).catch(() => {})
      } else {
        // Paid checkout: create PENDING invoice and HELD OnlineCheckoutSession (seat hold)
        // NO confirmed enrollment is created until payment settlement!
        const holdExpiresAt = new Date(Date.now() + 15 * 60 * 1000)

        const sourceKey = cleanIdempotencyKey
          ? `checkout:${cleanIdempotencyKey}`
          : `session:${session.id}:checkout:${Date.now()}`

        invoice = await tx.invoice.create({
          data: {
            organizationId: targetOrg.id,
            customerProfileId: customer.id,
            sourceType: 'ENROLLMENT',
            sourceId: session.id,
            sourceKey,
            amount: totalAmount,
            discountId: discountToApply?.id ?? null,
            discountAmount,
            currency: targetSchedule.enrollmentFeeCurrency || targetOrg.currency || 'VND',
            status: 'PENDING',
            dueAt: dueDate,
            description: `${targetSchedule.name} - 1 vé (${fullName})`.slice(0, 500),
            pricingSourceType: 'CLASS_SCHEDULE',
            pricingSourceId: targetSchedule.id,
            paymentCode,
          },
        })

        checkoutSession = await tx.onlineCheckoutSession.create({
          data: {
            organizationId: targetOrg.id,
            userId: (isIdentityVerified && verifiedUserId) || customer.userId || `guest_${customer.id}`,
            customerProfileId: customer.id,
            sessionType: 'CLASS_ENROLLMENT',
            status: 'HELD',
            classScheduleId: targetSchedule.id,
            classSessionId: session.id,
            invoiceId: invoice.id,
            totalAmount,
            currency: targetSchedule.enrollmentFeeCurrency || targetOrg.currency || 'VND',
            holdExpiresAt,
            idempotencyKey: cleanIdempotencyKey || null,
            itemSnapshot: {
              classScheduleId: targetSchedule.id,
              classSessionId: session.id,
              className: targetSchedule.name,
              totalAmount,
            },
          },
        })

        await tx.outboxEvent.create({
          data: {
            organizationId: targetOrg.id,
            eventType: 'SEAT_HOLD_CREATED',
            aggregateType: 'CHECKOUT_SESSION',
            aggregateId: checkoutSession.id,
            idempotencyKey: `outbox:hold:${checkoutSession.id}`,
            status: 'PENDING',
            payload: {
              organizationId: targetOrg.id,
              bookingId: `BK_${invoice.id}`,
              invoiceId: invoice.id,
              checkoutSessionId: checkoutSession.id,
              customerProfileId: customer.id,
              customerEmail: normalizedEmail,
              amount: totalAmount,
              sessionId: session.id,
              holdExpiresAt: holdExpiresAt.toISOString(),
            },
          },
        }).catch(() => {})
      }

      return {
        isIdempotentReplay: false,
        invoice,
        projection: await projectInvoice(invoice.id),
        customer,
        schedule: targetSchedule,
        session,
        org: targetOrg,
        claimToken,
        claimExpiresAt,
      }
    })

    // Generate VietQR URL (only if bankInfo is configured)
    const { invoice, customer, projection, schedule: enrolledSchedule, claimToken, claimExpiresAt } = result
    const statusAccess = signCheckoutStatus({ organizationId: session.organizationId, customerProfileId: customer.id, invoiceId: invoice.id, classSessionId: session.id }, statusSigningKey)

    const { qrUrl, bankInfo, paymentCode } = projection.paymentInstructions

    return NextResponse.json({
      bookingId: `BK_${invoice.id}`,
      invoiceId: invoice.id,
      paymentCode,
      qrUrl,
      amount: Number(invoice.amount),
      currency: invoice.currency,
      status: projection.invoice.status,
      fulfillment: projection.fulfillment,
      statusToken: statusAccess.token,
      statusTokenExpiresAt: statusAccess.expiresAt,
      bankInfo,
      identityVerification: {
        verified: isIdentityVerified,
        userId: verifiedUserId,
        claimToken: claimToken ?? null,
        claimExpiresAt: claimExpiresAt ? claimExpiresAt.toISOString() : null,
        message: isIdentityVerified
          ? 'Tài khoản hội viên đã được xác thực.'
          : 'Đơn hàng được ghi nhận dưới dạng Khách vãng lai (Guest). Vui lòng xác nhận qua đường dẫn bảo mật để liên kết vào tài khoản hội viên.',
      },
      customer: {
        id: customer.id,
        fullName: customer.fullName,
        email: customer.email,
        phone: customer.phone,
      },
      session: {
        id: session.id,
        name: enrolledSchedule.name,
        startsAt: session.startsAt.toISOString(),
        endsAt: session.endsAt.toISOString(),
      },
    }, { headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } })
  } catch (error: unknown) {
    if (error instanceof CheckoutStatusConfigurationError) return NextResponse.json({ error: 'Chưa thể tạo phiên đặt lớp. Vui lòng liên hệ studio.' }, { status: 503 })
    const err = error instanceof Error ? error : new Error(String(error))
    if (err.message.startsWith('CHECKOUT_REVIEW_REQUIRED:') || err.message.startsWith('CHECKOUT_ALREADY_OPEN:')) {
      const [code, ...message] = err.message.split(':')
      return NextResponse.json({ error: message.join(':').trim(), code }, { status: 409 })
    }
    if (err.message.startsWith('BOOKING_SESSION_') || err.message.startsWith('BOOKING_SCHEDULE_')) {
      const [code, ...message] = err.message.split(':')
      return NextResponse.json({ error: message.join(':').trim(), code }, { status: 409 })
    }
    if (err.message.startsWith('PRICING_NOT_CONFIGURED:')) {
      return NextResponse.json({ error: err.message.replace('PRICING_NOT_CONFIGURED: ', ''), code: 'PRICING_NOT_CONFIGURED' }, { status: 409 })
    }
    if (err.message.startsWith('CAPACITY_EXCEEDED:')) {
      return NextResponse.json({ error: err.message.replace('CAPACITY_EXCEEDED: ', '') }, { status: 400 })
    }
    if (err.message.startsWith('ALREADY_ENROLLED:')) {
      return NextResponse.json({ error: err.message.replace('ALREADY_ENROLLED: ', ''), code: 'ALREADY_ENROLLED' }, { status: 400 })
    }
    if (err.message.startsWith('INVALID_PROMO_CODE:')) {
      return NextResponse.json({ error: err.message.replace('INVALID_PROMO_CODE: ', '') }, { status: 400 })
    }
    if (err.message.startsWith('IDEMPOTENCY_CONFLICT:')) {
      return NextResponse.json({ error: err.message.replace('IDEMPOTENCY_CONFLICT: ', '') }, { status: 409 })
    }
    console.error('[Public Checkout API Error]:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
