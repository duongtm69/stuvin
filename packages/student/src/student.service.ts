/**
 * student.service.ts — Business logic for the Student domain
 *
 * Pattern (follow this for ALL domain services):
 * 1. Check permission (via policies)
 * 2. Validate input (via Zod schema)
 * 3. Execute business logic (via repository)
 * 4. Publish domain event (via event publisher)
 * 5. Return result
 *
 * Rule: NO direct imports from other domain packages.
 * Cross-domain effects happen via events in step 4.
 */

import type { TenantContext, CreateStudentInput, UpdateStudentInput, ListStudentsInput } from './student.types.ts'
import type { StudentRepository } from './student.repository.ts'
import type { StudentPolicies } from './student.policies.ts'
import type { StudentEventPublisher } from './student.events.ts'
import { createStudentSchema, updateStudentSchema, listStudentsSchema } from './student.validator.ts'

export class StudentService {
  constructor(
    private readonly repo: StudentRepository,
    private readonly policies: StudentPolicies,
    private readonly events: StudentEventPublisher,
  ) {}

  // ----------------------------------------------------------------
  // READ operations
  // ----------------------------------------------------------------

  async getStudent(ctx: TenantContext, id: string) {
    await this.policies.requireRead(ctx)
    const student = await this.repo.findById(ctx, id)
    if (!student) throw new Error(`Student not found: ${id}`)
    return student
  }

  async listStudents(ctx: TenantContext, input: ListStudentsInput) {
    await this.policies.requireRead(ctx)
    const raw = listStudentsSchema.parse(input)
    const data = Object.fromEntries(
      Object.entries(raw).filter(([, v]) => v !== undefined)
    ) as unknown as ListStudentsInput
    return this.repo.findMany(ctx, data)
  }

  // ----------------------------------------------------------------
  // WRITE operations
  // ----------------------------------------------------------------

  async enrollStudent(ctx: TenantContext, input: CreateStudentInput) {
    // 1. Permission check
    await this.policies.requireWrite(ctx)

    // 2. Quota check (enforced at service, not just UI)
    const currentCount = await this.repo.countByOrganization(ctx)
    await this.policies.checkEnrollmentQuota(ctx, currentCount, Infinity) // TODO: get real limit from PlanQuota

    // 3. Validate input
    const raw = createStudentSchema.parse(input)
    const data = Object.fromEntries(
      Object.entries(raw).filter(([, v]) => v !== undefined)
    ) as unknown as CreateStudentInput

    // 4. Persist
    const student = await this.repo.create(ctx, data)

    // 5. Publish domain event — side effects handled by subscribers, not here
    await this.events.publishEnrolled({
      studentId: student.id,
      organizationId: ctx.organizationId,
      studentName: student.fullName,
      enrolledAt: student.createdAt,
    })

    return student
  }

  async updateStudent(ctx: TenantContext, id: string, input: UpdateStudentInput) {
    // 1. Permission
    await this.policies.requireWrite(ctx)

    // 2. Validate
    const raw = updateStudentSchema.parse(input)
    const data = Object.fromEntries(
      Object.entries(raw).filter(([, v]) => v !== undefined)
    ) as unknown as UpdateStudentInput

    // 3. Capture before state for audit
    const before = await this.repo.findById(ctx, id)
    if (!before) throw new Error(`Student not found: ${id}`)

    // 4. Business rule: ACTIVE → INACTIVE requires zero active/waitlisted enrollments
    if (data.status === 'INACTIVE' && before.status !== 'INACTIVE') {
      const activeEnrollments = await this.repo.countActiveEnrollments(ctx, id)
      if (activeEnrollments > 0) {
        throw new Error(
          `Cannot deactivate student: student has ${activeEnrollments} active or waitlisted class enrollment(s). Please cancel active enrollments first.`,
        )
      }
    }

    // 5. Update
    const after = await this.repo.update(ctx, id, data)

    // 6. Publish event
    await this.events.publishUpdated({
      studentId: id,
      organizationId: ctx.organizationId,
      updatedBy: ctx.userId,
      changedFields: Object.keys(data),
      before: before as unknown as Record<string, unknown>,
      after: after as unknown as Record<string, unknown>,
    })

    return after
  }


  async deleteStudent(ctx: TenantContext, id: string) {
    // 1. Permission
    await this.policies.requireDelete(ctx)

    // 2. Business rule check
    const student = await this.repo.findById(ctx, id)
    if (!student) throw new Error(`Student not found: ${id}`)

    const { allowed, reason } = await this.policies.canDelete(student)
    if (!allowed) throw new Error(`Cannot delete student: ${reason}`)

    // 3. Soft delete
    const deleted = await this.repo.softDelete(ctx, id)

    // 4. Publish event — class/notification/audit subscribe and react
    await this.events.publishDeleted({
      studentId: id,
      organizationId: ctx.organizationId,
      deletedBy: ctx.userId,
      deletedAt: deleted.deletedAt!,
    })

    return deleted
  }
}
