import type { TenantPrismaClient, AppointmentStatus } from "@stuvin/db";

export interface OverlapCheckParams {
  organizationId: string;
  startAt: Date;
  endAt: Date;
  instructorProfileId?: string | undefined;
  teacherId?: string | undefined;
  locationId?: string | undefined;
  roomId?: string | null | undefined;
  resourceIds?: string[] | undefined;
  excludeAppointmentId?: string | undefined;
  excludeClassSessionId?: string | undefined;
}

export interface OverlapCheckResult {
  hasOverlap: boolean;
  conflictType?: "TEACHER" | "ROOM" | "RESOURCE" | undefined;
  conflictEntityId?: string | undefined;
  conflictingAppointmentId?: string | undefined;
  reason?: string | undefined;
}

export class OverlapValidator {
  constructor(private readonly db: TenantPrismaClient) {}

  /**
   * Evaluates if two half-open intervals [A_start, A_end) and [B_start, B_end) overlap.
   */
  static intervalsOverlap(
    aStart: Date,
    aEnd: Date,
    bStart: Date,
    bEnd: Date,
  ): boolean {
    return aStart < bEnd && bStart < aEnd;
  }

  /**
   * Validates if the requested slot causes any overlap with existing active appointments
   * or class sessions for the instructor/teacher, room, or assigned resources.
   */
  async checkOverlaps(params: OverlapCheckParams): Promise<OverlapCheckResult> {
    const activeStatuses: AppointmentStatus[] = [
      "REQUESTED",
      "HELD",
      "CONFIRMED",
    ];
    const now = new Date();

    // 1. Check Instructor/Teacher Overlap (if specified)
    const effectiveInstructorId =
      params.instructorProfileId ?? params.teacherId;
    if (effectiveInstructorId) {
      const teacherAppointments = this.db.appointment?.findMany
        ? await this.db.appointment.findMany({
            where: {
              organizationId: params.organizationId,
              instructorProfileId: effectiveInstructorId,
              status: { in: activeStatuses },
              deletedAt: null,
              ...(params.excludeAppointmentId && {
                id: { not: params.excludeAppointmentId },
              }),
              startAt: { lt: params.endAt },
              endAt: { gt: params.startAt },
            },
          })
        : [];

      // Filter out expired HELD appointments
      const validTeacherConflict = teacherAppointments.find((app) => {
        if (
          app.status === "HELD" &&
          app.holdExpiresAt &&
          app.holdExpiresAt <= now
        ) {
          return false;
        }
        return true;
      });

      if (validTeacherConflict) {
        return {
          hasOverlap: true,
          conflictType: "TEACHER",
          conflictEntityId: effectiveInstructorId,
          conflictingAppointmentId: validTeacherConflict.id,
          reason: `Teacher is already booked for appointment ${validTeacherConflict.id} from ${validTeacherConflict.startAt.toISOString()} to ${validTeacherConflict.endAt.toISOString()}`,
        };
      }

      // Cross-model check: verify if instructor has an overlapping active ClassSession
      if (this.db.classSession?.findMany) {
        const classSessions = await this.db.classSession.findMany({
          where: {
            organizationId: params.organizationId,
            deletedAt: null,
            status: { not: "CANCELLED" },
            startsAt: { lt: params.endAt },
            endsAt: { gt: params.startAt },
            ...(params.excludeClassSessionId && {
              id: { not: params.excludeClassSessionId },
            }),
          },
        });

        if (classSessions.length > 0) {
          const scheduleIds = [
            ...new Set(classSessions.map((s) => s.classScheduleId)),
          ];
          const schedules = await this.db.classSchedule.findMany({
            where: {
              id: { in: scheduleIds },
              organizationId: params.organizationId,
              deletedAt: null,
              status: { in: ["SCHEDULED", "ONGOING"] },
            },
            select: { id: true, instructorProfileId: true },
          });
          const scheduleMap = new Map(
            schedules.map((s) => [s.id, s.instructorProfileId]),
          );

          for (const s of classSessions) {
            if (!scheduleMap.has(s.classScheduleId)) continue;
            const assignedInstructor =
              s.overrideInstructorProfileId ??
              scheduleMap.get(s.classScheduleId);
            if (assignedInstructor === effectiveInstructorId) {
              return {
                hasOverlap: true,
                conflictType: "TEACHER",
                conflictEntityId: effectiveInstructorId,
                conflictingAppointmentId: s.id,
                reason: `Teacher is already assigned to class session ${s.id} from ${s.startsAt.toISOString()} to ${s.endsAt.toISOString()}`,
              };
            }
          }
        }
      }
    }

    // 2. Check Room Overlap (if room is assigned)
    if (params.roomId) {
      const roomAppointments = this.db.appointment?.findMany
        ? await this.db.appointment.findMany({
            where: {
              organizationId: params.organizationId,
              roomId: params.roomId,
              status: { in: activeStatuses },
              deletedAt: null,
              ...(params.excludeAppointmentId && {
                id: { not: params.excludeAppointmentId },
              }),
              startAt: { lt: params.endAt },
              endAt: { gt: params.startAt },
            },
          })
        : [];

      const validRoomConflict = roomAppointments.find((app) => {
        if (
          app.status === "HELD" &&
          app.holdExpiresAt &&
          app.holdExpiresAt <= now
        ) {
          return false;
        }
        return true;
      });

      if (validRoomConflict) {
        return {
          hasOverlap: true,
          conflictType: "ROOM",
          conflictEntityId: params.roomId,
          conflictingAppointmentId: validRoomConflict.id,
          reason: `Room ${params.roomId} is already booked for appointment ${validRoomConflict.id} from ${validRoomConflict.startAt.toISOString()} to ${validRoomConflict.endAt.toISOString()}`,
        };
      }

      // Cross-model check: verify if room has an overlapping active ClassSession
      if (this.db.classSession?.findMany) {
        const classSessions = await this.db.classSession.findMany({
          where: {
            organizationId: params.organizationId,
            deletedAt: null,
            status: { not: "CANCELLED" },
            startsAt: { lt: params.endAt },
            endsAt: { gt: params.startAt },
            ...(params.excludeClassSessionId && {
              id: { not: params.excludeClassSessionId },
            }),
          },
        });

        if (classSessions.length > 0) {
          const scheduleIds = [
            ...new Set(classSessions.map((s) => s.classScheduleId)),
          ];
          const schedules = await this.db.classSchedule.findMany({
            where: {
              id: { in: scheduleIds },
              organizationId: params.organizationId,
              deletedAt: null,
              status: { in: ["SCHEDULED", "ONGOING"] },
            },
            select: { id: true, roomId: true },
          });
          const scheduleMap = new Map(
            schedules.map((s) => [s.id, s.roomId]),
          );

          for (const s of classSessions) {
            if (!scheduleMap.has(s.classScheduleId)) continue;
            const assignedRoom =
              s.overrideRoomId ?? scheduleMap.get(s.classScheduleId);
            if (assignedRoom === params.roomId) {
              return {
                hasOverlap: true,
                conflictType: "ROOM",
                conflictEntityId: params.roomId,
                conflictingAppointmentId: s.id,
                reason: `Room ${params.roomId} is already booked for class session ${s.id} from ${s.startsAt.toISOString()} to ${s.endsAt.toISOString()}`,
              };
            }
          }
        }
      }
    }

    // 3. Check Resource Overlaps (if resources are assigned)
    if (params.resourceIds && params.resourceIds.length > 0) {
      const resourceAppointments = await this.db.appointmentResource.findMany({
        where: {
          organizationId: params.organizationId,
          resourceId: { in: params.resourceIds },
          ...(params.excludeAppointmentId && {
            appointmentId: { not: params.excludeAppointmentId },
          }),
          appointment: {
            status: { in: activeStatuses },
            deletedAt: null,
            startAt: { lt: params.endAt },
            endAt: { gt: params.startAt },
          },
        },
        include: {
          appointment: true,
        },
      });

      const validResourceConflict = resourceAppointments.find((ar) => {
        if (
          ar.appointment.status === "HELD" &&
          ar.appointment.holdExpiresAt &&
          ar.appointment.holdExpiresAt <= now
        ) {
          return false;
        }
        return true;
      });

      if (validResourceConflict) {
        return {
          hasOverlap: true,
          conflictType: "RESOURCE",
          conflictEntityId: validResourceConflict.resourceId,
          conflictingAppointmentId: validResourceConflict.appointmentId,
          reason: `Resource ${validResourceConflict.resourceId} is already booked for appointment ${validResourceConflict.appointmentId}`,
        };
      }
    }

    return { hasOverlap: false };
  }
}

export const ScheduleConflictEngine = OverlapValidator;
export type ScheduleConflictEngine = OverlapValidator;
