import { createHash } from 'node:crypto'
import { Prisma } from '@stuvin/db'
import { getCurrencyDecimals } from './money.ts'

export class TuitionRefundObligationError extends Error {
  constructor(
    readonly code = 'TUITION_OBLIGATION_INPUT_INVALID',
    readonly status = 400,
    message = 'Thông tin xử lý nghĩa vụ học phí sau hoàn tiền chưa hợp lệ tại STUVIN.',
  ) {
    super(message)
    this.name = 'TuitionRefundObligationError'
  }
}

export type TuitionObligationDisposition = 'KEEP' | 'REDUCE' | 'CANCEL'

export interface TuitionObligationScope {
  organizationId: string
  actorId: string
  sessionId: string
}

export interface TuitionObligationAllocationSlice {
  creditEntryId: string
  amount: string
}

export interface TuitionRefundObligationCommand {
  schemaVersion: 1
  commandKey: string
  confirmed: true
  expectedScope: TuitionObligationScope
  refundId: string
  disposition: TuitionObligationDisposition
  allocations: TuitionObligationAllocationSlice[] | null
  reason: string
}

export interface TuitionRefundObligationReversalItem {
  reversalEntryId: string
  creditEntryId: string
  installmentId: string
  amount: string
  installmentAmountAfter: string
  installmentRemainingAfter: string
}

export interface TuitionRefundObligationReceipt {
  schemaVersion: 1
  commandId: string
  commandKey: string
  organizationId: string
  actorId: string
  invoiceId: string
  paymentPlanId: string
  paymentId: string
  refundId: string
  disposition: TuitionObligationDisposition
  currency: string
  reversedAmount: string
  creditNoteReductionAmount: string
  expectedBilledAmountAfter: string
  netCollectedAmountAfter: string
  outstandingAmountAfter: string | null
  invoiceStatusAfter: 'PENDING' | 'PAID' | 'REFUNDED' | 'CANCELLED'
  planStatusAfter: 'ACTIVE' | 'COMPLETED' | 'CANCELLED'
  enrollmentStatusAfter: string | null
  reversals: TuitionRefundObligationReversalItem[]
  recordedAt: string
}

const invalid = (code = 'TUITION_OBLIGATION_INPUT_INVALID', status = 400): never => {
  throw new TuitionRefundObligationError(code, status)
}

function hasControl(value: string): boolean {
  return Array.from(value).some(ch => {
    const code = ch.charCodeAt(0)
    return code === 127 || code < 32
  })
}

function exactObject(raw: unknown, allowedKeys: readonly string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid()
  const proto = Object.getPrototypeOf(raw)
  if (proto !== Object.prototype && proto !== null) return invalid()
  const row = raw as Record<string, unknown>
  const keys = Reflect.ownKeys(row)
  if (keys.some(k => typeof k !== 'string' || !allowedKeys.includes(k))) return invalid()
  return row
}

export function parseTuitionObligationId(raw: unknown): string {
  if (typeof raw !== 'string' || !raw || raw.length > 200 || raw !== raw.trim() || hasControl(raw)) return invalid()
  if (!/^[A-Za-z0-9_-]+$/u.test(raw)) return invalid()
  return raw
}

export function parseTuitionObligationCommandKey(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(raw)) {
    return invalid()
  }
  return raw
}

export function parseTuitionObligationAmount(raw: unknown, currency?: string): string {
  if (typeof raw !== 'string' || !/^(0|[1-9]\d{0,14})\.\d{4}$/u.test(raw)) return invalid()
  const dec = new Prisma.Decimal(raw)
  if (!dec.isFinite() || dec.lte(0)) return invalid()
  if (currency && dec.decimalPlaces() > getCurrencyDecimals(currency)) {
    return invalid('TUITION_OBLIGATION_CURRENCY_PRECISION_INVALID', 400)
  }
  return dec.toFixed(4)
}

export function parseTuitionObligationScope(raw: unknown): TuitionObligationScope {
  const row = exactObject(raw, ['organizationId', 'actorId', 'sessionId'])
  return {
    organizationId: parseTuitionObligationId(row.organizationId),
    actorId: parseTuitionObligationId(row.actorId),
    sessionId: parseTuitionObligationId(row.sessionId),
  }
}

export function assertTuitionObligationScope(
  authority: TuitionObligationScope,
  expected: TuitionObligationScope,
): void {
  if (
    authority.organizationId !== expected.organizationId ||
    authority.actorId !== expected.actorId ||
    authority.sessionId !== expected.sessionId
  ) {
    throw new TuitionRefundObligationError('TUITION_OBLIGATION_CONTEXT_CHANGED', 409)
  }
}

export function readTuitionObligationExpectedHeaders(headers: Headers): TuitionObligationScope {
  const organizationId = headers.get('x-stuvin-expected-organization-id')
  const actorId = headers.get('x-stuvin-expected-actor-id') ?? headers.get('x-stuvin-expected-user-id')
  const sessionId = headers.get('x-stuvin-expected-session-id')
  if (!organizationId || !actorId || !sessionId) {
    throw new TuitionRefundObligationError('TUITION_OBLIGATION_CONTEXT_CHANGED', 409)
  }
  return parseTuitionObligationScope({ organizationId, actorId, sessionId })
}

export async function readTuitionRefundObligationBody(request: Request, maxBytes = 16 * 1024): Promise<unknown> {
  const contentType = request.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().includes('application/json')) return invalid()
  const declaredLength = request.headers.get('content-length')
  if (declaredLength !== null) {
    if (!/^\d+$/u.test(declaredLength) || Number(declaredLength) > maxBytes) {
      throw new TuitionRefundObligationError('TUITION_OBLIGATION_PAYLOAD_TOO_LARGE', 413)
    }
  }
  if (!request.body) return invalid()
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      total += part.value.byteLength
      if (total > maxBytes) {
        await reader.cancel()
        throw new TuitionRefundObligationError('TUITION_OBLIGATION_PAYLOAD_TOO_LARGE', 413)
      }
      chunks.push(part.value)
    }
  } finally {
    reader.releaseLock()
  }
  if (total === 0) return invalid()
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return invalid()
  }
}

export function parseTuitionRefundObligationCommand(raw: unknown): TuitionRefundObligationCommand {
  const row = exactObject(raw, [
    'schemaVersion',
    'commandKey',
    'confirmed',
    'expectedScope',
    'refundId',
    'disposition',
    'allocations',
    'reason',
  ])
  if (row.schemaVersion !== 1 || row.confirmed !== true) return invalid()
  const disposition = row.disposition
  if (disposition !== 'KEEP' && disposition !== 'REDUCE' && disposition !== 'CANCEL') return invalid()
  if (typeof row.reason !== 'string' || !row.reason.trim() || row.reason.length > 1000 || row.reason !== row.reason.trim() || hasControl(row.reason)) {
    return invalid()
  }
  let allocations: TuitionObligationAllocationSlice[] | null = null
  if (row.allocations !== undefined && row.allocations !== null) {
    if (!Array.isArray(row.allocations) || row.allocations.length === 0 || row.allocations.length > 64) return invalid()
    const seen = new Set<string>()
    allocations = row.allocations.map(item => {
      const slice = exactObject(item, ['creditEntryId', 'amount'])
      const creditEntryId = parseTuitionObligationId(slice.creditEntryId)
      if (seen.has(creditEntryId)) return invalid()
      seen.add(creditEntryId)
      return {
        creditEntryId,
        amount: parseTuitionObligationAmount(slice.amount),
      }
    })
  }
  return {
    schemaVersion: 1,
    commandKey: parseTuitionObligationCommandKey(row.commandKey),
    confirmed: true,
    expectedScope: parseTuitionObligationScope(row.expectedScope),
    refundId: parseTuitionObligationId(row.refundId),
    disposition,
    allocations,
    reason: row.reason,
  }
}

export function tuitionRefundObligationIntentHash(
  organizationId: string,
  actorId: string,
  command: TuitionRefundObligationCommand,
): string {
  const normalizedAllocations = command.allocations
    ? [...command.allocations].sort((a, b) => a.creditEntryId.localeCompare(b.creditEntryId))
    : null
  return createHash('sha256')
    .update(
      JSON.stringify({
        schemaVersion: 1,
        organizationId,
        actorId,
        refundId: command.refundId,
        disposition: command.disposition,
        allocations: normalizedAllocations,
        reason: command.reason,
      }),
    )
    .digest('hex')
}
