/**
 * src/index.ts — Public API of the teacher domain package
 *
 * Only export what other packages need.
 * This file defines the "contract" of the teacher domain.
 *
 * CROSS-DOMAIN USAGE:
 * - class/ domain imports { TeacherService } to call isTeacherAssignable().
 *   This is the only permitted cross-domain import: class → teacher (entry point only).
 *   See ARCHITECTURE.md § 10 (Guardrails) and § 12 (Business Rules).
 * - Do NOT import from internal files (teacher.repository.ts, teacher.validator.ts, etc.)
 */

// Service (main entry point)
export { TeacherService } from './teacher.service.ts'

// Repository
export { TeacherRepository } from './teacher.repository.ts'

// Events
export {
  TeacherEventPublisher,
  TEACHER_EVENTS,
  TeacherCreatedPayload,
  TeacherUpdatedPayload,
  TeacherDeletedPayload,
  TeacherStatusChangedPayload,
  type TeacherEventName,
} from './teacher.events.ts'

// Validators
export {
  createTeacherSchema,
  updateTeacherSchema,
  listTeachersSchema,
  type CreateTeacherSchema,
  type UpdateTeacherSchema,
  type ListTeachersSchema,
} from './teacher.validator.ts'

// Types
export type {
  Teacher,
  TenantContext,
  CreateTeacherInput,
  UpdateTeacherInput,
  ListTeachersInput,
  PaginatedResult,
  TeacherAssignability,   // Cross-domain public contract — used by class/, UI
} from './teacher.types.ts'

// Policies
export { TeacherPolicies } from './teacher.policies.ts'
