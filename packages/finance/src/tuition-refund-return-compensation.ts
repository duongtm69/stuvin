import { Prisma, prisma, withTenantContext } from '@stuvin/db'

export const TUITION_REFUND_RETURN_COMPENSATION_EVENT = 'tuition.refund_return_compensation'
export interface TuitionRefundReturnCompensationResult {
  status: 'COMPENSATED' | 'REVIEW_REQUIRED'
  reason: string | null
  compensationCount: number
  replayed: boolean
}
export interface TuitionReturnResolutionProof {
  refundReturnId: string
  invoiceId: string | null
  status: string
  reason: string | null
}
export interface TuitionReturnCompensationProof {
  id: string
  refundReturnId: string
  reversalEntryId: string
  ledgerEntryId: string
  invoiceId: string | null
  installmentId: string | null
  amount: Prisma.Decimal
  valid: boolean
}

/** The verified provider journal committed before this independently retryable command. */
export async function processTuitionRefundReturnCompensation(
  input: { organizationId: string; refundReturnId: string },
  tenant: typeof prisma = prisma,
): Promise<TuitionRefundReturnCompensationResult> {
  if (!input.organizationId?.trim() || !input.refundReturnId?.trim()) {
    throw Object.assign(new Error('TUITION_RETURN_SCOPE_REQUIRED'), { code: 'TUITION_RETURN_SCOPE_REQUIRED' })
  }
  return withTenantContext(input.organizationId, async tx => {
    const [row] = await tx.$queryRaw<Array<{ result: TuitionRefundReturnCompensationResult }>>`
      SELECT public.stuvin_process_tuition_refund_return(${input.organizationId},${input.refundReturnId}) AS result
    `
    if (!row || !['COMPENSATED', 'REVIEW_REQUIRED'].includes(row.result.status)) {
      throw new Error('TUITION_RETURN_RESOLUTION_RESULT_INVALID')
    }
    return row.result
  }, tenant, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })
}

/** One caller-owned snapshot; malformed or unresolved proof stays visible to review. */
export async function readTuitionRefundReturnProof(
  tx: Prisma.TransactionClient,
  organizationId: string,
  invoiceIds: readonly string[],
) {
  if (!invoiceIds.length) return { resolutions: [] as TuitionReturnResolutionProof[], compensations: [] as TuitionReturnCompensationProof[] }
  const [resolutions, compensations] = await Promise.all([
    tx.$queryRaw<TuitionReturnResolutionProof[]>(Prisma.sql`
      SELECT "refundReturnId","invoiceId",status,reason FROM public.tuition_refund_return_resolutions
      WHERE "organizationId"=${organizationId} AND "invoiceId" IN (${Prisma.join([...invoiceIds])})
    `),
    tx.$queryRaw<TuitionReturnCompensationProof[]>(Prisma.sql`
      SELECT id,"refundReturnId","reversalEntryId","ledgerEntryId","invoiceId","installmentId",amount,valid
      FROM public.tuition_refund_return_compensation_facts
      WHERE "organizationId"=${organizationId} AND "invoiceId" IN (${Prisma.join([...invoiceIds])})
    `),
  ])
  return { resolutions, compensations }
}
