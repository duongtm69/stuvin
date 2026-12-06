/**
 * packages/db/src/errors.ts — Domain errors cho tenant isolation
 */

export class TenantIsolationError extends Error {
  constructor(message = 'Cross-tenant query detected — operation blocked') {
    super(message)
    this.name = 'TenantIsolationError'
  }
}

export class HardDeleteForbiddenError extends Error {
  constructor(model: string) {
    super(
      `Hard delete is forbidden on business model "${model}". ` +
      `Use softDelete() instead: update({ deletedAt, deletedBy }).`,
    )
    this.name = 'HardDeleteForbiddenError'
  }
}
