import {
  NetworkPassPurchaseError, parseNetworkPurchaseCommandKey, readNetworkPurchaseBenefits,
  readNetworkPurchasePolicyPrice, readNetworkPurchasePolicyTerms,
  type NetworkPurchaseCurrencyPolicy, type NetworkPurchasePolicyPrice, type NetworkPurchaseScope, type NetworkPurchaseSnapshot,
} from './network-pass-purchase.contract'

export class NetworkPassPurchasePolicyError extends Error {
  constructor(readonly code = 'NETWORK_PURCHASE_POLICY_INPUT_INVALID', readonly status = 400) {
    super('Thông tin chính sách bán thẻ STUVIN chưa hợp lệ. Vui lòng kiểm tra lại.')
    this.name = 'NetworkPassPurchasePolicyError'
  }
}
const invalid = (): never => { throw new NetworkPassPurchasePolicyError() }
function object(raw: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || ![Object.prototype, null].includes(Object.getPrototypeOf(raw))) return invalid()
  const row = raw as Record<string, unknown>, actual = Reflect.ownKeys(row)
  if (actual.length !== keys.length || actual.some(key => typeof key !== 'string' || !keys.includes(key)) || keys.some(key => !Object.hasOwn(row, key))) return invalid()
  return row
}
export function networkPurchasePolicyId(raw: unknown): string {
  return typeof raw === 'string' && /^[A-Za-z0-9_-]{1,200}$/u.test(raw) ? raw : invalid()
}
function integer(raw: unknown, minimum = 1, maximum = 2_147_483_647): number {
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= minimum && raw <= maximum ? raw : invalid()
}
function key(raw: unknown): string { try { return parseNetworkPurchaseCommandKey(raw) } catch { return invalid() } }
function hash(raw: unknown): string { return typeof raw === 'string' && /^[a-f0-9]{64}$/u.test(raw) ? raw : invalid() }
function date(raw: unknown): string {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(raw)) return invalid()
  const value = new Date(raw)
  return Number.isFinite(value.getTime()) && value.toISOString() === raw ? raw : invalid()
}
export function parseNetworkPurchasePolicyKey(raw: unknown): string { return key(raw) }
function scope(raw: unknown): NetworkPurchaseScope {
  const row = object(raw, ['issuerOrganizationId', 'actorId', 'sessionId'])
  return { issuerOrganizationId: networkPurchasePolicyId(row.issuerOrganizationId), actorId: networkPurchasePolicyId(row.actorId), sessionId: networkPurchasePolicyId(row.sessionId) }
}
export interface NetworkPurchasePolicyConfiguration {
  schemaVersion: 1; passVersion: number; price: NetworkPurchasePolicyPrice;
  benefits: NetworkPurchaseSnapshot['benefits']; terms: { id: string; version: number; body: string }
}
/** These are self-consistency checks. The actual policy RPC compares this selection with the locked current pass. */
export function readNetworkPurchasePolicyConfiguration(raw: unknown, currencies: NetworkPurchaseCurrencyPolicy): NetworkPurchasePolicyConfiguration {
  try {
    const row = object(raw, ['schemaVersion', 'passVersion', 'price', 'benefits', 'terms'])
    if (row.schemaVersion !== 1) return invalid()
    const benefits = object(row.benefits, ['credits', 'validity']), validity = object(benefits.validity, ['startEvent', 'activationDeadline', 'duration'])
    const duration = validity.duration as { kind?: unknown; hours?: unknown; days?: unknown } | null
    const days = duration?.kind === 'ELAPSED_HOURS' ? integer(duration.hours, 24, 87840) / 24 : integer(duration?.days, 1, 3660)
    integer(days, 1, 3660)
    let credits: number | null
    if ((benefits.credits as { kind?: unknown } | null)?.kind === 'LIMITED') credits = integer(object(benefits.credits, ['kind', 'count']).count, 1, 1_000_000)
    else { if (object(benefits.credits, ['kind']).kind !== 'UNLIMITED') return invalid(); credits = null }
    return { schemaVersion: 1, passVersion: integer(row.passVersion), price: readNetworkPurchasePolicyPrice(row.price, currencies),
      benefits: readNetworkPurchaseBenefits(row.benefits, days, credits), terms: readNetworkPurchasePolicyTerms(row.terms) }
  } catch (error) { if (error instanceof NetworkPassPurchaseError) return invalid(); throw error }
}
export interface NetworkPurchasePolicyCommand {
  schemaVersion: 1; commandKey: string; confirmed: true; expectedScope: NetworkPurchaseScope; expectedVersion: number; configuration: NetworkPurchasePolicyConfiguration
}
export function parseNetworkPurchasePolicyCommand(raw: unknown, currencies: NetworkPurchaseCurrencyPolicy): NetworkPurchasePolicyCommand {
  const row = object(raw, ['schemaVersion', 'commandKey', 'confirmed', 'expectedScope', 'expectedVersion', 'configuration'])
  if (row.schemaVersion !== 1 || row.confirmed !== true) return invalid()
  return { schemaVersion: 1, commandKey: key(row.commandKey), confirmed: true, expectedScope: scope(row.expectedScope), expectedVersion: integer(row.expectedVersion, 0, 2_147_483_646), configuration: readNetworkPurchasePolicyConfiguration(row.configuration, currencies) }
}
export function networkPurchasePolicyIntent(passId: string, command: Pick<NetworkPurchasePolicyCommand, 'expectedVersion' | 'configuration'>) {
  return { passId: networkPurchasePolicyId(passId), expectedVersion: command.expectedVersion, configuration: command.configuration }
}
/** Structural comparison only. PostgreSQL, never this helper, computes canonical business hashes. */
export function networkPurchasePolicySame(left: unknown, right: unknown): boolean {
  const canonical = (value: unknown): string => {
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
    if (value && typeof value === 'object') return '{' + Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => JSON.stringify(k) + ':' + canonical(v)).join(',') + '}'
    return JSON.stringify(value) ?? 'undefined'
  }
  return canonical(left) === canonical(right)
}
export interface NetworkPurchasePolicy {
  id: string; issuerOrganizationId: string; passId: string; passVersion: number; version: number; expectedVersion: number;
  actorId: string; commandKey: string; policyHash: string; configuration: NetworkPurchasePolicyConfiguration; recordedAt: string
}
export function readNetworkPurchasePolicyRow(raw: unknown, authority: NetworkPurchaseScope, passId: string, currencies: NetworkPurchaseCurrencyPolicy): NetworkPurchasePolicy {
  try {
    const row = object(raw, ['id', 'issuerOrganizationId', 'passId', 'passVersion', 'version', 'expectedVersion', 'actorId', 'commandKey', 'policyHash', 'configuration', 'recordedAt', 'registryVersion', 'currency', 'currencyScale', 'policyHashVerified', 'intentHashVerified'])
    const configuration = readNetworkPurchasePolicyConfiguration(row.configuration, currencies), version = integer(row.version), expectedVersion = integer(row.expectedVersion, 0, 2_147_483_646)
    if (row.issuerOrganizationId !== authority.issuerOrganizationId || row.passId !== passId || row.passVersion !== configuration.passVersion || version !== expectedVersion + 1
      || row.registryVersion !== 1 || row.currency !== configuration.price.currency || row.currencyScale !== configuration.price.scale || row.policyHashVerified !== true || row.intentHashVerified !== true
      || !networkPurchasePolicySame(row.configuration, configuration)) return invalid()
    return { id: key(row.id), issuerOrganizationId: networkPurchasePolicyId(row.issuerOrganizationId), passId: networkPurchasePolicyId(row.passId), passVersion: configuration.passVersion, version, expectedVersion,
      actorId: networkPurchasePolicyId(row.actorId), commandKey: key(row.commandKey), policyHash: hash(row.policyHash), configuration, recordedAt: date(row.recordedAt) }
  } catch { throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_RESULT_INVALID', 503) }
}
export function assertNetworkPurchasePolicyCommand(policy: NetworkPurchasePolicy, authority: NetworkPurchaseScope, passId: string, command: NetworkPurchasePolicyCommand) {
  if (policy.issuerOrganizationId !== authority.issuerOrganizationId || policy.actorId !== authority.actorId || policy.passId !== passId || policy.commandKey !== command.commandKey
    || policy.expectedVersion !== command.expectedVersion || !networkPurchasePolicySame(policy.configuration, command.configuration)) throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_RESULT_INVALID', 503)
}
export function readNetworkPurchasePolicyRpc(raw: unknown): { policyId: string; version: number; policyHash: string; replayed: boolean } {
  try { const row = object(raw, ['policyId', 'version', 'policyHash', 'replayed']); if (typeof row.replayed !== 'boolean') return invalid(); return { policyId: key(row.policyId), version: integer(row.version), policyHash: hash(row.policyHash), replayed: row.replayed } }
  catch { throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_RESULT_INVALID', 503) }
}
export const NETWORK_PURCHASE_POLICY_MAX_BODY_BYTES = 131_072
/** Fatal UTF-8, actual streamed byte limit, exact JSON parse. Content-Length is never authoritative. */
export async function readNetworkPurchasePolicyBody(request: Pick<Request, 'body' | 'headers'>): Promise<unknown> {
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/iu.test(request.headers.get('content-type') ?? '')) throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_CONTENT_TYPE_REQUIRED', 415)
  if (!request.body) return invalid()
  const reader = request.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0, body = '', finished = false
  try {
    for (;;) { const part = await reader.read(); if (part.done) { finished = true; break }; bytes += part.value.byteLength; if (bytes > NETWORK_PURCHASE_POLICY_MAX_BODY_BYTES) throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_BODY_TOO_LARGE', 413); body += decoder.decode(part.value, { stream: true }) }
    body += decoder.decode()
    try { return JSON.parse(body) as unknown } catch { return invalid() }
  } catch (error) { if (error instanceof NetworkPassPurchasePolicyError) throw error; return invalid() }
  finally { if (!finished) await reader.cancel().catch(() => undefined); reader.releaseLock() }
}
