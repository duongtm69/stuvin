/**
 * packages/marketing/src/trial-booking.service.ts
 *
 * Trial Booking & CRM Conversion Service (Khách tập thử & Chuyển đổi).
 * Tuân thủ nghiêm ngặt Domain-Driven Design (DDD) giữa các packages:
 * @stuvin/marketing, @stuvin/student, @stuvin/class, @stuvin/team.
 */

import { prisma, type TenantPrismaClient, type Prisma } from '@stuvin/db'
import type { EventBus } from '@stuvin/events'
import type { TenantContext } from './types.ts'
import {
  type BookTrialPayload,
  type BookTrialResult,
  ClassFullError,
  ClassSessionNotFoundError,
  ClassSessionNotAvailableError,
  LeadAlreadyConvertedError,
} from './trial.types.ts'

export class TrialBookingService {
  private readonly db: typeof prisma

  constructor(
    private readonly eventBus?: EventBus,
    tenantDb?: TenantPrismaClient,
  ) {
    this.db = (tenantDb as unknown as typeof prisma) ?? prisma
  }

  /**
   * bookTrialClass — Đăng ký tập thử cho khách hàng tiềm năng (Lead -> Shadow Student -> Enrollment -> StaffTask -> Event)
   * Toàn bộ quy trình chạy trong 1 Prisma Transaction duy nhất.
   */
  async bookTrialClass(
    ctx: TenantContext,
    payload: BookTrialPayload,
  ): Promise<BookTrialResult> {
    const { fullName, phoneNumber, classSessionId, trialSource, note } = payload

    const normalizedPhone = phoneNumber.trim().replace(/[\s.-]/g, '')
    const normalizedName = fullName.trim()

    return await this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      // ============================================================
      // 1. VALIDATION & CAPACITY RESOLUTION
      // ============================================================
      const classSession = await tx.classSession.findFirst({
        where: {
          id: classSessionId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      })

      if (!classSession) {
        throw new ClassSessionNotFoundError()
      }

      if (classSession.status !== 'SCHEDULED') {
        throw new ClassSessionNotAvailableError(
          `Ca học đang ở trạng thái "${classSession.status}", chỉ có thể đăng ký ca "SCHEDULED".`,
        )
      }

      const schedule = await tx.classSchedule.findFirst({
        where: {
          id: classSession.classScheduleId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      })

      const maxCapacity = schedule?.maxCapacity ?? 20

      const currentBookedCount = await tx.enrollment.count({
        where: {
          organizationId: ctx.organizationId,
          classSessionId: classSession.id,
          status: { in: ['BOOKED', 'ATTENDED', 'ACTIVE'] },
          deletedAt: null,
        },
      })

      if (currentBookedCount >= maxCapacity) {
        throw new ClassFullError()
      }

      // ============================================================
      // 2. LEAD & SHADOW STUDENT RESOLUTION (UPSERT LOGIC)
      // ============================================================
      let isNewLead = false
      let isNewStudent = false
      let resolvedStudentId = ''
      let resolvedLeadId = ''

      const existingLead = await tx.lead.findFirst({
        where: {
          organizationId: ctx.organizationId,
          OR: [{ phoneNumber: normalizedPhone }, { phone: normalizedPhone }],
          deletedAt: null,
        },
      })

      if (!existingLead) {
        // ---- Lead chưa tồn tại: Tạo mới CustomerProfile & Lead ----
        isNewStudent = true
        isNewLead = true

        const newCustomer = await tx.customerProfile.create({
          data: {
            organizationId: ctx.organizationId,
            fullName: normalizedName,
            phone: normalizedPhone,
            status: 'ACTIVE',
          },
        })
        resolvedStudentId = newCustomer.id

        // Resolve or create default pipeline stage
        let pipelineStageId: string
        const defaultStage = await tx.leadPipelineStage.findFirst({
          where: { organizationId: ctx.organizationId, deletedAt: null },
          orderBy: { position: 'asc' },
        })

        if (defaultStage) {
          pipelineStageId = defaultStage.id
        } else {
          const defaultPipeline = await tx.leadPipeline.create({
            data: {
              organizationId: ctx.organizationId,
              name: 'Trial Booking Pipeline',
              status: 'ACTIVE',
            },
          })
          const createdStage = await tx.leadPipelineStage.create({
            data: {
              organizationId: ctx.organizationId,
              pipelineId: defaultPipeline.id,
              name: 'Trial Booked',
              position: 1,
            },
          })
          pipelineStageId = createdStage.id
        }

        const newLead = await tx.lead.create({
          data: {
            organizationId: ctx.organizationId,
            fullName: normalizedName,
            displayName: normalizedName,
            phoneNumber: normalizedPhone,
            phone: normalizedPhone,
            source: trialSource ?? 'DIRECT',
            status: 'TRIAL_BOOKED',
            pipelineStageId,
            convertedCustomerProfileId: newCustomer.id,
          },
        })
        resolvedLeadId = newLead.id
      } else {
        // ---- Lead đã tồn tại: Kiểm tra trạng thái chuyển đổi & bảo đảm có CustomerProfile ----
        if (existingLead.status === 'CONVERTED' || existingLead.lifecycleStatus === 'CONVERTED') {
          throw new LeadAlreadyConvertedError()
        }

        resolvedLeadId = existingLead.id

        if (existingLead.convertedCustomerProfileId) {
          resolvedStudentId = existingLead.convertedCustomerProfileId
        } else {
          // Lead cũ chưa có customerProfile -> tìm theo phone hoặc tạo mới
          const existingCustomer = await tx.customerProfile.findFirst({
            where: {
              organizationId: ctx.organizationId,
              phone: normalizedPhone,
              deletedAt: null,
            },
          })

          if (existingCustomer) {
            resolvedStudentId = existingCustomer.id
          } else {
            isNewStudent = true
            const newCustomer = await tx.customerProfile.create({
              data: {
                organizationId: ctx.organizationId,
                fullName: normalizedName || existingLead.fullName || existingLead.displayName || 'Khách tập thử',
                phone: normalizedPhone,
                status: 'ACTIVE',
              },
            })
            resolvedStudentId = newCustomer.id
          }
        }

        // Cập nhật trạng thái Lead thành TRIAL_BOOKED
        await tx.lead.update({
          where: { id: existingLead.id },
          data: {
            status: 'TRIAL_BOOKED',
            convertedCustomerProfileId: resolvedStudentId,
            fullName: normalizedName || existingLead.fullName,
            displayName: normalizedName || existingLead.displayName,
            phoneNumber: normalizedPhone || existingLead.phoneNumber,
            phone: normalizedPhone || existingLead.phone,
            version: { increment: 1 },
          },
        })
      }

      // ============================================================
      // 3. BOOKING CREATION (BYPASS ENTITLEMENT)
      // ============================================================
      const enrollment = await tx.enrollment.create({
        data: {
          organizationId: ctx.organizationId,
          customerProfileId: resolvedStudentId,
          classScheduleId: classSession.classScheduleId,
          classSessionId: classSession.id,
          status: 'BOOKED',
          isTrial: true,
          trialSource: trialSource ?? 'DIRECT',
          pricingSourceType: 'TRIAL_OFFER',
          entitlementId: null, // Không trừ thẻ tập
          notes: note ?? null,
        },
      })

      // ============================================================
      // 4. TASK AUTOMATION (GIAO VIỆC CHO SALES / STAFF)
      // ============================================================
      // Thời hạn hoàn thành: Giờ kết thúc lớp + 2 tiếng
      const sessionEndTime = classSession.endsAt
      const taskDueDate = new Date(sessionEndTime.getTime() + 2 * 60 * 60 * 1000)

      let assignedStaffProfileId: string | null = null
      if (ctx.userId) {
        const staff = await tx.staffProfile.findFirst({
          where: {
            organizationId: ctx.organizationId,
            OR: [{ id: ctx.userId }, { userId: ctx.userId }],
            status: 'ACTIVE',
            deletedAt: null,
          },
        })
        if (staff) {
          assignedStaffProfileId = staff.id
        }
      }

      const className = schedule?.name ?? 'Lớp học'
      const staffTask = await tx.staffTask.create({
        data: {
          organizationId: ctx.organizationId,
          title: `Follow-up khách tập thử: ${normalizedName}`,
          description: `SĐT: ${normalizedPhone}. Ca học: ${className}. Nguồn: ${trialSource ?? 'N/A'}${note ? `. Ghi chú: ${note}` : ''}`,
          dueDate: taskDueDate,
          status: 'TODO',
          customerProfileId: resolvedStudentId,
          assigneeId: assignedStaffProfileId,
        },
      })

      // ============================================================
      // 5. EVENT DISPATCHING
      // ============================================================
      if (this.eventBus) {
        const eventPayload = {
          organizationId: ctx.organizationId,
          leadId: resolvedLeadId,
          studentId: resolvedStudentId,
          customerProfileId: resolvedStudentId,
          enrollmentId: enrollment.id,
          classSessionId: classSession.id,
          fullName: normalizedName,
          phoneNumber: normalizedPhone,
          trialSource: trialSource ?? undefined,
          bookedAt: new Date(),
        }

        await this.eventBus.publish({
          type: 'marketing.trial_booked',
          organizationId: ctx.organizationId,
          actorId: ctx.userId,
          timestamp: new Date(),
          payload: eventPayload,
        } as unknown as Parameters<typeof this.eventBus.publish>[0])
      }

      return {
        success: true,
        leadId: resolvedLeadId,
        studentId: resolvedStudentId,
        customerProfileId: resolvedStudentId,
        enrollmentId: enrollment.id,
        staffTaskId: staffTask.id,
        isNewLead,
        isNewStudent,
      }
    })
  }
}
