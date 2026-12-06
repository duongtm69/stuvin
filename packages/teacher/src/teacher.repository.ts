/**
 * teacher.repository.ts — Data access layer for the Teacher domain (Compatibility Shim)
 *
 * Backed by InstructorProfile & StaffProfile in canonical R3-B architecture.
 */

import type { TenantPrismaClient } from '@stuvin/db'
import type {
  TenantContext,
  Teacher,
  CreateTeacherInput,
  UpdateTeacherInput,
  ListTeachersInput,
  PaginatedResult,
} from './teacher.types.ts'

function mapInstructorToTeacher(inst: any): Teacher {
  return {
    id: inst.id,
    organizationId: inst.organizationId,
    userId: inst.userId || inst.staffProfile?.userId || null,
    fullName: inst.staffProfile?.fullName || inst.fullName,
    phone: inst.staffProfile?.phone || null,
    email: inst.staffProfile?.email || null,
    avatarUrl: inst.staffProfile?.avatarUrl || null,
    bio: inst.bio || null,
    specialties: inst.specialties || [],
    hourlyRate: null,
    status: inst.status === 'ARCHIVED' ? 'INACTIVE' : (inst.status || 'ACTIVE'),
    notes: null,
    createdAt: inst.createdAt,
    updatedAt: inst.updatedAt,
    deletedAt: inst.deletedAt || null,
    deletedBy: inst.deletedBy || null,
  }
}

export class TeacherRepository {
  constructor(private readonly db: TenantPrismaClient) {}

  async findById(ctx: TenantContext, id: string): Promise<Teacher | null> {
    const inst = await this.db.instructorProfile.findFirst({
      where: {
        organizationId: ctx.organizationId,
        OR: [{ id }, { legacyTeacherId: id }],
        deletedAt: null,
      },
      include: {
        staffProfile: true,
      },
    })
    return inst ? mapInstructorToTeacher(inst) : null
  }

  async findMany(
    ctx: TenantContext,
    input: ListTeachersInput,
  ): Promise<PaginatedResult<Teacher>> {
    const { status, search, page = 1, pageSize = 20 } = input
    const skip = (page - 1) * pageSize

    const where: any = {
      organizationId: ctx.organizationId,
      deletedAt: null,
      ...(status && { status: status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE' }),
      ...(search && {
        OR: [
          { fullName: { contains: search, mode: 'insensitive' as const } },
          { staffProfile: { fullName: { contains: search, mode: 'insensitive' as const } } },
          { staffProfile: { email: { contains: search, mode: 'insensitive' as const } } },
          { staffProfile: { phone: { contains: search, mode: 'insensitive' as const } } },
        ],
      }),
    }

    const [items, total] = await Promise.all([
      this.db.instructorProfile.findMany({
        where,
        skip,
        take: pageSize,
        include: {
          staffProfile: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.db.instructorProfile.count({ where }),
    ])

    return {
      items: items.map(mapInstructorToTeacher),
      total,
      page,
      pageSize,
      hasNextPage: skip + items.length < total,
    }
  }

  async create(ctx: TenantContext, data: CreateTeacherInput): Promise<Teacher> {
    const staff = await this.db.staffProfile.create({
      data: {
        organizationId: ctx.organizationId,
        fullName: data.fullName,
        email: data.email || null,
        phone: data.phone || null,
        userId: data.userId || null,
        avatarUrl: data.avatarUrl || null,
        status: 'ACTIVE',
      },
    })

    const inst = await this.db.instructorProfile.create({
      data: {
        organizationId: ctx.organizationId,
        staffProfileId: staff.id,
        fullName: data.fullName,
        bio: data.bio || null,
        specialties: data.specialties || [],
        status: 'ACTIVE',
      },
      include: {
        staffProfile: true,
      },
    })

    return mapInstructorToTeacher(inst)
  }

  async update(
    ctx: TenantContext,
    id: string,
    data: UpdateTeacherInput,
  ): Promise<Teacher> {
    const inst = await this.db.instructorProfile.findFirst({
      where: {
        organizationId: ctx.organizationId,
        OR: [{ id }, { legacyTeacherId: id }],
      },
      include: { staffProfile: true },
    })
    if (!inst) throw new Error(`Teacher not found: ${id}`)

    if (inst.staffProfileId) {
      await this.db.staffProfile.update({
        where: { id: inst.staffProfileId },
        data: {
          ...(data.fullName !== undefined && { fullName: data.fullName }),
          ...(data.phone !== undefined && { phone: data.phone }),
          ...(data.email !== undefined && { email: data.email }),
          ...(data.avatarUrl !== undefined && { avatarUrl: data.avatarUrl }),
          ...(data.status !== undefined && { status: data.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE' }),
        },
      })
    }

    const updated = await this.db.instructorProfile.update({
      where: { id: inst.id },
      data: {
        ...(data.fullName !== undefined && { fullName: data.fullName }),
        ...(data.bio !== undefined && { bio: data.bio }),
        ...(data.specialties !== undefined && { specialties: data.specialties }),
        ...(data.status !== undefined && { status: data.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE' }),
      },
      include: {
        staffProfile: true,
      },
    })

    return mapInstructorToTeacher(updated)
  }

  async softDelete(ctx: TenantContext, id: string): Promise<Teacher> {
    const inst = await this.db.instructorProfile.findFirst({
      where: {
        organizationId: ctx.organizationId,
        OR: [{ id }, { legacyTeacherId: id }],
      },
    })
    if (!inst) throw new Error(`Teacher not found: ${id}`)

    const updated = await this.db.instructorProfile.update({
      where: { id: inst.id },
      data: {
        deletedAt: new Date(),
        deletedBy: ctx.userId,
      },
      include: { staffProfile: true },
    })

    return mapInstructorToTeacher(updated)
  }

  async countByOrganization(ctx: TenantContext): Promise<number> {
    return this.db.instructorProfile.count({
      where: { organizationId: ctx.organizationId, deletedAt: null },
    })
  }
}
