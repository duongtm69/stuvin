/**
 * student.repository.ts — Data access layer for the Student domain (Compatibility Shim)
 *
 * Backed by CustomerProfile in canonical R3-A2 architecture.
 */

import type { TenantPrismaClient } from '@stuvin/db'
import type {
  TenantContext,
  Student,
  CreateStudentInput,
  UpdateStudentInput,
  ListStudentsInput,
  PaginatedResult,
} from './student.types.ts'

function mapProfileToStudent(profile: any): Student {
  return {
    id: profile.id,
    organizationId: profile.organizationId,
    customerProfileId: profile.id,
    fullName: profile.fullName,
    dateOfBirth: profile.dateOfBirth ?? null,
    gender: profile.gender ?? null,
    avatarUrl: profile.avatarUrl ?? null,
    phone: profile.phone ?? null,
    email: profile.email ?? null,
    guardianName: null,
    guardianPhone: null,
    guardianEmail: null,
    status: profile.status === 'ARCHIVED' ? 'INACTIVE' : (profile.status || 'ACTIVE'),
    isProspect: false,
    notes: null,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    deletedAt: profile.deletedAt ?? null,
    deletedBy: profile.deletedBy ?? null,
  }
}

export class StudentRepository {
  constructor(private readonly db: TenantPrismaClient) {}

  async findById(ctx: TenantContext, id: string): Promise<Student | null> {
    const profile = await this.db.customerProfile.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    })
    return profile ? mapProfileToStudent(profile) : null
  }

  async findMany(
    ctx: TenantContext,
    input: ListStudentsInput,
  ): Promise<PaginatedResult<Student>> {
    const { status, search, page = 1, pageSize = 20 } = input
    const skip = (page - 1) * pageSize

    const trimmed = search?.trim()
    const digitsOnly = trimmed ? trimmed.replace(/[\s().-]/g, '') : ''

    const where: any = {
      organizationId: ctx.organizationId,
      deletedAt: null,
      ...(status && { status: status === 'INACTIVE' ? 'ARCHIVED' : 'ACTIVE' }),
      ...(trimmed && {
        OR: [
          { fullName: { contains: trimmed, mode: 'insensitive' as const } },
          { email: { contains: trimmed, mode: 'insensitive' as const } },
          { phone: { contains: trimmed } },
          ...(digitsOnly && digitsOnly !== trimmed ? [{ phone: { contains: digitsOnly } }] : []),
        ],
      }),
    }

    const [items, total] = await Promise.all([
      this.db.customerProfile.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
      }),
      this.db.customerProfile.count({ where }),
    ])

    return {
      items: items.map(mapProfileToStudent),
      total,
      page,
      pageSize,
      hasNextPage: skip + items.length < total,
    }
  }

  async countActiveEnrollments(ctx: TenantContext, studentId: string): Promise<number> {
    return this.db.enrollment.count({
      where: {
        customerProfileId: studentId,
        organizationId: ctx.organizationId,
        status: { in: ['ACTIVE', 'WAITLISTED'] },
      },
    })
  }

  async create(
    ctx: TenantContext,
    data: CreateStudentInput,
    txClient?: unknown,
  ): Promise<Student> {
    const db = (txClient || this.db) as any
    const profile = await db.customerProfile.create({
      data: {
        organizationId: ctx.organizationId,
        fullName: data.fullName,
        dateOfBirth: data.dateOfBirth ?? null,
        gender: data.gender ?? null,
        phone: data.phone ?? null,
        email: data.email ?? null,
        status: 'ACTIVE',
      },
    })
    return mapProfileToStudent(profile)
  }

  async update(
    ctx: TenantContext,
    id: string,
    data: UpdateStudentInput,
    txClient?: unknown,
  ): Promise<Student> {
    const db = (txClient || this.db) as any
    const profile = await db.customerProfile.update({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      data: {
        ...(data.fullName !== undefined && { fullName: data.fullName }),
        ...(data.dateOfBirth !== undefined && { dateOfBirth: data.dateOfBirth }),
        ...(data.gender !== undefined && { gender: data.gender }),
        ...(data.phone !== undefined && { phone: data.phone }),
        ...(data.email !== undefined && { email: data.email }),
        ...(data.status !== undefined && { status: data.status === 'INACTIVE' ? 'ARCHIVED' : 'ACTIVE' }),
      },
    })
    return mapProfileToStudent(profile)
  }

  async softDelete(ctx: TenantContext, id: string): Promise<Student> {
    const profile = await this.db.customerProfile.update({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      data: {
        status: 'ARCHIVED',
        deletedAt: new Date(),
        deletedBy: ctx.userId,
      },
    })
    return mapProfileToStudent(profile)
  }

  async countByOrganization(ctx: TenantContext): Promise<number> {
    return this.db.customerProfile.count({
      where: { organizationId: ctx.organizationId, deletedAt: null },
    })
  }
}
