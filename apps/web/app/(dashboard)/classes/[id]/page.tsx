import { notFound } from 'next/navigation'
import { getLocale } from 'next-intl/server'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { headers } from 'next/headers'
import { withTenantContext } from '@stuvin/db'
import Link from 'next/link'
import {
  ArrowLeft,
  Calendar,
  Clock,
  Users,
  Money,
  ChalkboardTeacher,
  MapPin,
  Buildings,
} from '@phosphor-icons/react/dist/ssr'
import { StatusBadge } from '@/components/ui/status-badge'
import { formatMoney } from '@/lib/money'

export default async function ClassDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const webCtx = await requireTenant()
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) return null

  await requirePermission(session.user.id, webCtx.organizationId, 'class.read')

  const locale = await getLocale()
  const isVi = locale !== 'en'

  const { id } = await params

  const { classSchedule, teacher, studentMap } = await withTenantContext(
    webCtx.organizationId,
    async (tx) => {
      let schedule = await tx.classSchedule.findFirst({
        where: {
          id,
          organizationId: webCtx.organizationId,
          deletedAt: null,
        },
        include: {
          location: true,
          room: true,
          enrollments: {
            where: { deletedAt: null },
            orderBy: { createdAt: 'desc' },
          },
        },
      })

      if (!schedule) {
        const sessionRecord = await tx.classSession.findFirst({
          where: { id, organizationId: webCtx.organizationId, deletedAt: null },
          select: { classScheduleId: true },
        })
        if (sessionRecord?.classScheduleId) {
          schedule = await tx.classSchedule.findFirst({
            where: {
              id: sessionRecord.classScheduleId,
              organizationId: webCtx.organizationId,
              deletedAt: null,
            },
            include: {
              location: true,
              room: true,
              enrollments: {
                where: { deletedAt: null },
                orderBy: { createdAt: 'desc' },
              },
            },
          })
        }
      }

      if (!schedule) {
        return { classSchedule: null, teacher: null, studentMap: new Map() }
      }

      // Instructor/Teacher details
      const instructorId = schedule.instructorProfileId
      const instructor = instructorId
        ? await tx.instructorProfile.findFirst({
            where: { id: instructorId, organizationId: webCtx.organizationId },
            include: { staffProfile: true },
          })
        : null
      const resolvedTeacher = instructor
        ? {
            id: instructor.id,
            fullName: instructor.staffProfile?.fullName ?? instructor.fullName ?? (isVi ? 'Huấn luyện viên' : 'Instructor'),
            phone: instructor.staffProfile?.phone ?? null,
            email: instructor.staffProfile?.email ?? null,
          }
        : null

      // Fetch enrolled participants (CustomerProfile)
      const participantIds = schedule.enrollments.map((e) => e.customerProfileId).filter(Boolean)
      const customers = await tx.customerProfile.findMany({
        where: { id: { in: participantIds }, organizationId: webCtx.organizationId },
        select: { id: true, fullName: true, phone: true, email: true, status: true },
      })
      const resolvedStudentMap = new Map(customers.map((s) => [s.id, s]))

      return { classSchedule: schedule, teacher: resolvedTeacher, studentMap: resolvedStudentMap }
    },
  )

  if (!classSchedule) {
    notFound()
  }

  return (
    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Top Header & Breadcrumb */}
      <div>
        <div style={{ marginBottom: '12px' }}>
          <Link
            href="/classes"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              fontFamily: 'var(--font-inter)',
              fontSize: '13px',
              fontWeight: 500,
              color: 'var(--color-text-secondary)',
              textDecoration: 'none',
            }}
          >
            <ArrowLeft size={16} />
            {isVi ? 'Quay lại danh sách Lớp học' : 'Back to Classes'}
          </Link>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h1
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '24px',
                  fontWeight: 700,
                  color: 'var(--color-text-primary)',
                  margin: 0,
                  letterSpacing: '-0.01em',
                }}
              >
                {classSchedule.name}
              </h1>
              <StatusBadge
                status={classSchedule.status}
                label={
                  classSchedule.status === 'SCHEDULED'
                    ? (isVi ? 'Sắp diễn ra' : 'Scheduled')
                    : classSchedule.status === 'ONGOING'
                    ? (isVi ? 'Đang diễn ra' : 'Ongoing')
                    : classSchedule.status === 'COMPLETED'
                    ? (isVi ? 'Đã kết thúc' : 'Completed')
                    : (isVi ? 'Đã hủy' : 'Cancelled')
                }
              />
            </div>
            {classSchedule.description && (
              <p
                style={{
                  fontFamily: 'var(--font-inter)',
                  fontSize: '13.5px',
                  color: 'var(--color-text-secondary)',
                  margin: '6px 0 0',
                }}
              >
                {classSchedule.description}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Grid Layout */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: '20px' }}>
        {/* Left Column: Schedule & Teacher Info (4 cols) */}
        <div style={{ gridColumn: 'span 12', display: 'flex', flexDirection: 'column', gap: '20px' }} className="lg:col-span-4">
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: '12px',
              boxShadow: 'var(--shadow-card, 0 1px 3px rgba(0,0,0,0.05))',
              padding: '20px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontFamily: 'var(--font-manrope)',
                fontSize: '15px',
                fontWeight: 700,
                color: 'var(--color-text-primary)',
                marginBottom: '16px',
                borderBottom: '1px solid var(--color-border)',
                paddingBottom: '10px',
              }}
            >
              <Calendar size={18} color="var(--color-primary)" />
              {isVi ? 'Thông tin lịch học' : 'Schedule Information'}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--color-text-secondary)' }}>
                <Clock size={16} />
                <span style={{ color: 'var(--color-text-primary)', fontWeight: 500 }}>
                  {new Date(classSchedule.startAt).toLocaleTimeString(isVi ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' })} -{' '}
                  {new Date(classSchedule.endAt).toLocaleTimeString(isVi ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>

              {teacher && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--color-text-secondary)' }}>
                  <ChalkboardTeacher size={16} />
                  <span style={{ color: 'var(--color-text-primary)', fontWeight: 500 }}>
                    {isVi ? 'Giảng viên:' : 'Instructor:'} <Link href={`/teachers/${teacher.id}`} style={{ color: 'var(--color-primary)', textDecoration: 'none' }}>{teacher.fullName}</Link>
                  </span>
                </div>
              )}

              {classSchedule.location && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--color-text-secondary)' }}>
                  <MapPin size={16} />
                  <span style={{ color: 'var(--color-text-primary)', fontWeight: 500 }}>
                    {isVi ? 'Cơ sở:' : 'Location:'} {classSchedule.location.name}
                  </span>
                </div>
              )}

              {classSchedule.room && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--color-text-secondary)' }}>
                  <Buildings size={16} />
                  <span style={{ color: 'var(--color-text-primary)', fontWeight: 500 }}>
                    {isVi ? 'Phòng học:' : 'Room:'} {classSchedule.room.name}
                  </span>
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--color-text-secondary)' }}>
                <Users size={16} />
                <span style={{ color: 'var(--color-text-primary)', fontWeight: 500 }}>
                  {isVi ? 'Sĩ số:' : 'Capacity:'} {classSchedule.enrollments.length} / {classSchedule.maxCapacity || (isVi ? 'Không giới hạn' : 'Unlimited')}
                </span>
              </div>

              {classSchedule.enrollmentFeeAmount && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--color-text-secondary)' }}>
                  <Money size={16} />
                  <span style={{ color: 'var(--color-text-primary)', fontWeight: 500 }}>
                    {isVi ? 'Học phí:' : 'Tuition:'} {formatMoney(Number(classSchedule.enrollmentFeeAmount), classSchedule.enrollmentFeeCurrency || 'VND', isVi ? 'vi' : 'en')}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Enrolled Students (8 cols) */}
        <div style={{ gridColumn: 'span 12', display: 'flex', flexDirection: 'column', gap: '20px' }} className="lg:col-span-8">
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: '12px',
              boxShadow: 'var(--shadow-card, 0 1px 3px rgba(0,0,0,0.05))',
              padding: '20px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontFamily: 'var(--font-manrope)',
                fontSize: '15px',
                fontWeight: 700,
                color: 'var(--color-text-primary)',
                marginBottom: '16px',
                borderBottom: '1px solid var(--color-border)',
                paddingBottom: '10px',
              }}
            >
              <Users size={18} color="var(--color-primary)" />
              {isVi
                ? `Danh sách học viên đã đăng ký (${classSchedule.enrollments.length})`
                : `Enrolled Students (${classSchedule.enrollments.length})`}
            </div>

            {classSchedule.enrollments.length === 0 ? (
              <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', margin: '10px 0' }}>
                {isVi ? 'Chưa có học viên nào đăng ký lớp này.' : 'No students enrolled in this class yet.'}
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {classSchedule.enrollments.map((enr) => {
                  const student = studentMap.get(enr.customerProfileId)
                  return (
                    <div
                      key={enr.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--color-surface-raised)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <div>
                        {student ? (
                          <Link
                            href={`/customers`}
                            style={{
                              fontSize: '14px',
                              fontWeight: 600,
                              color: 'var(--color-primary)',
                              textDecoration: 'none',
                            }}
                          >
                            {student.fullName}
                          </Link>
                        ) : (
                          <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                            {isVi ? `Học viên #${enr.customerProfileId}` : `Student #${enr.customerProfileId}`}
                          </span>
                        )}
                        <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                          {student?.phone || ''} {student?.email ? `• ${student.email}` : ''}
                        </p>
                      </div>

                      <StatusBadge
                        status={enr.status}
                        label={
                          enr.status === 'ACTIVE'
                            ? (isVi ? 'Đang học' : 'Active')
                            : enr.status === 'WAITLISTED'
                            ? (isVi ? 'Danh sách chờ' : 'Waitlisted')
                            : (isVi ? 'Đã hủy' : 'Cancelled')
                        }
                      />
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
