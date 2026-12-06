import { z } from 'zod'
import { bankApplicationId, bankApplicationInput, bankApplicationCancellationInput, bankApplicationStoredResult } from '@stuvin/finance/bank-application-contract'
import type { BankApplicationResult, BankApplicationStatus } from '@stuvin/api-client'
import type { StudioScope } from './studio-scope-contract'

const intentSchema = z.object({
  version: z.literal(1), organizationId: bankApplicationId, actorId: bankApplicationId, receiptId: bankApplicationId,
  input: bankApplicationInput, cancellationReason: z.string().trim().min(5).max(1000).optional(),
}).strict()
export type BankApplicationIntent = z.infer<typeof intentSchema>
export type IntentStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export type RestoredBankApplication = { state: 'EMPTY' } | { state: 'READY'; intent: BankApplicationIntent } | { state: 'BLOCKED' }

export function bankApplicationStorageKey(scope: StudioScope) {
  return `STUVIN:bank-application:v1:${scope.organizationId}:${scope.viewerUserId}`
}
export function restoreBankApplication(storage: IntentStorage, scope: StudioScope): RestoredBankApplication {
  try {
    const raw = storage.getItem(bankApplicationStorageKey(scope))
    if (raw === null) return { state: 'EMPTY' }
    const parsed = intentSchema.safeParse(JSON.parse(raw))
    if (!parsed.success || parsed.data.organizationId !== scope.organizationId || parsed.data.actorId !== scope.viewerUserId) return { state: 'BLOCKED' }
    return { state: 'READY', intent: parsed.data }
  } catch { return { state: 'BLOCKED' } }
}
export function retainBankApplication(storage: IntentStorage, scope: StudioScope, intent: BankApplicationIntent) {
  const parsed = intentSchema.parse(intent)
  if (parsed.organizationId !== scope.organizationId || parsed.actorId !== scope.viewerUserId) throw new Error('BANK_APPLICATION_SCOPE_CHANGED')
  if (parsed.cancellationReason !== undefined) bankApplicationCancellationInput.parse({ ...parsed.input, cancelled: true, cancellationReason: parsed.cancellationReason })
  const previous = restoreBankApplication(storage, scope)
  if (previous.state === 'BLOCKED') throw new Error('BANK_APPLICATION_STORAGE_UNAVAILABLE')
  if (previous.state === 'READY' && (previous.intent.receiptId !== parsed.receiptId || JSON.stringify(previous.intent.input) !== JSON.stringify(parsed.input)
    || previous.intent.cancellationReason !== undefined && previous.intent.cancellationReason !== parsed.cancellationReason)) throw new Error('BANK_APPLICATION_PENDING_INTENT_CHANGED')
  const key = bankApplicationStorageKey(scope), value = JSON.stringify(parsed)
  storage.setItem(key, value)
  if (storage.getItem(key) !== value) throw new Error('BANK_APPLICATION_STORAGE_UNAVAILABLE')
  return parsed
}
export function clearBankApplication(storage: IntentStorage, scope: StudioScope, intent: BankApplicationIntent, status: BankApplicationStatus) {
  const verified = verifyBankApplicationStatus(status, intent)
  if (verified.state === 'NOT_COMMITTED') throw new Error('BANK_APPLICATION_RESULT_UNCERTAIN')
  const previous = restoreBankApplication(storage, scope)
  if (previous.state !== 'READY' || JSON.stringify(previous.intent.input) !== JSON.stringify(intent.input) || previous.intent.receiptId !== intent.receiptId)
    throw new Error('BANK_APPLICATION_PENDING_INTENT_CHANGED')
  const key = bankApplicationStorageKey(scope)
  storage.removeItem(key)
  if (storage.getItem(key) !== null) throw new Error('BANK_APPLICATION_STORAGE_UNAVAILABLE')
}

/** VND commands accept whole dong only; compare exact strings without floating point conversion. */
export function bankApplicationAmountFits(amount: string, maximum: string) {
  if (!/^[1-9]\d{0,14}(?:\.0{1,4})?$/.test(amount) || !/^(?:0|[1-9]\d{0,14})\.0000$/.test(maximum)) return false
  return BigInt(amount.split('.')[0]!) <= BigInt(maximum.split('.')[0]!)
}
export function verifyBankApplicationScope<T extends { organizationId: string; viewerUserId: string; receipt: { id: string } }>(value: T, scope: StudioScope, receiptId: string): T {
  if (value.organizationId !== scope.organizationId || value.viewerUserId !== scope.viewerUserId || value.receipt.id !== receiptId) throw new Error('BANK_APPLICATION_SCOPE_CHANGED')
  return value
}
const resultSchema = bankApplicationStoredResult.extend({ recordedAt: z.string().datetime(), replayed: z.boolean() }).strict()
const cancelledSchema = z.object({ id: bankApplicationId, receiptId: bankApplicationId, commandKey: z.string(), recordedAt: z.string().datetime(), replayed: z.boolean() }).strict()
export function verifyBankApplicationResult(raw: unknown, intent: BankApplicationIntent): BankApplicationResult {
  const value = resultSchema.parse(raw), input = intent.input
  if (value.receiptId !== intent.receiptId || value.invoiceId !== input.invoiceId || value.customerProfileId !== input.customerProfileId
    || value.currency !== input.currency || BigInt(value.amount.split('.')[0]!) !== BigInt(input.amount.split('.')[0]!)) throw new Error('BANK_APPLICATION_RESULT_MISMATCH')
  return value
}
export function verifyBankApplicationStatus(raw: unknown, intent: BankApplicationIntent): BankApplicationStatus {
  const status = z.object({ state: z.enum(['NOT_COMMITTED', 'COMMITTED', 'CANCELLED']), data: z.unknown().optional() }).strict().parse(raw)
  if (status.state === 'COMMITTED') return { state: 'COMMITTED', data: verifyBankApplicationResult(status.data, intent) }
  if (status.state === 'CANCELLED') {
    const data = cancelledSchema.parse(status.data)
    if (data.receiptId !== intent.receiptId || data.commandKey !== intent.input.commandKey) throw new Error('BANK_APPLICATION_RESULT_MISMATCH')
    return { state: 'CANCELLED', data }
  }
  return { state: 'NOT_COMMITTED' }
}
