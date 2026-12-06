/**
 * packages/payroll/src/index.ts
 *
 * Public API của payroll domain.
 * Chỉ export những gì cần cho external callers (API routes, worker handlers).
 */

// Service — entry point chính
export { PayrollService } from './payroll.service'

// Infrastructure
export { PayrollPolicies } from './payroll.policies'
export { PayrollEvents } from './payroll.events'
export {
  TeacherPayConfigRepository,
  PayrollPeriodRepository,
  PayrollRecordRepository,
  PayrollComponentRepository,
  SessionRepository,
  OrganizationRepository,
  createPayrollRepositories,
} from './payroll.repository'

// Types (public contract)
export type {
  TenantContext,
  TeacherPayConfig,
  PayrollPeriod,
  PayrollRecord,
  PayrollComponent,
  PayrollWriteResult,
  AllowanceResult,
  ApproveResult,
  PayrollPeriodString,
  SessionForPayroll,
  PayConfigSnapshot,
  ComponentDraft,
  TeacherPayRate,
  SessionPayrollRecord,
  CalculateSessionPayrollResult,
  SubstituteInstructorInput,
  SubstituteInstructorResult,
} from './payroll.types'

export { PayrollPeriodStatus, PayrollComponentType, parsePeriod, localTimeToUtc } from './payroll.types'

// Validators
export {
  calculatePeriodSchema,
  addAllowanceSchema,
  approvePeriodSchema,
  createPayConfigSchema,
  periodStringSchema,
} from './payroll.validator'

export type {
  CalculatePeriodInput,
  AddAllowanceInput,
  ApprovePeriodInput,
  CreatePayConfigInput,
} from './payroll.validator'

// Calculator — export pure functions cho testing và potential reuse
export {
  resolveEffectiveTeacher,
  findRateForPeriod,
  calculateBaseSalary,
  calculatePerSession,
  sumComponents,
  buildPeriodLabel,
} from './payroll.calculator'
