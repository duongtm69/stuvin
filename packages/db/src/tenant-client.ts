/**
 * packages/db/src/tenant-client.ts — Tenant-scoped Prisma Client Extension
 *
 * Cơ chế bảo vệ multi-tenant quan trọng nhất. Mọi business query PHẢI đi qua
 * client này — không bao giờ dùng raw PrismaClient trực tiếp cho business models.
 *
 * Nguyên tắc (ARCHITECTURE.md Section 2):
 * 1. Auto-inject { organizationId, deletedAt: null } vào mọi read query
 * 2. Auto-set organizationId khi create
 * 3. Chặn hoàn toàn hard delete — throw HardDeleteForbiddenError
 * 4. softDelete helper: update({ deletedAt, deletedBy })
 */

import { PrismaClient, Prisma } from '@prisma/client'
import { HardDeleteForbiddenError, TenantIsolationError } from './errors'

// Models có organizationId (business models)
// Khi thêm domain mới → cập nhật list này
const TENANT_MODELS = new Set([
  'appActivation',
  'appointment',
  'appointmentResource',
  'appointmentBoard',
  'appointmentBoardService',
  'appointmentBoardCommand',
  'appointmentBoardConfiguration',
  'appointmentBoardInstructor',
  'appointmentBoardLocation',
  'appointmentBoardConfigurationCommand',
  'appointmentCatalogRevision',
  'appointmentCatalogCategory',
  'appointmentServiceProfile',
  'appointmentCatalogAddon',
  'appointmentServiceAddon',
  'appointmentPriceLevel',
  'appointmentInstructorLevel',
  'appointmentServiceLevelRate',
  'appointmentInstructorServiceRate',
  'appointmentCatalogQuote',

  'attendanceRecord',
  'auditLogBusiness',
  'automationEnrollment',
  'automationExecutionAttempt',
  'automationJourney',
  'automationJourneyVersion',
  'automationStepExecution',
  'campaignDeliveryAttempt',
  'campaignRecipient',
  'classSchedule',
  'classSession',
  'classReview',
  'classCheckoutReviewCase',
  'classCheckoutReviewCommand',
  'communityAccessGrant',
  'communityAccessTier',
  'communityAccessTierRule',
  'communityComment',
  'communityModerationEvent',
  'communityPost',
  'communityPostAudience',
  'communityPostMediaAttachment',
  'communityPostRevision',
  'communityRateLimitHit',
  'communityReaction',
  'creditLedgerEntry',
  'customDomain',
  'customerCommunicationPreference',
  'customerCustomFieldDefinition',
  'customerCustomFieldValue',
  'customerHealthScore',
  'customerRetentionInsight',
  'customerNote',
  'customerDocument',
  'customerPortalAccess',
  'customerProfile',
  'customerRelationship',
  'customerLessonProgress',
  'customerTagAssignment',
  'customerTagDefinition',
  'customerTimelineEvent',
  'dailyMetricSnapshot',
  'discount',
  'emailDeliveryLog',
  'enrollment',
  'enrollmentBillingAgreement',
  'entitlement',
  'featureFlag',
  'feedback',
  'giftCard',
  'giftCardLedgerEntry',
  'inboxConversation',
  'inboxConversationEvent',
  'inboxDeliveryAttempt',
  'inboxMessage',
  'inboxMessageDelivery',
  'inboxParticipant',
  'inboxRateLimitHit',
  'inboxReadCursor',
  'intakeForm',
  'intakeFormSubmission',
  'instructorProfile',
  'inventoryItem',
  'inventoryLedgerEntry',
  'invitation',
  'invoice',
  'lead',
  'leadActivity',
  'leadPipeline',
  'leadPipelineStage',
  'location',
  'loyaltyAccount',
  'loyaltyProgram',
  'loyaltyTier',
  'loyaltyTransaction',
  'marketingCampaign',
  'marketingDeliveryWebhookEvent',
  'marketingConsentRecord',
  'marketingAutomationRule',
  'marketingSegment',
  'marketingSuppression',
  'marketingTemplate',
  'mediaAsset',
  'mediaCollection',
  'mediaCollectionAudience',
  'mediaCollectionItem',
  'mediaProcessingEvent',
  'mediaUploadSession',
  'membership',
  'membershipFreeze',
  'memberProviderSubscriptionMapping',
  'memberProviderOperation',
  'memberPlanChange',
  'memberProviderInvoiceSettlement',
  'memberProviderWebhookEvent',
  'memberSubscription',
  'memberSubscriptionPeriod',
  'mobilePushSubscription',
  'networkStudioMember',
  // NetworkMembershipPass, NetworkPassAgreement and NetworkPassCommand use an
  // explicit app transaction and participant-aware RLS. Generic organizationId
  // injection would hide partner decisions or overwrite the issuer boundary.
  'notification',
  'notificationDelivery',
  'notificationTemplate',
  'offering',
  'offeringLocationAvailability',
  'offeringPrice',
  'onlineCheckoutSession',
  'orgMessagingConfig',
  'outboxEvent',
  'payRate',
  'payment',
  'paymentAllocation',
  'paymentAttempt',
  'paymentPlan',
  'paymentPlanInstallment',
  'paymentProviderAccount',
  'paymentTransaction',
  'payrollComponent',
  'payrollPeriod',
  'payrollRecord',
  'platformDunningCase',
  'platformInvoice',
  'platformPayment',
  'platformPaymentEvent',
  'platformSubscription',
  'platformSubscriptionLifecycleEvent',
  'posOrder',
  'posOrderLine',
  'referralCode',
  'referralEvent',
  'refund',
  'refundReturn',
  'tuitionRefundReturnResolution',
  'tuitionRefundReturnCompensation',
  'teacherCreateCommand',
  'bankReceipt',
  'bankReceiptReview',
  'paymentPlanCommand',
  'bankReceiptApplication',
  'bankApplicationCancellation',
  'resource',
  'room',
  'sessionPayrollRecord',
  'signedWaiver',
  'simpleAppointment',
  'spot',
  'spotLayout',
  'staffHour',
  'staffProfile',
  'staffTask',
  'studioTask',
  'subscription',
  'teamInvitation',
  'tenantFeatureOverride',
  'tenantPurchasedAddon',
  'tenantQuotaOverride',
  'tuitionLedger',
  'tuitionConfigurationRevision',
  'tuitionLedgerDiscount',
  'tuitionLedgerEntry',
  'tuitionLedgerInstallment',
  'usageCounter',
  'userNotificationPreference',
  'workspace',
])

// Models có soft delete (deletedAt)
const SOFT_DELETE_MODELS = new Set([
  'customerDocument',
  'appointment',
  'attendanceRecord',
  'appointmentBoard',
  'automationJourney',
  'classSchedule',
  'classSession',
  'communityAccessTier',
  'customDomain',
  'customerNote',
  'customerPortalAccess',
  'customerProfile',
  'customerRelationship',
  'customerTagDefinition',
  'discount',
  'enrollment',
  'entitlement',
  'giftCard',
  'inboxConversation',
  'intakeForm',
  'instructorProfile',
  'inventoryItem',
  'lead',
  'leadPipeline',
  'leadPipelineStage',
  'location',
  'loyaltyProgram',
  'marketingCampaign',
  'marketingTemplate',
  'mediaAsset',
  'mediaCollection',
  'membership',
  'membershipFreeze',
  'offering',
  'offeringPrice',
  'payRate',
  'paymentPlan',
  'posOrder',
  'referralCode',
  'resource',
  'room',
  'spot',
  'spotLayout',
  'staffHour',
  'staffProfile',
  'staffTask',
  'tuitionLedger',
])

// Sets for case-insensitive matching
const TENANT_MODELS_LOWER = new Set(
  Array.from(TENANT_MODELS).map((m) => m.toLowerCase())
)
const SOFT_DELETE_MODELS_LOWER = new Set(
  Array.from(SOFT_DELETE_MODELS).map((m) => m.toLowerCase())
)

// Prisma truyền tên model dạng PascalCase trong $allModels handlers
// (vd: 'Student', 'FeatureFlag', 'CustomerProfile') — normalize về camelCase/lowercase để so sánh
function isTenantModel(model: string): boolean {
  const camel = model.charAt(0).toLowerCase() + model.slice(1)
  return (
    TENANT_MODELS.has(camel) ||
    TENANT_MODELS.has(model) ||
    TENANT_MODELS_LOWER.has(model.toLowerCase())
  )
}

function isSoftDeleteModel(model: string): boolean {
  const camel = model.charAt(0).toLowerCase() + model.slice(1)
  return (
    SOFT_DELETE_MODELS.has(camel) ||
    SOFT_DELETE_MODELS.has(model) ||
    SOFT_DELETE_MODELS_LOWER.has(model.toLowerCase())
  )
}

// ----------------------------------------------------------------
// Prisma Singleton
// ----------------------------------------------------------------
const globalForPrisma = globalThis as unknown as { prisma: PrismaClient }

type RuntimeDatabaseKey = 'APP_DATABASE_URL' | 'PLATFORM_DATABASE_URL'

/** Missing runtime credentials must never select the migration owner's connection. */
function productionRuntimeDatabaseUrl(env: NodeJS.ProcessEnv, key: RuntimeDatabaseKey): string {
  const value = env[key]?.trim()
  if (!value) throw new Error(`${key} must be configured explicitly in production`)
  const parse = (raw: string, name: string): URL => {
    try {
      const parsed = new URL(raw)
      if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname || !parsed.username || parsed.pathname.length < 2)
        throw new Error('Invalid connection URL')
      // Validate escaping before comparing role/database identities below.
      decodeURIComponent(parsed.username); decodeURIComponent(parsed.pathname); decodeURIComponent(parsed.password)
      return parsed
    } catch { throw new Error(`${name} must be a valid PostgreSQL connection URL in production`) }
  }
  const selected = parse(value, key)
  const sameRole = (other: URL): boolean => selected.hostname.toLowerCase() === other.hostname.toLowerCase()
    && (selected.port || '5432') === (other.port || '5432')
    && decodeURIComponent(selected.pathname) === decodeURIComponent(other.pathname)
    && decodeURIComponent(selected.username) === decodeURIComponent(other.username)
  for (const otherKey of ['DATABASE_URL', key === 'APP_DATABASE_URL' ? 'PLATFORM_DATABASE_URL' : 'APP_DATABASE_URL'] as const) {
    const other = env[otherKey]?.trim()
    if (other && sameRole(parse(other, otherKey))) {
      throw new Error(`${key} must use a separate database role from ${otherKey} in production`)
    }
  }
  if (env.NEXT_PHASE !== 'phase-production-build' && env.ALLOW_LOCAL_DATABASE !== 'true') {
    if (['127.0.0.1', 'localhost', '[::1]'].includes(selected.hostname.toLowerCase())
      && selected.port === '5434' && decodeURIComponent(selected.pathname) === '/stuvin_dev') {
      throw new Error('FATAL: Local development database credentials detected in production environment')
    }
    if (decodeURIComponent(selected.username) === 'stuvin' && decodeURIComponent(selected.password) === 'localdev') {
      throw new Error('FATAL: Local development database credentials detected in production environment')
    }
  }
  return value
}

export function getDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  if (env.NODE_ENV === 'production') return productionRuntimeDatabaseUrl(env, 'APP_DATABASE_URL')
  let url = env.DATABASE_URL
  if (env.VITEST === 'true' && env.TEST_USE_APP_ROLE !== 'true' && env.DATABASE_URL) {
    url = env.DATABASE_URL
  } else {
    url = env.APP_DATABASE_URL || env.DATABASE_URL
  }
  if (!url) url = 'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'
  if (!url.includes('connection_limit=')) {
    url += (url.includes('?') ? '&' : '?') + 'connection_limit=45&pool_timeout=60&connect_timeout=30'
  }
  return url
}

export const prisma: PrismaClient =
  (globalForPrisma.prisma && 'organization' in globalForPrisma.prisma)
    ? globalForPrisma.prisma
    : new PrismaClient({
        log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
        datasources: { db: { url: getDatabaseUrl() } },
      })

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma
}

/**
 * Execute a callback within an explicit transaction-local PostgreSQL RLS tenant context.
 * Invariant: set_config('app.current_organization_id', orgId, true) guarantees zero connection pool leakage.
 */
export async function withTenantContext<T>(
  organizationId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  client?: PrismaClient,
  transactionOptions?: { maxWait?: number; timeout?: number; isolationLevel?: Prisma.TransactionIsolationLevel },
): Promise<T> {
  if (!organizationId || typeof organizationId !== 'string') {
    throw new Error('withTenantContext requires a non-empty organizationId string')
  }

  const dbClient = client || prisma
  const effectiveOptions = { maxWait: 15000, timeout: 45000, ...transactionOptions }
  return dbClient.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", organizationId)
    return await fn(tx)
  }, effectiveOptions)
}

// ----------------------------------------------------------------
// Platform Admin Privileged Context (Cross-Tenant Execution Path)
// ----------------------------------------------------------------
/** Execute account-owned data operations with a transaction-local authenticated user boundary. */
export async function withUserContext<T>(userId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>, client: PrismaClient = prisma): Promise<T> {
  if (!userId?.trim()) throw new Error('withUserContext requires an authenticated user ID')
  return client.$transaction(async tx => {
    await tx.$executeRawUnsafe("SELECT set_config('app.current_user_id', $1, true)", userId)
    return fn(tx)
  }, { maxWait: 15000, timeout: 45000 })
}

export interface PlatformAdminContext {
  actorId: string
  action: string
  targetOrganizationId?: string
  reason?: string
  metadata?: Record<string, unknown>
  isPlatformAdmin: boolean
}

export function getPlatformDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  if (env.NODE_ENV === 'production') return productionRuntimeDatabaseUrl(env, 'PLATFORM_DATABASE_URL')
  let url = env.PLATFORM_DATABASE_URL || env.DATABASE_URL
  if (!url) {
    url = 'postgresql://stuvin_platform_admin:stuvin_platform_admin_local_pwd@127.0.0.1:5434/stuvin_dev'
  }
  if (!url.includes('connection_limit=')) {
    url += (url.includes('?') ? '&' : '?') + 'connection_limit=45&pool_timeout=60&connect_timeout=30'
  }
  return url
}

const globalForPlatformPrisma = globalThis as unknown as { platformPrisma: PrismaClient }

export const platformPrisma: PrismaClient =
  (globalForPlatformPrisma.platformPrisma && 'organization' in globalForPlatformPrisma.platformPrisma)
    ? globalForPlatformPrisma.platformPrisma
    : new PrismaClient({
        log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
        datasources: { db: { url: getPlatformDatabaseUrl() } },
      })

if (process.env.NODE_ENV !== 'production') {
  globalForPlatformPrisma.platformPrisma = platformPrisma
}

/**
 * Execute a privileged cross-tenant Platform Admin operation.
 *
 * Authorization Chain:
 * 1. Platform RBAC verification (actorCtx.isPlatformAdmin === true)
 * 2. Dedicated platform DB client (platformPrisma / stuvin_platform_admin with BYPASSRLS)
 * 3. Immutable audit event recorded in audit_logs_business
 * 4. Fails fast with TenantIsolationError if actor is unprivileged or non-platform
 */
export async function withPlatformAdminContext<T>(
  actorCtx: PlatformAdminContext,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if (!actorCtx || !actorCtx.isPlatformAdmin) {
    throw new TenantIsolationError(
      `Access denied: Actor "${actorCtx?.actorId || 'unknown'}" is not authorized for Platform Admin operations`,
    )
  }

  return platformPrisma.$transaction(async (tx) => {
    const result = await fn(tx)

    // Audit log
    await tx.auditLogBusiness.create({
      data: {
        entity: 'PlatformOperation',
        entityId: actorCtx.targetOrganizationId || 'global',
        action: actorCtx.action,
        actorId: actorCtx.actorId,
        organizationId: actorCtx.targetOrganizationId || 'platform',
        metadata: {
          reason: actorCtx.reason || 'Platform administration',
          timestamp: new Date().toISOString(),
          ...actorCtx.metadata,
        },
      },
    })

    return result
  })
}

// ----------------------------------------------------------------
// createTenantDb — Main export
// ----------------------------------------------------------------
export type TenantPrismaClient = ReturnType<typeof createTenantDb>

const tenantDatabaseIdentities = new WeakMap<object, Readonly<{ client: object; organizationId: string | null }>>()

/** Connection identity for coordinating identical work; it grants no database or tenant permission. */
export function getTenantDatabaseIdentity(client: object): Readonly<{ client: object; organizationId: string | null }> {
  return tenantDatabaseIdentities.get(client) ?? Object.freeze({ client, organizationId: null })
}

export function createTenantDb(organizationId: string, basePrisma?: PrismaClient) {
  if (!organizationId || typeof organizationId !== 'string') {
    throw new Error('createTenantDb requires a non-empty organizationId string')
  }

  const client = basePrisma || prisma
  const tenant = client.$extends({
    name: `tenant-${organizationId}`,

    query: {
      $allModels: {
        // ── READ: inject organizationId + deletedAt filter ─────────────
        async findMany({ model, args, query }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            const hasDeletedAt = mutableArgs.where && ('deletedAt' in mutableArgs.where || 'OR' in mutableArgs.where)
            mutableArgs.where = {
              ...(isSoftDeleteModel(model) && !hasDeletedAt ? { deletedAt: null } : {}),
              ...mutableArgs.where,
              organizationId,
            }
          }
          return query(args)
        },

        async findFirst({ model, args, query }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            const hasDeletedAt = mutableArgs.where && ('deletedAt' in mutableArgs.where || 'OR' in mutableArgs.where)
            mutableArgs.where = {
              ...(isSoftDeleteModel(model) && !hasDeletedAt ? { deletedAt: null } : {}),
              ...mutableArgs.where,
              organizationId,
            }
          }
          return query(args)
        },

        async findFirstOrThrow({ model, args, query }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            mutableArgs.where = {
              ...mutableArgs.where,
              organizationId,
              ...(isSoftDeleteModel(model) ? { deletedAt: null } : {}),
            }
          }
          return query(args)
        },

        async findUnique({ model, args, query }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            const hasDeletedAt = mutableArgs.where && ('deletedAt' in mutableArgs.where || 'OR' in mutableArgs.where)
            mutableArgs.where = {
              ...(isSoftDeleteModel(model) && !hasDeletedAt ? { deletedAt: null } : {}),
              ...mutableArgs.where,
              organizationId,
            }
          }
          return query(args)
        },

        async findUniqueOrThrow({ model, args, query }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            mutableArgs.where = {
              ...mutableArgs.where,
              organizationId,
              ...(isSoftDeleteModel(model) ? { deletedAt: null } : {}),
            }
          }
          return query(args)
        },

        async count({ model, args, query }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            mutableArgs.where = {
              ...mutableArgs.where,
              organizationId,
              ...(isSoftDeleteModel(model) ? { deletedAt: null } : {}),
            }
          }
          return query(args)
        },

        async aggregate({ model, args, query }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            mutableArgs.where = { ...mutableArgs.where, organizationId }
          }
          return query(args)
        },

        async groupBy({ model, args, query }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            mutableArgs.where = { ...mutableArgs.where, organizationId }
          }
          return query(args)
        },

        // ── WRITE: inject organizationId ────────────────────────────────
        async create({ model, args, query }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            mutableArgs.data = { ...mutableArgs.data, organizationId }
          }
          return query(args)
        },

        async createMany({ model, args, query }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            const data = Array.isArray(mutableArgs.data)
              ? mutableArgs.data
              : [mutableArgs.data]
            mutableArgs.data = data.map((item: Record<string, unknown>) => ({
              ...item,
              organizationId,
            }))
          }
          return query(args)
        },

        async createManyAndReturn({ model, args, query }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            const data = Array.isArray(mutableArgs.data) ? mutableArgs.data : [mutableArgs.data]
            mutableArgs.data = data.map((item: Record<string, unknown>) => ({ ...item, organizationId }))
          }
          return query(args)
        },

        async update({ model, args, query }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            mutableArgs.where = { ...mutableArgs.where, organizationId }
            mutableArgs.data = { ...mutableArgs.data, organizationId }
          }
          return query(args)
        },

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        async updateMany({ model, args, query }: { model: string; args: any; query: any }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            mutableArgs.where = { ...mutableArgs.where, organizationId }
            mutableArgs.data = { ...mutableArgs.data, organizationId }
          }
          return query(args)
        },

        async updateManyAndReturn({ model, args, query }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            mutableArgs.where = { ...mutableArgs.where, organizationId }
            mutableArgs.data = { ...mutableArgs.data, organizationId }
          }
          return query(args)
        },

        async upsert({ model, args, query }) {
          if (isTenantModel(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mutableArgs = args as any
            mutableArgs.where = { ...mutableArgs.where, organizationId }
            mutableArgs.create = { ...mutableArgs.create, organizationId }
            mutableArgs.update = { ...mutableArgs.update, organizationId }
          }
          return query(args)
        },

        // ── DELETE: chặn hoàn toàn ──────────────────────────────────────
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        async delete({ model }: { model: string; args: any; query: any }) {
          throw new HardDeleteForbiddenError(model)
        },

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        async deleteMany({ model }: { model: string; args: any; query: any }) {
          throw new HardDeleteForbiddenError(model)
        },
      },
    },
  })
  tenantDatabaseIdentities.set(tenant, Object.freeze({ client, organizationId }))
  return tenant
}

// ----------------------------------------------------------------
// softDelete — Helper thay thế cho delete()
// ----------------------------------------------------------------
export async function softDelete(
  db: PrismaClient,
  model: 'student' | 'membership' | 'organization',
  id: string,
  deletedBy: string,
): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const delegate = (db as any)[model] as {
    update: (args: {
      where: { id: string }
      data: { deletedAt: Date; deletedBy: string }
    }) => Promise<unknown>
  }
  await delegate.update({
    where: { id },
    data: { deletedAt: new Date(), deletedBy },
  })
}
