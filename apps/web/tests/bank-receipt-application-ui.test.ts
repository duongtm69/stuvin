import { describe, expect, it } from 'vitest'
import { bankApplicationAmountFits, bankApplicationStorageKey, clearBankApplication, restoreBankApplication, retainBankApplication,
  verifyBankApplicationResult, verifyBankApplicationScope, verifyBankApplicationStatus, type BankApplicationIntent, type IntentStorage } from '../lib/bank-receipt-application-ui'

const scope = { organizationId: 'studio_1', viewerUserId: 'operator_1' }
const intent = (): BankApplicationIntent => ({ version: 1, organizationId: scope.organizationId, actorId: scope.viewerUserId, receiptId: 'receipt_1',
  input: { invoiceId: 'invoice_1', customerProfileId: 'payer_1', amount: '150000.0000', currency: 'VND', quoteHash: 'a'.repeat(64),
    commandKey: 'command_1234567890', confirmed: true, confirmedOwner: true, note: 'Checked the bank evidence' } })
const result = () => ({ applicationId: 'application_1', receiptId: 'receipt_1', invoiceId: 'invoice_1', paymentId: 'payment_1', customerProfileId: 'payer_1',
  currency: 'VND' as const, amount: '150000.0000', invoiceBalanceAfter: '50000.0000', receiptBalanceAfter: '0.0000', invoiceStatus: 'PENDING' as const,
  appliedAt: '2026-10-27T03:00:00.000Z', recordedAt: '2026-10-27T03:00:00.000Z', replayed: false })
const cancellation = () => ({ state: 'CANCELLED' as const, data: { id: 'cancellation_1', receiptId: 'receipt_1', commandKey: 'command_1234567890', recordedAt: '2026-10-27T03:00:00.000Z', replayed: true } })
function storage(): IntentStorage {
  const entries = new Map<string, string>()
  return { getItem: key => entries.get(key) ?? null, setItem: (key, value) => { entries.set(key, value) }, removeItem: key => { entries.delete(key) } }
}

describe('Bank receipt allocation: retained intent and verified terminal results', () => {
  it('restores the exact amount, key and cancellation reason after a reload', () => {
    const store = storage(), pending = { ...intent(), cancellationReason: 'Correct the selected invoice' }
    retainBankApplication(store, scope, pending)
    expect(restoreBankApplication(store, scope)).toEqual({ state: 'READY', intent: pending })
    expect(bankApplicationStorageKey(scope)).not.toBe(bankApplicationStorageKey({ ...scope, viewerUserId: 'other_operator' }))
    expect(bankApplicationStorageKey(scope)).not.toBe(bankApplicationStorageKey({ ...scope, organizationId: 'other_studio' }))
  })
  it('preserves malformed or foreign saved data and blocks a replacement command', () => {
    for (const raw of ['{invalid', JSON.stringify({ ...intent(), actorId: 'other_operator' }), JSON.stringify({ ...intent(), input: { ...intent().input, amount: 150000 } })]) {
      const store = storage(), key = bankApplicationStorageKey(scope)
      store.setItem(key, raw)
      expect(restoreBankApplication(store, scope)).toEqual({ state: 'BLOCKED' })
      expect(() => retainBankApplication(store, scope, intent())).toThrow()
      expect(store.getItem(key)).toBe(raw)
    }
  })
  it('does not submit when browser storage cannot retain the request', () => {
    const store: IntentStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
    expect(() => retainBankApplication(store, scope, intent())).toThrow('BANK_APPLICATION_STORAGE_UNAVAILABLE')
  })
  it('blocks a new receipt, changed amount or different command while one intent is uncertain', () => {
    const store = storage(), original = intent()
    retainBankApplication(store, scope, original)
    for (const next of [{ ...original, receiptId: 'receipt_2' }, { ...original, input: { ...original.input, amount: '100000' } },
      { ...original, input: { ...original.input, commandKey: 'command_9876543210' } }]) {
      expect(() => retainBankApplication(store, scope, next)).toThrow('BANK_APPLICATION_PENDING_INTENT_CHANGED')
    }
    expect(restoreBankApplication(store, scope)).toEqual({ state: 'READY', intent: original })
  })
  it('retains cancellation before HTTP and never replaces its reason on retry', () => {
    const store = storage(), original = intent(), cancelled = { ...original, cancellationReason: 'Correct the selected invoice' }
    retainBankApplication(store, scope, original)
    retainBankApplication(store, scope, cancelled)
    retainBankApplication(store, scope, cancelled)
    expect(() => retainBankApplication(store, scope, { ...cancelled, cancellationReason: 'Use a different reason' })).toThrow()
    expect(() => retainBankApplication(store, scope, original)).toThrow()
    expect(restoreBankApplication(store, scope)).toEqual({ state: 'READY', intent: cancelled })
  })
  it('never deletes an uncertain request after NOT_COMMITTED', () => {
    const store = storage(), original = intent()
    retainBankApplication(store, scope, original)
    expect(() => clearBankApplication(store, scope, original, { state: 'NOT_COMMITTED' })).toThrow('BANK_APPLICATION_RESULT_UNCERTAIN')
    expect(restoreBankApplication(store, scope).state).toBe('READY')
  })
  it('accepts an already committed allocation returned while cancelling', () => {
    const store = storage(), original = { ...intent(), cancellationReason: 'Correct the selected invoice' }
    retainBankApplication(store, scope, original)
    clearBankApplication(store, scope, original, { state: 'COMMITTED', data: result() })
    expect(restoreBankApplication(store, scope)).toEqual({ state: 'EMPTY' })
  })
  it('clears the request only after a matching server cancellation', () => {
    const store = storage(), original = { ...intent(), cancellationReason: 'Correct the selected invoice' }
    retainBankApplication(store, scope, original)
    clearBankApplication(store, scope, original, cancellation())
    expect(restoreBankApplication(store, scope)).toEqual({ state: 'EMPTY' })
  })
  it('preserves the command if the response belongs to another receipt, payer, invoice or amount', () => {
    const store = storage(), original = intent()
    retainBankApplication(store, scope, original)
    for (const wrong of [{ ...result(), receiptId: 'receipt_2' }, { ...result(), invoiceId: 'invoice_2' },
      { ...result(), customerProfileId: 'payer_2' }, { ...result(), amount: '149999.0000' }]) {
      expect(() => clearBankApplication(store, scope, original, { state: 'COMMITTED', data: wrong })).toThrow()
      expect(restoreBankApplication(store, scope).state).toBe('READY')
    }
  })
  it('rejects a cancellation for another receipt or command key', () => {
    const original = intent()
    expect(() => verifyBankApplicationStatus({ ...cancellation(), data: { ...cancellation().data, commandKey: 'other_command_12345' } }, original)).toThrow()
    expect(() => verifyBankApplicationStatus({ ...cancellation(), data: { ...cancellation().data, receiptId: 'other_receipt' } }, original)).toThrow()
  })
  it('validates response schemas and preserves money strings', () => {
    expect(verifyBankApplicationResult(result(), intent()).amount).toBe('150000.0000')
    expect(() => verifyBankApplicationResult({ ...result(), amount: 150000 }, intent())).toThrow()
    expect(() => verifyBankApplicationStatus({ state: 'UNKNOWN' }, intent())).toThrow()
  })
  it('rejects data returned for a different studio, operator or receipt', () => {
    const response = { ...scope, viewerUserId: scope.viewerUserId, receipt: { id: 'receipt_1' } }
    expect(verifyBankApplicationScope(response, scope, 'receipt_1')).toBe(response)
    expect(() => verifyBankApplicationScope({ ...response, organizationId: 'studio_2' }, scope, 'receipt_1')).toThrow()
    expect(() => verifyBankApplicationScope({ ...response, viewerUserId: 'operator_2' }, scope, 'receipt_1')).toThrow()
    expect(() => verifyBankApplicationScope(response, scope, 'receipt_2')).toThrow()
  })
  it('refuses a write using a foreign scope', () => {
    const store = storage()
    expect(() => retainBankApplication(store, { ...scope, organizationId: 'studio_2' }, intent())).toThrow('BANK_APPLICATION_SCOPE_CHANGED')
    expect(restoreBankApplication(store, scope)).toEqual({ state: 'EMPTY' })
  })
  it('keeps the saved request if browser storage cannot remove it', () => {
    const entries = storage(), store: IntentStorage = { ...entries, removeItem: () => {} }
    retainBankApplication(store, scope, intent())
    expect(() => clearBankApplication(store, scope, intent(), { state: 'COMMITTED', data: result() })).toThrow('BANK_APPLICATION_STORAGE_UNAVAILABLE')
    expect(restoreBankApplication(store, scope).state).toBe('READY')
  })
})

describe('Exact VND allocation limits', () => {
  it('compares whole dong exactly at the contract upper bound', () => {
    expect(bankApplicationAmountFits('999999999999999.0000', '999999999999999.0000')).toBe(true)
    expect(bankApplicationAmountFits('999999999999999', '999999999999998.0000')).toBe(false)
    expect(bankApplicationAmountFits('1', '0.0000')).toBe(false)
  })
  it('rejects fractions, separators, exponent notation and noncanonical amounts', () => {
    for (const value of ['0', '-1', '1.5', '1,000', '1e3', '01', '', '1000000000000000', ' 1 ']) {
      expect(bankApplicationAmountFits(value, '100000.0000')).toBe(false)
    }
    expect(bankApplicationAmountFits('1', '1.5000')).toBe(false)
  })
})
