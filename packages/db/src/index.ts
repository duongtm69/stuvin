/**
 * packages/db — Prisma Client + Tenant Extension
 *
 * Usage trong domain packages:
 *   import { createTenantDb, softDelete, prisma } from '@stuvin/db'
 *   const db = createTenantDb(organizationId)  // tenant-scoped client
 *   const globalDb = prisma                     // global client (auth only)
 */

export { PrismaClient, Prisma, PlatformPaymentProvider } from '@prisma/client'
export type * from '@prisma/client'

export {
  prisma,
  platformPrisma,
  createTenantDb,
  getTenantDatabaseIdentity,
  softDelete,
  withTenantContext,
  withUserContext,
  withPlatformAdminContext,
} from './tenant-client'
export type { TenantPrismaClient, PlatformAdminContext } from './tenant-client'
export { lockMemberInvoicePayments, lockPlatformInvoicePayments } from './financial-locks'
export {
  PLATFORM_PROVIDER_DEFAULT_KEY,
  PLATFORM_PROVIDER_DEFAULT_SCOPE,
  PlatformProviderDefaultError,
  parsePlatformProviderDefault,
  platformProviderDefaultRevision,
  requirePlatformProviderDefaultSchema,
  setPlatformProviderDefault,
} from './platform-provider-default'

export { TenantIsolationError, HardDeleteForbiddenError } from './errors'

export {
  claimOutboxEvents,
  markEventProcessed,
  renewEventLease,
  markEventFailed,
  createTransactionalOutboxEvent,
} from './outbox'
export type {
  ClaimedOutboxEvent,
  ClaimOptions,
  FailureOptions,
} from './outbox'
