import { NETWORK_PURCHASE_CURRENCY_REGISTRY_VERSION, NETWORK_PURCHASE_CURRENCY_REGISTRY_SHA256, NETWORK_PURCHASE_CURRENCY_SCALES } from './network-pass-provider-currency-registry-v1.ts'

export type AmountOperation = 'CHARGE' | 'REFUND' | 'PAYOUT' | 'RECEIPT' | 'PAYMENT_INSTRUCTIONS'
export interface RecordedNetworkAmount { registryVersion: 1; currency: string; scale: number; amount: string }
/** Arithmetic declaration from trusted adapter code/configuration, never a client capability assertion. */
export interface DeclaredIntegerPolicy {
 kind: 'EXACT_INTEGER_V1'; policyId: string; version: 1; operation: AmountOperation;
 currency: string; requestExponent: number; quantumUnits: string; minimumUnits: string; maximumUnits: string
}
export interface ExactProviderAmount {
 policyId: string; policyVersion: 1; operation: AmountOperation; registryVersion: 1;
 currency: string; recordedScale: number; requestExponent: number; units: string
}
export class NetworkProviderAmountError extends Error {
 constructor(readonly code: string) { super('STUVIN provider amount conversion is unavailable or does not match the recorded financial precision.'); this.name = 'NetworkProviderAmountError' }
}
const fail = (code: string): never => { throw new NetworkProviderAmountError(code) }
const SAFE_INTEGER = 9_007_199_254_740_991n
const MAX_ATOMS = 9_999_999_999_999_999_999n
const operations = ['CHARGE', 'REFUND', 'PAYOUT', 'RECEIPT', 'PAYMENT_INSTRUCTIONS'] as const
const keys = (value: unknown, expected: string[]): Record<string, unknown> => {
 if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return fail('AMOUNT_INPUT_INVALID')
 const row = value as Record<string, unknown>, own = Reflect.ownKeys(row)
 if (own.length !== expected.length || expected.some(key => !Object.hasOwn(row, key)) || own.some(key => typeof key !== 'string' || !expected.includes(key))) return fail('AMOUNT_INPUT_INVALID')
 return row
}
function unsigned(value: unknown): bigint {
 if (typeof value !== 'string' || !/^(0|[1-9]\d{0,18})$/u.test(value)) return fail('AMOUNT_INTEGER_INVALID')
 return BigInt(value)
}
function exponent(value: unknown): number {
 if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 4) return fail('AMOUNT_POLICY_INVALID')
 return value
}
function scale(currency: unknown): number {
 if (typeof currency !== 'string' || !/^[A-Z]{3}$/u.test(currency) || !Object.hasOwn(NETWORK_PURCHASE_CURRENCY_SCALES, currency)) return fail('AMOUNT_CURRENCY_UNRECOGNIZED')
 return NETWORK_PURCHASE_CURRENCY_SCALES[currency]!
}
function recorded(raw: unknown): RecordedNetworkAmount {
 const row = keys(raw, ['registryVersion', 'currency', 'scale', 'amount'])
 if (row.registryVersion !== NETWORK_PURCHASE_CURRENCY_REGISTRY_VERSION) return fail('AMOUNT_REGISTRY_MISMATCH')
 const digits = scale(row.currency)
 if (row.scale !== digits) return fail('AMOUNT_SCALE_MISMATCH')
 if (typeof row.amount !== 'string' || !/^(0|[1-9]\d{0,14})\.\d{4}$/u.test(row.amount)) return fail('AMOUNT_CANONICAL_INVALID')
 const atoms = BigInt(row.amount.replace('.', ''))
 if (atoms % (10n ** BigInt(4 - digits)) !== 0n) return fail('AMOUNT_PRECISION_LOSS')
 return { registryVersion: 1, currency: row.currency as string, scale: digits, amount: row.amount }
}
function envelope(raw: unknown): ExactProviderAmount {
 const row = keys(raw, ['policyId', 'policyVersion', 'operation', 'registryVersion', 'currency', 'recordedScale', 'requestExponent', 'units'])
 if (typeof row.policyId !== 'string' || !/^[A-Za-z0-9_.:-]{1,100}$/u.test(row.policyId) || row.policyVersion !== 1
  || !operations.includes(row.operation as AmountOperation)) return fail('AMOUNT_POLICY_INVALID')
 if (row.registryVersion !== 1) return fail('AMOUNT_REGISTRY_MISMATCH')
 if (row.recordedScale !== scale(row.currency)) return fail('AMOUNT_SCALE_MISMATCH')
 const requestExponent = exponent(row.requestExponent), atoms = unsigned(row.units) * (10n ** BigInt(4 - requestExponent))
 if (atoms > MAX_ATOMS) return fail('AMOUNT_OUT_OF_RANGE')
 if (atoms % (10n ** BigInt(4 - (row.recordedScale as number))) !== 0n) return fail('AMOUNT_PRECISION_LOSS')
 return row as unknown as ExactProviderAmount
}

/** Exact arithmetic only: a declaration does not establish merchant support, payment proof or a working provider. */
export function createDeclaredIntegerAmountConverter(raw: DeclaredIntegerPolicy) {
 const row = keys(raw, ['kind', 'policyId', 'version', 'operation', 'currency', 'requestExponent', 'quantumUnits', 'minimumUnits', 'maximumUnits'])
 if (row.kind !== 'EXACT_INTEGER_V1' || row.version !== 1 || typeof row.policyId !== 'string' || !/^[A-Za-z0-9_.:-]{1,100}$/u.test(row.policyId)
  || !operations.includes(row.operation as AmountOperation)) return fail('AMOUNT_POLICY_INVALID')
 const currency = row.currency as string, digits = scale(currency), requestExponent = exponent(row.requestExponent)
 const quantum = unsigned(row.quantumUnits), minimum = unsigned(row.minimumUnits), maximum = unsigned(row.maximumUnits)
 if (quantum === 0n || maximum === 0n || minimum > maximum || maximum > MAX_ATOMS || quantum > maximum
  || ((minimum + quantum - 1n) / quantum) * quantum > maximum) return fail('AMOUNT_POLICY_INVALID')
 const policy = Object.freeze({ policyId: row.policyId, version: 1 as const, operation: row.operation as AmountOperation, currency, requestExponent })
 const divisor = 10n ** BigInt(4 - requestExponent)
 function checkedUnits(rawUnits: unknown): bigint {
  const units = unsigned(rawUnits)
  if (units < minimum || units > maximum) return fail('AMOUNT_OUT_OF_RANGE')
  if (units % quantum !== 0n) return fail('AMOUNT_QUANTUM_MISMATCH')
  return units
 }
 function correlate(rawAmount: unknown): ExactProviderAmount {
  const amount = envelope(rawAmount)
  if (amount.policyId !== policy.policyId || amount.policyVersion !== policy.version || amount.operation !== policy.operation
   || amount.currency !== currency || amount.recordedScale !== digits || amount.requestExponent !== requestExponent) return fail('AMOUNT_POLICY_MISMATCH')
  return amount
 }
 function decode(rawAmount: ExactProviderAmount): RecordedNetworkAmount {
  const amount = correlate(rawAmount), atoms = checkedUnits(amount.units) * divisor
  if (atoms > MAX_ATOMS) return fail('AMOUNT_OUT_OF_RANGE')
  const canonical = (atoms / 10_000n).toString() + '.' + (atoms % 10_000n).toString().padStart(4, '0')
  return recorded({ registryVersion: 1, currency, scale: digits, amount: canonical })
 }
 function encode(rawMoney: RecordedNetworkAmount): ExactProviderAmount {
  const money = recorded(rawMoney)
  if (money.currency !== currency) return fail('AMOUNT_POLICY_MISMATCH')
  const atoms = BigInt(money.amount.replace('.', ''))
  if (atoms % divisor !== 0n) return fail('AMOUNT_PRECISION_LOSS')
  const units = checkedUnits((atoms / divisor).toString())
  return Object.freeze({ policyId: policy.policyId, policyVersion: policy.version, operation: policy.operation, registryVersion: 1, currency, recordedScale: digits, requestExponent, units: units.toString() })
 }
 return Object.freeze({
  policy, registrySha256: NETWORK_PURCHASE_CURRENCY_REGISTRY_SHA256, encode, decode,
  /** The only Number conversion; validate the full envelope and exact reverse conversion first. */
  toSafeSdkInteger(rawAmount: ExactProviderAmount): number {
   const amount = correlate(rawAmount); decode(amount)
   const units = unsigned(amount.units)
   if (units > SAFE_INTEGER) return fail('AMOUNT_UNSAFE_SDK_INTEGER')
   return Number(units)
  },
 })
}

/** Positive refund quantities only. Both amounts must come from trusted recorded/proved operations; this is no refund proof. */
export function assertRefundWithinCaptured(rawRefund: ExactProviderAmount, rawCaptured: ExactProviderAmount): void {
 const refund = envelope(rawRefund), captured = envelope(rawCaptured)
 if (refund.operation !== 'REFUND' || captured.operation !== 'CHARGE' || refund.policyId !== captured.policyId || refund.policyVersion !== captured.policyVersion
  || refund.currency !== captured.currency || refund.recordedScale !== captured.recordedScale || refund.requestExponent !== captured.requestExponent) return fail('AMOUNT_REFUND_SCOPE_MISMATCH')
 if (unsigned(refund.units) === 0n || unsigned(refund.units) > unsigned(captured.units)) return fail('AMOUNT_REFUND_EXCEEDS_CAPTURE')
}

export type KnownNetworkAmountPolicy = 'SEPAY_VND_RECEIPT_V1' | 'SEPAY_VND_INSTRUCTIONS_V1'
/** Trusted server adapter selection only. No client policy/capability object or inferred provider currency list is accepted. */
export function createKnownNetworkAmountConverter(policy: KnownNetworkAmountPolicy) {
 if (policy !== 'SEPAY_VND_RECEIPT_V1' && policy !== 'SEPAY_VND_INSTRUCTIONS_V1') return fail('AMOUNT_PROVIDER_UNAVAILABLE')
 // Existing SePay parser and QR projection require positive whole VND <= Number.MAX_SAFE_INTEGER.
 return createDeclaredIntegerAmountConverter({ kind: 'EXACT_INTEGER_V1', policyId: policy, version: 1,
  operation: policy === 'SEPAY_VND_RECEIPT_V1' ? 'RECEIPT' : 'PAYMENT_INSTRUCTIONS', currency: 'VND', requestExponent: 0,
  quantumUnits: '1', minimumUnits: '1', maximumUnits: '9007199254740991' })
}
