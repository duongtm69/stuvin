import {
  NetworkPassPurchaseError, readNetworkPurchaseSnapshot, readNetworkPurchaseReceipt, assertNetworkPurchaseReceiptIntent,
  networkPurchaseIntent, parseNetworkPurchaseCommandKey, type NetworkPurchaseCommand, type NetworkPurchaseCurrencyPolicy,
  type NetworkPurchaseQuoteRequest, type NetworkPurchaseReceipt, type NetworkPurchaseScope, type NetworkPurchaseSnapshot,
} from './network-pass-purchase.contract'

const unavailable = (): never => { throw new NetworkPassPurchaseError('NETWORK_PURCHASE_RESULT_INVALID', 503) }
function object(raw: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return unavailable()
  const row = raw as Record<string, unknown>, actual = Reflect.ownKeys(row)
  if (actual.length !== keys.length || keys.some(key => !Object.hasOwn(row, key)) || actual.some(key => typeof key !== 'string' || !keys.includes(key))) return unavailable()
  return row
}
function hash(raw: unknown): string { return typeof raw === 'string' && /^[a-f0-9]{64}$/u.test(raw) ? raw : unavailable() }
function sameBuyer(snapshot: NetworkPurchaseSnapshot, authority: NetworkPurchaseScope) {
  if (snapshot.pass.issuerOrganizationId !== authority.issuerOrganizationId || snapshot.buyer.organizationId !== authority.issuerOrganizationId
    || snapshot.buyer.actorId !== authority.actorId) return unavailable()
}
export interface NetworkPurchaseQuoteView { snapshot: NetworkPurchaseSnapshot; quoteHash: string }
export interface NetworkPurchaseExecution { receipt: NetworkPurchaseReceipt; replayed: boolean }
export type NetworkPurchaseRecovery = { state: 'UNKNOWN'; commandKey: string } | { state: 'RECORDED'; receipt: NetworkPurchaseReceipt }
export function readNetworkPurchaseQuoteEnvelope(raw: unknown, authority: NetworkPurchaseScope, request: NetworkPurchaseQuoteRequest,
  quoteId: string, currencies: NetworkPurchaseCurrencyPolicy): NetworkPurchaseQuoteView {
  try {
    const row = object(raw, ['snapshot', 'quoteHash']), snapshot = readNetworkPurchaseSnapshot(row.snapshot, currencies)
    sameBuyer(snapshot, authority)
    if (snapshot.quoteId !== quoteId || snapshot.buyer.customerProfileId !== request.buyerCustomerProfileId
      || snapshot.buyer.beneficiaryCustomerProfileId !== request.beneficiaryCustomerProfileId) return unavailable()
    return { snapshot, quoteHash: hash(row.quoteHash) }
  } catch { return unavailable() }
}
export function readNetworkPurchaseExecutionEnvelope(raw: unknown, authority: NetworkPurchaseScope, command: NetworkPurchaseCommand,
  currencies: NetworkPurchaseCurrencyPolicy): NetworkPurchaseExecution {
  try {
    const row = object(raw, ['receipt', 'replayed', 'intent'])
    if (typeof row.replayed !== 'boolean') return unavailable()
    const expected = networkPurchaseIntent(command), received = object(row.intent, Object.keys(expected))
    if (Object.entries(expected).some(([key, value]) => received[key] !== value)) return unavailable()
    const receipt = readNetworkPurchaseReceipt(row.receipt, currencies)
    assertNetworkPurchaseReceiptIntent(authority, command, receipt)
    return { receipt, replayed: row.replayed }
  } catch { return unavailable() }
}
/** A recovery request has no admission/expiry check and returns only the requesting actor's bound result. */
export function readNetworkPurchaseRecoveryEnvelope(raw: unknown, authority: NetworkPurchaseScope, commandKey: string,
  currencies: NetworkPurchaseCurrencyPolicy): NetworkPurchaseRecovery {
  try {
    const key = parseNetworkPurchaseCommandKey(commandKey)
    if (raw && typeof raw === 'object' && 'state' in raw && raw.state === 'UNKNOWN') {
      const row = object(raw, ['state', 'commandKey'])
      if (row.commandKey !== key) return unavailable()
      return { state: 'UNKNOWN', commandKey: key }
    }
    const row = object(raw, ['state', 'receipt'])
    if (row.state !== 'RECORDED') return unavailable()
    const receipt = readNetworkPurchaseReceipt(row.receipt, currencies)
    sameBuyer(receipt.snapshot, authority)
    if (receipt.commandKey !== key || receipt.actorId !== authority.actorId || receipt.issuerOrganizationId !== authority.issuerOrganizationId) return unavailable()
    return { state: 'RECORDED', receipt }
  } catch { return unavailable() }
}

/** Controlled SQL tags only; no raw query, token, constraint detail, or cause reaches a response. */
export function networkPurchaseDatabaseError(error: unknown): never {
  if (error instanceof NetworkPassPurchaseError) throw error
  const candidate = error as { code?: unknown; meta?: { code?: unknown; message?: unknown; database_error?: unknown } } | null
  const retry = candidate?.code === 'P2034' || candidate?.code === 'P2028' || candidate?.meta?.code === '55P03' || candidate?.meta?.code === '40P01'
  if (!retry && (candidate?.meta?.code === '23514' || candidate?.meta?.code === '42501')) {
    const message = [candidate.meta.message, candidate.meta.database_error].filter((value): value is string => typeof value === 'string').join('\n')
    const statuses: Record<string, number> = {
      NETWORK_PURCHASE_SESSION_UNAVAILABLE: 401, NETWORK_PURCHASE_CONTEXT_REQUIRED: 403,
      NETWORK_PURCHASE_CUSTOMER_UNAVAILABLE: 403, NETWORK_PURCHASE_BENEFICIARY_UNAVAILABLE: 403,
      NETWORK_PURCHASE_BUYER_UNAVAILABLE: 403, NETWORK_PURCHASE_BENEFICIARY_UNAUTHORIZED: 403,
      NETWORK_PURCHASE_ISSUER_UNAVAILABLE: 403, NETWORK_PURCHASE_STUDIO_UNAVAILABLE: 403,
      NETWORK_PURCHASE_PORTAL_UNAVAILABLE: 403, NETWORK_PURCHASE_STUDIO_RESTRICTED: 403,
      NETWORK_PURCHASE_LINK_UNAVAILABLE: 404, NETWORK_PURCHASE_QUOTE_UNAVAILABLE: 404,
      NETWORK_PURCHASE_COMMAND_CONFLICT: 409, NETWORK_PURCHASE_QUOTE_CHANGED: 409,
      NETWORK_PURCHASE_QUOTE_ALREADY_PURCHASED: 409,
      NETWORK_PURCHASE_QUOTE_EXPIRED: 409, NETWORK_PURCHASE_POLICY_UNAVAILABLE: 409,
      NETWORK_PURCHASE_INPUT_INVALID: 400,
    }
    const tag = message.match(/\bNETWORK_PURCHASE_[A-Z0-9_]+\b/u)?.[0]
    if (tag && Object.hasOwn(statuses, tag)) throw new NetworkPassPurchaseError(tag, statuses[tag])
  }
  throw new NetworkPassPurchaseError('NETWORK_PURCHASE_UNAVAILABLE', 503)
}
