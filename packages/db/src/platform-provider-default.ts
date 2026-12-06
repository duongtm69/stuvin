import type { PlatformPaymentProvider, Prisma } from '@prisma/client'
import type { prisma } from './tenant-client'

export const PLATFORM_PROVIDER_DEFAULT_KEY = 'billing.platform_default_provider'
export const PLATFORM_PROVIDER_DEFAULT_SCOPE = 'NEW_SIGNUPS_ONLY'
const providers: readonly string[] = ['STRIPE', 'SEPAY', 'VNPAY', 'VIETQR', 'MANUAL', 'POLAR', 'PAYPAL']

export class PlatformProviderDefaultError extends Error {
  constructor(readonly code: 'INVALID_PROVIDER_DEFAULT' | 'PROVIDER_DEFAULT_CONFIG_CONFLICT' | 'PROVIDER_DEFAULT_STALE' | 'PROVIDER_DEFAULT_NOT_READY') {
    super(code)
    this.name = 'PlatformProviderDefaultError'
  }
}

export function platformProviderDefaultRevision(config: { id: string; updatedAt: Date } | null) {
  return config ? `${config.id}:${config.updatedAt.toISOString()}` : 'BASELINE'
}

/** Prevent an application deployed ahead of its migration from acknowledging an ineffective default. */
export async function requirePlatformProviderDefaultSchema(db: Pick<Prisma.TransactionClient, '$queryRaw'>) {
  const rows = await db.$queryRaw<Array<{ ready: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM pg_catalog.pg_attrdef d
      JOIN pg_catalog.pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum
      JOIN pg_catalog.pg_depend dep ON dep.classid='pg_catalog.pg_attrdef'::regclass AND dep.objid=d.oid
      JOIN pg_catalog.pg_proc p ON dep.refclassid='pg_catalog.pg_proc'::regclass AND dep.refobjid=p.oid
      WHERE d.adrelid=to_regclass('public.platform_subscriptions') AND a.attname='preferredProvider'
        AND p.oid=to_regprocedure('public.stuvin_default_platform_provider()') AND NOT p.prosecdef
        AND 'search_path=pg_catalog'=ANY(p.proconfig)
    ) AND EXISTS (
      SELECT 1 FROM pg_catalog.pg_class WHERE oid=to_regclass('public.platform_runtime_configs')
        AND relrowsecurity AND relforcerowsecurity
    ) AS ready`
  if (rows[0]?.ready !== true) throw new PlatformProviderDefaultError('PROVIDER_DEFAULT_NOT_READY')
}

export function parsePlatformProviderDefault(value: unknown): PlatformPaymentProvider {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PlatformProviderDefaultError('INVALID_PROVIDER_DEFAULT')
  }
  const input = value as Record<string, unknown>
  if (input.scope !== PLATFORM_PROVIDER_DEFAULT_SCOPE || typeof input.provider !== 'string'
    || !providers.includes(input.provider)
    || Object.keys(input).some(key => key !== 'provider' && key !== 'scope')) {
    throw new PlatformProviderDefaultError('INVALID_PROVIDER_DEFAULT')
  }
  return input.provider as PlatformPaymentProvider
}

/** Caller supplies an authenticated platform actor and an explicitly privileged client. */
export async function setPlatformProviderDefault(
  db: typeof prisma,
  input: { provider: PlatformPaymentProvider; scope: string; actorId: string; expectedRevision?: string; ipAddress?: string | undefined; userAgent?: string | undefined },
) {
  const provider = parsePlatformProviderDefault({ provider: input.provider, scope: input.scope })
  if (!input.actorId?.trim()) throw new PlatformProviderDefaultError('INVALID_PROVIDER_DEFAULT')
  return db.$transaction(async (tx: Prisma.TransactionClient) => {
    await requirePlatformProviderDefaultSchema(tx)
    // Serialize first creation as well as later edits so audit before/after snapshots agree.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${PLATFORM_PROVIDER_DEFAULT_KEY}, 0))`
    const before = await tx.platformRuntimeConfig.findUnique({ where: { key: PLATFORM_PROVIDER_DEFAULT_KEY } })
    if (input.expectedRevision !== undefined && input.expectedRevision !== platformProviderDefaultRevision(before)) {
      throw new PlatformProviderDefaultError('PROVIDER_DEFAULT_STALE')
    }
    if (before && (before.isSecret || before.category !== 'billing')) {
      throw new PlatformProviderDefaultError('PROVIDER_DEFAULT_CONFIG_CONFLICT')
    }
    const value = { provider, scope: PLATFORM_PROVIDER_DEFAULT_SCOPE }
    const config = await tx.platformRuntimeConfig.upsert({
      where: { key: PLATFORM_PROVIDER_DEFAULT_KEY },
      create: { key: PLATFORM_PROVIDER_DEFAULT_KEY, category: 'billing', value, isSecret: false, updatedBy: input.actorId },
      update: { value, updatedBy: input.actorId },
    })
    await tx.adminAuditLog.create({
      data: {
        actorId: input.actorId, action: 'config.updated', targetType: 'RuntimeConfig', targetId: config.id,
        ...(before ? { before: { value: before.value } } : {}),
        after: { value }, metadata: { key: PLATFORM_PROVIDER_DEFAULT_KEY, scope: PLATFORM_PROVIDER_DEFAULT_SCOPE },
        ipAddress: input.ipAddress ?? null, userAgent: input.userAgent ?? null,
      },
    })
    return { newDefault: provider, scope: PLATFORM_PROVIDER_DEFAULT_SCOPE, mutatedExistingCount: 0, config }
  })
}
