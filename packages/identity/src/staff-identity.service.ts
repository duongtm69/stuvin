/**
 * packages/identity/src/staff-identity.service.ts
 *
 * STUVIN Parity — Unified Staff & Instructor Identity Service
 *
 * In canonical R3-B architecture, StaffProfile is the primary identity,
 * with InstructorProfile as an optional 1:1 teaching specialization.
 */

import { prisma } from '@stuvin/db'

export interface UnifiedStaffIdentity {
  userId?: string | null
  organizationId: string
  fullName: string
  email: string
  phone?: string | null
  teacherId?: string | null
  staffProfileId?: string | null
  instructorProfileId?: string | null
  status: string
  isInstructor: boolean
  hourlyRate?: number | null
  specialties?: string[]
}

export class StaffIdentityService {
  /**
   * Resolves a canonical staff identity from either userId, teacherId, or staffProfileId.
   */
  async resolveStaffIdentity(
    organizationId: string,
    query: { userId?: string; teacherId?: string; staffProfileId?: string },
  ): Promise<UnifiedStaffIdentity | null> {
    const { userId, teacherId, staffProfileId } = query

    // 1. Try finding via StaffProfile first (canonical model)
    if (staffProfileId || userId) {
      const staff = await prisma.staffProfile.findFirst({
        where: {
          organizationId,
          ...(staffProfileId ? { id: staffProfileId } : {}),
          ...(userId ? { userId } : {}),
          deletedAt: null,
        },
        include: {
          instructorProfile: true,
        },
      })

      if (staff) {
        return {
          userId: staff.userId,
          organizationId: staff.organizationId,
          fullName: staff.fullName,
          email: staff.email || '',
          phone: staff.phone,
          teacherId: staff.instructorProfile?.legacyTeacherId || staff.instructorProfile?.id || null,
          staffProfileId: staff.id,
          instructorProfileId: staff.instructorProfile?.id || null,
          status: staff.status,
          isInstructor: !!staff.instructorProfile,
          specialties: staff.instructorProfile?.specialties || [],
        }
      }
    }

    // 2. Try finding via InstructorProfile (or legacyTeacherId)
    if (teacherId) {
      const instructor = await prisma.instructorProfile.findFirst({
        where: {
          organizationId,
          OR: [
            { id: teacherId },
            { legacyTeacherId: teacherId },
          ],
          deletedAt: null,
        },
        include: { staffProfile: true },
      })

      if (instructor) {
        return {
          userId: instructor.userId || instructor.staffProfile?.userId || null,
          organizationId: instructor.organizationId,
          fullName: instructor.staffProfile?.fullName || instructor.fullName,
          email: instructor.staffProfile?.email || '',
          phone: instructor.staffProfile?.phone || null,
          teacherId: instructor.legacyTeacherId || instructor.id,
          staffProfileId: instructor.staffProfileId || null,
          instructorProfileId: instructor.id,
          status: instructor.status,
          isInstructor: true,
          specialties: instructor.specialties || [],
        }
      }
    }

    return null
  }

  /**
   * Links a legacy Teacher record to an InstructorProfile record to prevent desynchronization.
   */
  async linkTeacherAndInstructor(
    organizationId: string,
    teacherId: string,
    instructorProfileId: string,
  ): Promise<void> {
    await prisma.instructorProfile.updateMany({
      where: { id: instructorProfileId, organizationId },
      data: { legacyTeacherId: teacherId },
    })
  }

  /**
   * Returns all active instructors for a studio across both models, deduplicated.
   */
  async listStudioInstructors(organizationId: string): Promise<UnifiedStaffIdentity[]> {
    const instructorProfiles = await prisma.instructorProfile.findMany({
      where: { organizationId, deletedAt: null, status: 'ACTIVE' },
      include: { staffProfile: true },
    })

    return instructorProfiles.map((ip) => ({
      userId: ip.userId || ip.staffProfile?.userId || null,
      organizationId: ip.organizationId,
      fullName: ip.staffProfile?.fullName || ip.fullName || 'HLV',
      email: ip.staffProfile?.email || '',
      phone: ip.staffProfile?.phone || null,
      teacherId: ip.legacyTeacherId || ip.id,
      staffProfileId: ip.staffProfileId,
      instructorProfileId: ip.id,
      status: ip.status,
      isInstructor: true,
      specialties: ip.specialties || [],
    }))
  }
}
