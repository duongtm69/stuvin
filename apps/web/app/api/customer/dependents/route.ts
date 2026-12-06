/**
 * apps/web/app/api/customer/dependents/route.ts
 *
 * STUVIN Parity — Family & Dependents Management Engine
 *
 * Allows a customer to:
 * 1. GET /api/customer/dependents: View themselves and all linked dependents/family members
 * 2. POST /api/customer/dependents: Add a dependent (child, spouse, family member) for class bookings
 */

import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma as prisma, type CustomerRelationshipType } from '@stuvin/db'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Vui lòng đăng nhập' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    let organizationId = searchParams.get('organizationId')

    const userCustomerProfiles = await prisma.customerProfile.findMany({
      where: { userId: session.user.id, deletedAt: null },
      select: { organizationId: true },
    })
    const enrolledOrgIds = Array.from(new Set(userCustomerProfiles.map((p) => p.organizationId)))

    if (organizationId && !enrolledOrgIds.includes(organizationId)) {
      return NextResponse.json(
        { error: 'Bạn không có quyền truy cập studio này', code: 'STUDIO_ACCESS_DENIED' },
        { status: 403 },
      )
    }

    if (!organizationId) {
      organizationId = enrolledOrgIds[0] || null
      if (!organizationId) {
        return NextResponse.json({ self: null, dependents: [] })
      }
    }

    // Resolve CustomerProfile
    const customerProfile = await prisma.customerProfile.findFirst({
      where: {
        organizationId,
        userId: session.user.id,
        deletedAt: null,
      },
      include: {
        relationships: {
          where: { deletedAt: null },
          include: {
            relatedCustomer: true,
          },
        },
      },
    })

    if (!customerProfile) {
      return NextResponse.json({
        self: null,
        dependents: [],
      })
    }

    const dependents = (customerProfile.relationships || [])
      .filter((rel) => rel.relatedCustomerId !== customerProfile.id)
      .map((rel) => ({
        relationshipId: rel.id,
        relationshipType: rel.relationshipType,
        isPrimaryContact: rel.isPrimaryContact,
        isEmergencyContact: rel.isEmergencyContact,
        isFinancialContact: rel.isFinancialContact,
        student: {
          id: rel.relatedCustomer.id,
          fullName: rel.relatedCustomer.fullName,
          dateOfBirth: rel.relatedCustomer.dateOfBirth,
          gender: rel.relatedCustomer.gender,
          phone: rel.relatedCustomer.phone,
          status: rel.relatedCustomer.status,
        },
      }))

    return NextResponse.json({
      self: {
        studentId: customerProfile.id,
        fullName: customerProfile.fullName,
        email: customerProfile.email,
        phone: customerProfile.phone,
      },
      dependents,
    })
  } catch (error) {
    console.error('[API /api/customer/dependents GET Error]:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Vui lòng đăng nhập' }, { status: 401 })
    }

    const body = await req.json().catch(() => ({}))
    const {
      organizationId: reqOrgId,
      fullName,
      dateOfBirth,
      gender,
      relationshipType = 'PARENT', // From parent to child perspective
    } = body

    if (!fullName || typeof fullName !== 'string' || !fullName.trim()) {
      return NextResponse.json({ error: 'Vui lòng nhập họ và tên của con/người phụ thuộc' }, { status: 400 })
    }

    const userCustomerProfiles = await prisma.customerProfile.findMany({
      where: { userId: session.user.id, deletedAt: null },
      select: { organizationId: true },
    })
    const enrolledOrgIds = Array.from(new Set(userCustomerProfiles.map((p) => p.organizationId)))

    if (reqOrgId && !enrolledOrgIds.includes(reqOrgId)) {
      return NextResponse.json(
        { error: 'Bạn không có quyền truy cập studio này', code: 'STUDIO_ACCESS_DENIED' },
        { status: 403 },
      )
    }

    let organizationId = reqOrgId
    if (!organizationId) {
      organizationId = enrolledOrgIds[0] || null
      if (!organizationId) {
        return NextResponse.json(
          { error: 'Bạn chưa có hồ sơ khách hàng tại studio nào', code: 'NO_ENROLLED_STUDIO' },
          { status: 400 },
        )
      }
    }

    // Resolve or create CustomerProfile for the guardian/caller
    let customerProfile = await prisma.customerProfile.findFirst({
      where: {
        organizationId,
        userId: session.user.id,
        deletedAt: null,
      },
    })

    if (!customerProfile) {
      customerProfile = await prisma.customerProfile.create({
        data: {
          organizationId,
          userId: session.user.id,
          fullName: session.user.name || 'Phụ huynh',
          email: session.user.email || `guardian_${session.user.id}@stuvin.local`,
          phone: '0900000000',
          status: 'ACTIVE',
        },
      })
    }

    // Create Dependent CustomerProfile record + CustomerRelationship in a transaction
    const parsedDob = dateOfBirth ? new Date(dateOfBirth) : null
    const validRelType: CustomerRelationshipType =
      relationshipType === 'SPOUSE'
        ? 'SPOUSE'
        : relationshipType === 'GUARDIAN'
        ? 'GUARDIAN'
        : relationshipType === 'OTHER'
        ? 'OTHER'
        : 'PARENT'

    const result = await prisma.$transaction(async (tx) => {
      // 1. Create canonical Dependent CustomerProfile (userId: null)
      const dependentProfile = await tx.customerProfile.create({
        data: {
          organizationId,
          userId: null,
          fullName: fullName.trim(),
          dateOfBirth: parsedDob,
          gender: gender || null,
          status: 'ACTIVE',
        },
      })

      // 2. Create canonical CustomerRelationship
      const relationship = await tx.customerRelationship.create({
        data: {
          organizationId,
          customerId: customerProfile.id,
          relatedCustomerId: dependentProfile.id,
          relationshipType: validRelType,
          isPrimaryContact: false,
          isEmergencyContact: true,
          isFinancialContact: true,
        },
      })

      // 3. Timeline event
      await tx.customerTimelineEvent.create({
        data: {
          organizationId,
          customerId: customerProfile.id,
          eventType: 'DEPENDENT_ADDED',
          sourceDomain: 'customer',
          sourceEntityId: dependentProfile.id,
          actorUserId: session.user.id,
          actorName: customerProfile.fullName,
          idempotencyKey: `dep_add_${customerProfile.id}_${dependentProfile.id}`,
          payload: {
            title: `Đã thêm hồ sơ người phụ thuộc: ${dependentProfile.fullName}`,
            description: `Quan hệ: ${validRelType}`,
            studentId: dependentProfile.id,
            studentName: dependentProfile.fullName,
            relationshipType: validRelType,
          },
        },
      }).catch(() => {})

      return {
        profile: dependentProfile,
        relationship,
      }
    })

    return NextResponse.json(
      {
        success: true,
        message: `Đã tạo hồ sơ cho ${result.profile.fullName} thành công!`,
        dependent: {
          relationshipId: result.relationship.id,
          relationshipType: result.relationship.relationshipType,
          student: {
            id: result.profile.id,
            fullName: result.profile.fullName,
            dateOfBirth: result.profile.dateOfBirth,
            gender: result.profile.gender,
          },
        },
      },
      { status: 201 },
    )
  } catch (error) {
    console.error('[API /api/customer/dependents POST Error]:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
