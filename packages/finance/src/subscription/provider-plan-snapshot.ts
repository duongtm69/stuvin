import { z } from 'zod'
import { Prisma, type MemberSubscription } from '@stuvin/db'
import { MemberSubscriptionDomainError } from './member-subscription.types.ts'

const snapshotSchema = z
  .object({
    organizationId: z.string().min(1),
    operationId: z.string().min(1),
    offeringId: z.string().min(1),
    priceId: z.string().min(1),
    externalPriceId: z.string().startsWith('price_'),
    currency: z.string().regex(/^[A-Z]{3}$/),
    amount: z.string().regex(/^\d+(\.\d+)?$/),
    intervalUnit: z.enum(['DAY', 'WEEK', 'MONTH', 'YEAR']),
    intervalCount: z.number().int().positive(),
    entitlementType: z.enum(['UNLIMITED', 'CREDIT_BASED', 'TIME_ACCESS']),
    creditsPerPeriod: z.number().int().positive().nullable(),
    rolloverPolicy: z.enum(['EXPIRE', 'ROLLOVER_ALL']),
    effectiveAt: z.number().int().positive(),
    immediate: z.boolean(),
    providerInvoiceId: z.string().nullable(),
    providerScheduleId: z.string().nullable(),
  })
  .strict()
  .refine(
    (value) =>
      value.entitlementType !== 'CREDIT_BASED' ||
      value.creditsPerPeriod !== null,
  )

export type ProviderPlanSnapshot = z.infer<typeof snapshotSchema>

export function parseProviderPlanSnapshot(
  value: unknown,
): ProviderPlanSnapshot {
  const parsed = snapshotSchema.safeParse(value)
  if (!parsed.success)
    throw new MemberSubscriptionDomainError(
      'Provider plan snapshot requires reconciliation',
      'INVALID_PROVIDER_PLAN_SNAPSHOT',
      409,
    )
  return parsed.data
}

export function assertProviderPlanSnapshotMatchesResult(
  value: unknown,
  result: unknown,
) {
  const stored = result as Prisma.JsonObject | null
  if (
    !stored?.snapshot ||
    JSON.stringify(parseProviderPlanSnapshot(value)) !==
      JSON.stringify(parseProviderPlanSnapshot(stored.snapshot))
  )
    throw new MemberSubscriptionDomainError(
      'Provider plan snapshot differs from the confirmed command',
      'INVALID_PROVIDER_PLAN_SNAPSHOT',
      409,
    )
}

/** Called only after a verified paid period becomes effective, under the subscription lock. */
export async function applyProviderPlanSnapshot(
  tx: Prisma.TransactionClient,
  subscription: MemberSubscription,
  value: unknown,
): Promise<MemberSubscription> {
  const snapshot = parseProviderPlanSnapshot(value)
  const operation = await tx.memberProviderOperation.findFirst({
    where: {
      id: snapshot.operationId,
      organizationId: subscription.organizationId,
      kind: 'PLAN_CHANGE',
      status: 'COMPLETED',
    },
  })
  const request = operation?.request as Prisma.JsonObject | undefined
  assertProviderPlanSnapshotMatchesResult(snapshot, operation?.result)
  const price = await tx.offeringPrice.findFirst({
    where: {
      id: snapshot.priceId,
      organizationId: subscription.organizationId,
      offeringId: snapshot.offeringId,
    },
  })
  if (
    snapshot.organizationId !== subscription.organizationId ||
    request?.subscriptionId !== subscription.id ||
    request.targetPriceId !== snapshot.priceId ||
    request.targetOfferingId !== snapshot.offeringId ||
    request.externalPriceId !== snapshot.externalPriceId ||
    request.intervalUnit !== snapshot.intervalUnit ||
    request.intervalCount !== snapshot.intervalCount ||
    request.entitlementType !== snapshot.entitlementType ||
    request.creditsPerPeriod !== snapshot.creditsPerPeriod ||
    request.rolloverPolicy !== snapshot.rolloverPolicy ||
    request.currency !== snapshot.currency ||
    request.amount !== snapshot.amount ||
    !price ||
    !price.amount.equals(snapshot.amount) ||
    price.currency !== snapshot.currency
  )
    throw new MemberSubscriptionDomainError(
      'Provider plan snapshot is not authorized by its original command',
      'INVALID_PROVIDER_PLAN_SNAPSHOT',
      409,
    )
  const mapping = await tx.memberProviderSubscriptionMapping.findFirst({
    where: {
      organizationId: subscription.organizationId,
      memberSubscriptionId: subscription.id,
      provider: 'STRIPE',
      isAuthoritative: true,
    },
  })
  if (!mapping)
    throw new MemberSubscriptionDomainError(
      'Provider mapping is missing',
      'PROVIDER_MAPPING_INVALID',
      409,
    )
  const metadata = (mapping.metadata as Prisma.JsonObject) ?? {}
  const pending = metadata.pendingPlanChange as
    | Prisma.JsonObject
    | null
    | undefined
  if (pending && pending.operationId !== snapshot.operationId)
    throw new MemberSubscriptionDomainError(
      'Another provider plan change is pending',
      'PROVIDER_PLAN_CONFLICT',
      409,
    )
  const updated = await tx.memberSubscription.update({
    where: { id: subscription.id },
    data: {
      offeringId: snapshot.offeringId,
      canonicalPriceId: snapshot.priceId,
      intervalUnit: snapshot.intervalUnit,
      intervalCount: snapshot.intervalCount,
      entitlementType: snapshot.entitlementType,
      creditsPerPeriod: snapshot.creditsPerPeriod,
      rolloverPolicy: snapshot.rolloverPolicy,
      pendingOfferingId: null,
      pendingPriceId: null,
      pendingEffectiveAt: null,
      version: { increment: 1 },
    },
  })
  await tx.memberProviderSubscriptionMapping.update({
    where: { id: mapping.id },
    data: {
      metadata: {
        ...metadata,
        externalPriceId: snapshot.externalPriceId,
        pendingPlanChange: null,
        appliedPlanChange: snapshot as unknown as Prisma.InputJsonObject,
      },
    },
  })
  return updated
}
