/**
 * student.policies.ts — Business rules and permission policies for Student domain
 *
 * Rule: This is where domain-specific business rules live.
 * NOT for generic permission check (that's PermissionEngine in packages/auth).
 * Use this for domain invariants: "student can only be deleted if not enrolled in active class".
 */

import type { Student } from './student.types.ts'
import type { TenantContext } from './student.types.ts'
import type { PermissionEngine } from '@stuvin/auth'

export class StudentPolicies {
  constructor(private readonly permissionEngine: PermissionEngine) {}

  // ----------------------------------------------------------------
  // Permission checks — always use permissionKey, NOT role directly
  // ----------------------------------------------------------------

  async requireRead(ctx: TenantContext): Promise<void> {
    await this.permissionEngine.require(ctx, 'student.read')
  }

  async requireWrite(ctx: TenantContext): Promise<void> {
    await this.permissionEngine.require(ctx, 'student.write')
  }

  async requireDelete(ctx: TenantContext): Promise<void> {
    await this.permissionEngine.require(ctx, 'student.delete')
  }

  // ----------------------------------------------------------------
  // Business invariants
  // ----------------------------------------------------------------

  /**
   * Validate that a student can be deleted.
   * Business rule: student with ACTIVE enrollments cannot be hard-deleted.
   * (soft delete is always allowed — physical record preserved)
   */
  async canDelete(student: Student): Promise<{ allowed: boolean; reason?: string }> {
    if (student.status === 'ACTIVE') {
      // TODO Phase 2: check active class enrollments via Event Bus query
      // For now, ACTIVE students can still be soft-deleted (status → INACTIVE first recommended)
      return { allowed: true }
    }
    return { allowed: true }
  }

  /**
   * Check quota: can this organization enroll another student?
   * Enforced at service layer, NOT just UI.
   */
  async checkEnrollmentQuota(
    _ctx: TenantContext,
    _currentCount: number,
    _limit: number,
  ): Promise<void> {
    // TODO Phase 1: integrate with UsageCounter from packages/db
    // Throw QuotaExceededError if currentCount >= limit
  }
}
