/**
 * src/index.ts — Public API of the student domain package
 *
 * Only export what other packages need.
 * This file defines the "contract" of the student domain.
 */

// Service (main entry point)
export { StudentService } from './student.service.ts'

// Repository
export { StudentRepository } from './student.repository.ts'

// Events
export {
  StudentEventPublisher,
  STUDENT_EVENTS,
  StudentEnrolledPayload,
  StudentDeletedPayload,
  StudentUpdatedPayload,
  type StudentEventName,
} from './student.events.ts'

// Validators (shared with API layer for type-safe routes)
export {
  createStudentSchema,
  updateStudentSchema,
  listStudentsSchema,
  type CreateStudentSchema,
  type UpdateStudentSchema,
  type ListStudentsSchema,
} from './student.validator.ts'

// Types
export type {
  Student,
  TenantContext,
  CreateStudentInput,
  UpdateStudentInput,
  ListStudentsInput,
  PaginatedResult,
} from './student.types.ts'

// Policies
export { StudentPolicies } from './student.policies.ts'
