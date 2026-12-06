import { notFound } from 'next/navigation'
import { getLocale } from 'next-intl/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { CustomerProfileService } from '@stuvin/customer'
import { withTenantContext } from '@stuvin/db'
import { CustomerDetailClient } from './components/customer-detail-client'

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const locale = await getLocale()
  const isEn = locale === 'en'
  const webCtx = await requireTenant()
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) return null

  await requirePermission(session.user.id, webCtx.organizationId, 'customer.read')

  const { id } = await params

  let customer
  try {
    customer = await CustomerProfileService.getProfileById(webCtx.organizationId, id)
  } catch {
    notFound()
  }

  if (!customer) {
    notFound()
  }

  const orgId = webCtx.organizationId

  // Fetch real operational data from Prisma
  const [
    attendances,
    enrollments,
    appointments,
    entitlements,
    invoices,
    staffMembers,
    allTags,
    allStudents,
  ] = await withTenantContext(orgId, (tx) => Promise.all([
    tx.attendanceRecord.findMany({
      where: { customerProfileId: customer.id, organizationId: orgId },
      include: { classSession: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    tx.enrollment.findMany({
      where: { customerProfileId: customer.id, organizationId: orgId },
      include: { classSchedule: true, classSession: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    tx.appointment.findMany({
      where: {
        organizationId: orgId,
        OR: [{ customerProfileId: customer.id }, { customerId: customer.id }],
      },
      include: {
        offering: true,
        instructorProfile: { include: { staffProfile: true } },
        location: true,
      },
      orderBy: { startAt: 'desc' },
      take: 50,
    }),
    tx.entitlement.findMany({
      where: {
        organizationId: orgId,
        customerId: customer.id,
      },
      include: {
        offering: true,
        freezes: true,
      },
      orderBy: { createdAt: 'desc' },
    }),
    tx.invoice.findMany({
      where: {
        organizationId: orgId,
        customerProfileId: customer.id,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    tx.staffProfile.findMany({
      where: { organizationId: orgId, status: 'ACTIVE', deletedAt: null },
      select: { id: true, fullName: true, phone: true, email: true },
      orderBy: { fullName: 'asc' },
    }),
    tx.customerTagDefinition.findMany({
      where: { organizationId: orgId, deletedAt: null },
      orderBy: { name: 'asc' },
    }),
    tx.customerProfile.findMany({
      where: { organizationId: orgId, deletedAt: null, id: { not: customer.id } },
      select: { id: true, fullName: true, email: true, phone: true },
      take: 100,
    }),
  ]))

  // Serialize to JSON-safe primitives
  const serializedCustomer = {
    id: customer.id,
    code: customer.code || null,
    fullName: customer.fullName,
    preferredName: customer.preferredName || null,
    email: customer.email || null,
    phone: customer.phone || null,
    dateOfBirth: customer.dateOfBirth ? customer.dateOfBirth.toISOString() : null,
    gender: customer.gender || null,
    avatarUrl: customer.avatarUrl || null,
    locale: customer.locale,
    timezone: customer.timezone,
    status: customer.status,
    version: customer.version,
    createdAt: customer.createdAt.toISOString(),
    updatedAt: customer.updatedAt.toISOString(),
    tagAssignments: customer.tagAssignments.map((ta) => ({
      id: ta.id,
      tagId: ta.tagId,
      tag: {
        id: ta.tag.id,
        name: ta.tag.name,
        color: ta.tag.color,
      },
    })),
    customFieldValues: customer.customFieldValues.map((cf) => ({
      id: cf.id,
      valueText: cf.valueText || null,
      fieldDefinition: {
        label: cf.fieldDefinition.label,
        key: cf.fieldDefinition.key,
      },
    })),
    communicationPrefs: customer.communicationPrefs.map((cp) => ({
      id: cp.id,
      channel: cp.channel,
      consentState: cp.consentState,
    })),
    studentRelationships: [
      ...((customer as any).relationships || []).map((r: any) => ({
        id: r.id,
        relationshipType: r.relationshipType,
        isPrimaryContact: r.isPrimaryContact,
        isFinancialContact: r.isFinancialContact,
        student: {
          id: r.relatedCustomer?.id,
          fullName: r.relatedCustomer?.fullName || (isEn ? 'Dependent' : 'Người phụ thuộc'),
          email: r.relatedCustomer?.email || null,
          phone: r.relatedCustomer?.phone || null,
          status: r.relatedCustomer?.status || 'ACTIVE',
        },
      })),
      ...((customer as any).relatedRelationships || []).map((r: any) => ({
        id: r.id,
        relationshipType: r.relationshipType,
        isPrimaryContact: r.isPrimaryContact,
        isFinancialContact: r.isFinancialContact,
        student: {
          id: r.customer?.id,
          fullName: r.customer?.fullName || (isEn ? 'Contact' : 'Người liên hệ'),
          email: r.customer?.email || null,
          phone: r.customer?.phone || null,
          status: r.customer?.status || 'ACTIVE',
        },
      })),
    ],
    notes: customer.notes.map((n) => ({
      id: n.id,
      body: n.body,
      authorName: n.authorName,
      isSensitive: n.isSensitive,
      createdAt: n.createdAt.toISOString(),
    })),
    timelineEvents: customer.timelineEvents.map((te) => ({
      id: te.id,
      eventType: te.eventType,
      occurredAt: te.occurredAt.toISOString(),
      payload: (te.payload as Record<string, unknown>) || null,
    })),
  }

  const serializedEntitlements = entitlements.map((e) => ({
    id: e.id,
    status: e.status,
    remainingCredits: e.remainingCredits,
    initialCredits: e.initialCredits,
    validFrom: e.validFrom ? e.validFrom.toISOString() : null,
    validUntil: e.validUntil ? e.validUntil.toISOString() : null,
    autoRenew: e.autoRenew,
    renewalInterval: e.renewalInterval,
    createdAt: e.createdAt.toISOString(),
    offering: {
      id: e.offering.id,
      name: e.offering.name,
      type: e.offering.type,
    },
  }))

  const serializedInvoices = invoices.map((inv) => ({
    id: inv.id,
    amount: Number(inv.amount),
    status: inv.status,
    createdAt: inv.createdAt.toISOString(),
    description: inv.description || null,
  }))

  const serializedAppointments = appointments.map((apt) => ({
    id: apt.id,
    status: apt.status,
    startAt: apt.startAt.toISOString(),
    endAt: apt.endAt.toISOString(),
    durationMinutes: apt.durationMinutes,
    offering: {
      id: apt.offering.id,
      name: apt.offering.name,
    },
    teacher: {
      id: apt.instructorProfile?.id || (apt as any).teacher?.id || '',
      fullName: apt.instructorProfile?.staffProfile?.fullName || (apt as any).teacher?.fullName || (isEn ? 'Instructor' : 'Huấn luyện viên'),
    },
    location: {
      id: apt.location.id,
      name: apt.location.name,
    },
  }))

  const serializedAttendances = attendances.map((att) => ({
    id: att.id,
    status: att.status,
    checkInTime: att.checkInTime ? att.checkInTime.toISOString() : null,
    createdAt: att.createdAt.toISOString(),
    classSession: att.classSession
      ? {
          id: att.classSession.id,
          startsAt: att.classSession.startsAt.toISOString(),
          endsAt: att.classSession.endsAt.toISOString(),
        }
      : null,
  }))

  const serializedEnrollments = enrollments.map((enr) => ({
    id: enr.id,
    createdAt: enr.createdAt.toISOString(),
    classSchedule: enr.classSchedule ? { id: enr.classSchedule.id, name: enr.classSchedule.name } : null,
    classSession: enr.classSession
      ? {
          id: enr.classSession.id,
          startsAt: enr.classSession.startsAt.toISOString(),
          endsAt: enr.classSession.endsAt.toISOString(),
        }
      : null,
  }))

  return (
    <CustomerDetailClient
      customer={serializedCustomer}
      entitlements={serializedEntitlements}
      invoices={serializedInvoices}
      appointments={serializedAppointments}
      attendances={serializedAttendances}
      enrollments={serializedEnrollments}
      staffMembers={staffMembers}
      allTags={allTags}
      allStudents={allStudents}
      isEn={isEn}
    />
  )
}
