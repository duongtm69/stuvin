/** C3 SOURCE PROPOSAL: parse wire facts; authorization and SQL evidence remain server responsibilities. */
import { readNetworkPassC2Binding, parseNetworkPassShareToken, type NetworkPassC2Binding } from './network-pass-eligibility.contract'

export class NetworkPassPurchaseError extends Error {
  constructor(readonly code = 'NETWORK_PURCHASE_INPUT_INVALID', readonly status = 400) {
    super('Thông tin mua thẻ chưa hợp lệ. Vui lòng kiểm tra lại tại STUVIN.')
    this.name = 'NetworkPassPurchaseError'
  }
}
const invalid = (): never => { throw new NetworkPassPurchaseError() }
function hasControl(value: string, multiline = false): boolean {
  return Array.from(value).some(character => {
    const code = character.charCodeAt(0)
    return code === 127 || (code < 32 && !(multiline && (code === 9 || code === 10)))
  })
}
function object(raw: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid()
  const row = raw as Record<string, unknown>
  if (Object.getPrototypeOf(row) !== Object.prototype && Object.getPrototypeOf(row) !== null) return invalid()
  if (Reflect.ownKeys(row).length !== keys.length || keys.some(key => !Object.hasOwn(row, key)) || Reflect.ownKeys(row).some(key => typeof key !== 'string' || !keys.includes(key))) return invalid()
  return row
}
function text(raw: unknown, maximum = 200): string {
  if (typeof raw !== 'string' || !raw || raw.length > maximum || raw !== raw.trim() || hasControl(raw)) return invalid()
  return raw
}
function termsBody(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 20_000 || hasControl(raw, true)) return invalid()
  return raw
}
function id(raw: unknown): string { const value = text(raw); return /^[A-Za-z0-9_-]+$/u.test(value) ? value : invalid() }
function integer(raw: unknown, min = 1, max = 2_147_483_647): number {
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= min && raw <= max ? raw : invalid()
}
function hash(raw: unknown): string { return typeof raw === 'string' && /^[a-f0-9]{64}$/u.test(raw) ? raw : invalid() }
function timestamp(raw: unknown): string {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(raw)) return invalid()
  const date = new Date(raw)
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== raw) return invalid()
  return raw
}
function amount(raw: unknown): string {
  return typeof raw === 'string' && /^(0|[1-9]\d{0,14})\.\d{4}$/u.test(raw) ? raw : invalid()
}
function scaled(raw: string, scale: number): bigint {
  const value = amount(raw), fraction = value.split('.')[1]!
  if (/[^0]/u.test(fraction.slice(scale))) return invalid()
  return BigInt(value.replace('.', '')) / (10n ** BigInt(4 - scale))
}
function binding(raw: unknown): NetworkPassC2Binding {
  try { return readNetworkPassC2Binding(raw) } catch { return invalid() }
}
function token(raw: unknown): string { try { return parseNetworkPassShareToken(raw) } catch { return invalid() } }
export const NETWORK_PURCHASE_MAX_BODY_BYTES = 16_384
/** One capped UTF-8 stream read. Neither a missing/forged Content-Length nor chunk boundaries bypass this cap. */
export async function readNetworkPurchaseBody(request: Pick<Request, 'body' | 'headers'>): Promise<unknown> {
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/iu.test(request.headers.get('content-type') ?? '')) {
    throw new NetworkPassPurchaseError('NETWORK_PURCHASE_CONTENT_TYPE_REQUIRED', 415)
  }
  if (!request.body) return invalid()
  const reader = request.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0, body = '', finished = false
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) { finished = true; break }
      bytes += next.value.byteLength
      if (bytes > NETWORK_PURCHASE_MAX_BODY_BYTES) throw new NetworkPassPurchaseError('NETWORK_PURCHASE_BODY_TOO_LARGE', 413)
      body += decoder.decode(next.value, { stream: true })
    }
    body += decoder.decode()
    try { return JSON.parse(body) as unknown } catch { return invalid() }
  } catch (error: unknown) {
    if (error instanceof NetworkPassPurchaseError) throw error
    return invalid()
  } finally {
    if (!finished) await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}
export interface NetworkPurchaseScope { issuerOrganizationId: string; actorId: string; sessionId: string }
function scope(raw: unknown): NetworkPurchaseScope {
  const row = object(raw, ['issuerOrganizationId', 'actorId', 'sessionId'])
  return { issuerOrganizationId: id(row.issuerOrganizationId), actorId: id(row.actorId), sessionId: id(row.sessionId) }
}
export function networkPurchaseExpectedHeaders(expected: NetworkPurchaseScope): Record<string, string> {
  return { 'x-stuvin-expected-organization-id': expected.issuerOrganizationId,
    'x-stuvin-expected-user-id': expected.actorId, 'x-stuvin-expected-session-id': expected.sessionId }
}
export function readNetworkPurchaseExpectedHeaders(headers: Pick<Headers, 'get'>): NetworkPurchaseScope {
  return scope({ issuerOrganizationId: headers.get('x-stuvin-expected-organization-id'),
    actorId: headers.get('x-stuvin-expected-user-id'), sessionId: headers.get('x-stuvin-expected-session-id') })
}
/** Supplied values only assert context; they never establish signed authority. */
export function assertNetworkPurchaseScope(authority: NetworkPurchaseScope, expected: NetworkPurchaseScope): void {
  if (authority.issuerOrganizationId !== expected.issuerOrganizationId || authority.actorId !== expected.actorId || authority.sessionId !== expected.sessionId) {
    throw new NetworkPassPurchaseError('NETWORK_PURCHASE_CONTEXT_CHANGED', 409)
  }
}
export interface NetworkPurchaseQuoteRequest {
  schemaVersion: 1; expectedScope: NetworkPurchaseScope; shareToken: string;
  buyerCustomerProfileId: string; beneficiaryCustomerProfileId: string
}
export function parseNetworkPurchaseQuoteRequest(raw: unknown): NetworkPurchaseQuoteRequest {
  const row = object(raw, ['schemaVersion', 'expectedScope', 'shareToken', 'buyerCustomerProfileId', 'beneficiaryCustomerProfileId'])
  if (row.schemaVersion !== 1) return invalid()
  return { schemaVersion: 1, expectedScope: scope(row.expectedScope), shareToken: token(row.shareToken),
    buyerCustomerProfileId: id(row.buyerCustomerProfileId), beneficiaryCustomerProfileId: id(row.beneficiaryCustomerProfileId) }
}
export interface NetworkPurchaseCommand {
  schemaVersion: 1; operation: 'PURCHASE'; commandKey: string; confirmed: true; expectedScope: NetworkPurchaseScope;
  quoteId: string; expectedQuoteHash: string; acceptedTermsHash: string
}
export function parseNetworkPurchaseCommandKey(raw: unknown): string {
  return typeof raw === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(raw) ? raw : invalid()
}
export function parseNetworkPurchaseCommand(raw: unknown): NetworkPurchaseCommand {
  const row = object(raw, ['schemaVersion', 'operation', 'commandKey', 'confirmed', 'expectedScope', 'quoteId', 'expectedQuoteHash', 'acceptedTermsHash'])
  if (row.schemaVersion !== 1 || row.operation !== 'PURCHASE' || row.confirmed !== true) return invalid()
  return { schemaVersion: 1, operation: 'PURCHASE', commandKey: parseNetworkPurchaseCommandKey(row.commandKey), confirmed: true,
    expectedScope: scope(row.expectedScope), quoteId: id(row.quoteId), expectedQuoteHash: hash(row.expectedQuoteHash), acceptedTermsHash: hash(row.acceptedTermsHash) }
}
/** Session/key/confirmation are transport or recording evidence, not a new business intent. Actor/issuer bind outside this value. */
export function networkPurchaseIntent(command: NetworkPurchaseCommand) {
  return { schemaVersion: 1 as const, operation: 'PURCHASE' as const, quoteId: command.quoteId,
    expectedQuoteHash: command.expectedQuoteHash, acceptedTermsHash: command.acceptedTermsHash }
}

export interface NetworkPurchaseCurrencyPolicy {
  /** Return null for unsupported currencies. A catch-all 2-decimal resolver is not a currency allowlist. */
  recognizedScale(currency: string): number | null
}
export interface NetworkPurchaseTaxComponent {
  id: string; baseAmount: string; rateBasisPoints: number; amount: string;
  basis: { kind: 'NET_AMOUNT' } | { kind: 'POLICY_BASE'; policyHash: string; rule: string }
}
export interface NetworkPurchasePrice {
  currency: string; scale: number; listedAmount: string; netAmount: string; taxAmount: string; totalAmount: string;
  tax: { policyId: string; policyVersion: number; mode: 'EXCLUSIVE' | 'INCLUSIVE' | 'NO_TAX' | 'EXEMPT';
    jurisdiction: string; reason: string; rounding: 'HALF_UP'; components: NetworkPurchaseTaxComponent[] }
}
export type NetworkPurchasePolicyPrice = Omit<NetworkPurchasePrice, 'tax'> & { tax: Omit<NetworkPurchasePrice['tax'], 'components'> & { components: Array<Omit<NetworkPurchaseTaxComponent, 'basis'> & { basis: { kind: 'NET_AMOUNT' } | { kind: 'POLICY_BASE'; rule: string } }> } }
function price(raw: unknown, currencies: NetworkPurchaseCurrencyPolicy, mode: 'SNAPSHOT'): NetworkPurchasePrice
function price(raw: unknown, currencies: NetworkPurchaseCurrencyPolicy, mode: 'POLICY'): NetworkPurchasePolicyPrice
function price(raw: unknown, currencies: NetworkPurchaseCurrencyPolicy, mode: 'SNAPSHOT' | 'POLICY'): NetworkPurchasePrice | NetworkPurchasePolicyPrice {
  const row = object(raw, ['currency', 'scale', 'listedAmount', 'netAmount', 'taxAmount', 'totalAmount', 'tax'])
  if (typeof row.currency !== 'string' || !/^[A-Z]{3}$/u.test(row.currency)) return invalid()
  const scale = integer(row.scale, 0, 4)
  if (currencies.recognizedScale(row.currency) !== scale) return invalid()
  const listedAmount = amount(row.listedAmount), netAmount = amount(row.netAmount), taxAmount = amount(row.taxAmount), totalAmount = amount(row.totalAmount)
  const listed = scaled(listedAmount, scale), net = scaled(netAmount, scale), taxes = scaled(taxAmount, scale), total = scaled(totalAmount, scale)
  const tax = object(row.tax, ['policyId', 'policyVersion', 'mode', 'jurisdiction', 'reason', 'rounding', 'components'])
  if (!['EXCLUSIVE', 'INCLUSIVE', 'NO_TAX', 'EXEMPT'].includes(String(tax.mode)) || tax.rounding !== 'HALF_UP') return invalid()
  if (!Array.isArray(tax.components) || tax.components.length > 16) return invalid()
  const components = tax.components.map((raw): NetworkPurchaseTaxComponent | NetworkPurchasePolicyPrice['tax']['components'][number] => {
    const component = object(raw, ['id', 'baseAmount', 'rateBasisPoints', 'amount', 'basis'])
    const baseAmount = amount(component.baseAmount), componentAmount = amount(component.amount), rateBasisPoints = integer(component.rateBasisPoints, 0, 1_000_000)
    let basis: NetworkPurchaseTaxComponent['basis'] | NetworkPurchasePolicyPrice['tax']['components'][number]['basis']
    if ((component.basis as { kind?: unknown } | null)?.kind === 'NET_AMOUNT') {
      object(component.basis, ['kind'])
      if (baseAmount !== netAmount) return invalid()
      basis = { kind: 'NET_AMOUNT' }
    } else {
      const configured = object(component.basis, mode === 'SNAPSHOT' ? ['kind', 'policyHash', 'rule'] : ['kind', 'rule'])
      if (configured.kind !== 'POLICY_BASE') return invalid()
      basis = mode === 'SNAPSHOT' ? { kind: 'POLICY_BASE', policyHash: hash(configured.policyHash), rule: text(configured.rule, 1000) } : { kind: 'POLICY_BASE', rule: text(configured.rule, 1000) }
    }
    const expected = (scaled(baseAmount, scale) * BigInt(rateBasisPoints) + 5_000n) / 10_000n
    if (scaled(componentAmount, scale) !== expected) return invalid()
    return { id: id(component.id), baseAmount, rateBasisPoints, amount: componentAmount, basis }
  }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  if (new Set(components.map(component => component.id)).size !== components.length) return invalid()
  if (components.reduce((sum, component) => sum + scaled(component.amount, scale), 0n) !== taxes || net + taxes !== total) return invalid()
  if (tax.mode === 'NO_TAX' || tax.mode === 'EXEMPT') {
    if (components.length || taxes !== 0n || listed !== net) return invalid()
  } else {
    if (!components.length || listed !== (tax.mode === 'EXCLUSIVE' ? net : total)) return invalid()
  }
  return { currency: row.currency, scale, listedAmount, netAmount, taxAmount, totalAmount,
    tax: { policyId: id(tax.policyId), policyVersion: integer(tax.policyVersion), mode: tax.mode as NetworkPurchasePrice['tax']['mode'],
      jurisdiction: text(tax.jurisdiction, 100), reason: text(tax.reason, 1000), rounding: 'HALF_UP', components } }
}
/** Snapshot POLICY_BASE requires the actual policyHash; policy input forbids that server-derived field. */
export function readNetworkPurchasePrice(raw: unknown, currencies: NetworkPurchaseCurrencyPolicy): NetworkPurchasePrice { return price(raw, currencies, 'SNAPSHOT') }
export function readNetworkPurchasePolicyPrice(raw: unknown, currencies: NetworkPurchaseCurrencyPolicy): NetworkPurchasePolicyPrice { return price(raw, currencies, 'POLICY') }
export function readNetworkPurchasePolicyTerms(raw: unknown): { id: string; version: number; body: string } {
  const row = object(raw, ['id', 'version', 'body'])
  return { id: id(row.id), version: integer(row.version), body: termsBody(row.body) }
}
export type NetworkPurchaseValidity = {
  startEvent: 'PURCHASE_RECORDED' | 'PAYMENT_VERIFIED' | 'FIRST_USE';
  activationDeadline: { days: number; anchor: 'PURCHASE_RECORDED' | 'PAYMENT_VERIFIED' } | null;
  duration: { kind: 'ELAPSED_HOURS'; hours: number } | { kind: 'CALENDAR_DAYS'; days: number; timezone: string;
    endRule: 'SAME_LOCAL_TIME' | 'END_OF_LOCAL_DAY'; gap: 'SHIFT_FORWARD' | 'REJECT'; fold: 'EARLIER' | 'LATER' }
}
function validity(raw: unknown, validDays: number): NetworkPurchaseValidity {
  const row = object(raw, ['startEvent', 'activationDeadline', 'duration'])
  if (row.startEvent !== 'PURCHASE_RECORDED' && row.startEvent !== 'PAYMENT_VERIFIED' && row.startEvent !== 'FIRST_USE') return invalid()
  let activationDeadline: NetworkPurchaseValidity['activationDeadline'] = null
  if (row.activationDeadline !== null) {
    const selected = object(row.activationDeadline, ['days', 'anchor'])
    if (selected.anchor !== 'PURCHASE_RECORDED' && selected.anchor !== 'PAYMENT_VERIFIED') return invalid()
    activationDeadline = { days: integer(selected.days, 1, 3660), anchor: selected.anchor }
  }
  if (row.startEvent !== 'FIRST_USE' && activationDeadline !== null) return invalid()
  const duration = row.duration as Record<string, unknown> | null
  if (duration?.kind === 'ELAPSED_HOURS') {
    object(duration, ['kind', 'hours'])
    const hours = integer(duration.hours, 1, 3660 * 24)
    if (hours !== validDays * 24) return invalid()
    return { startEvent: row.startEvent, activationDeadline, duration: { kind: 'ELAPSED_HOURS', hours } }
  }
  const local = object(row.duration, ['kind', 'days', 'timezone', 'endRule', 'gap', 'fold'])
  if (local.kind !== 'CALENDAR_DAYS' || integer(local.days, 1, 3660) !== validDays) return invalid()
  if ((local.endRule !== 'SAME_LOCAL_TIME' && local.endRule !== 'END_OF_LOCAL_DAY')
    || (local.gap !== 'SHIFT_FORWARD' && local.gap !== 'REJECT') || (local.fold !== 'EARLIER' && local.fold !== 'LATER')) return invalid()
  const timezone = text(local.timezone, 100)
  // Explicit named zone only; reject offsets and implementation-specific timezone abbreviations.
  if (timezone !== 'UTC' && !/^[A-Za-z_]+\/[A-Za-z_+-]+(?:\/[A-Za-z_+-]+)?$/u.test(timezone)) return invalid()
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }).format(0) } catch { return invalid() }
  return { startEvent: row.startEvent, activationDeadline, duration: { kind: 'CALENDAR_DAYS', days: validDays, timezone,
    endRule: local.endRule, gap: local.gap, fold: local.fold } }
}
export interface NetworkPurchaseSnapshot {
  schemaVersion: 1; quoteId: string;
  pass: { id: string; version: number; issuerOrganizationId: string; name: string; price: string; currency: string; validDays: number; credits: number | null };
  source: { organizationId: string; linkId: string; linkVersion: number; configId: string; configVersion: number;
    scopeHash: string; catalogEvidenceHash: string; binding: NetworkPassC2Binding };
  commercialPolicy: { id: string; version: number; hash: string };
  buyer: { actorId: string; organizationId: string; customerProfileId: string; beneficiaryCustomerProfileId: string };
  terms: { id: string; version: number; hash: string; body: string };
  price: NetworkPurchasePrice;
  benefits: { credits: { kind: 'LIMITED'; count: number } | { kind: 'UNLIMITED' }; validity: NetworkPurchaseValidity };
  issuedAt: string; expiresAt: string
}
export function readNetworkPurchaseBenefits(raw: unknown, validDays: number, passCredits: number | null): NetworkPurchaseSnapshot['benefits'] {
  integer(validDays, 1, 3660)
  if (passCredits !== null) integer(passCredits, 1, 1_000_000)
  const benefits = object(raw, ['credits', 'validity'])
  let credits: NetworkPurchaseSnapshot['benefits']['credits']
  if ((benefits.credits as { kind?: unknown } | null)?.kind === 'LIMITED') {
    const selected = object(benefits.credits, ['kind', 'count']), count = integer(selected.count, 1, 1_000_000)
    if (count !== passCredits) return invalid()
    credits = { kind: 'LIMITED', count }
  } else {
    const selected = object(benefits.credits, ['kind'])
    if (selected.kind !== 'UNLIMITED' || passCredits !== null) return invalid()
    credits = { kind: 'UNLIMITED' }
  }
  return { credits, validity: validity(benefits.validity, validDays) }
}
export function readNetworkPurchaseSnapshot(raw: unknown, currencies: NetworkPurchaseCurrencyPolicy): NetworkPurchaseSnapshot {
  const row = object(raw, ['schemaVersion', 'quoteId', 'pass', 'source', 'commercialPolicy', 'buyer', 'terms', 'price', 'benefits', 'issuedAt', 'expiresAt'])
  if (row.schemaVersion !== 1) return invalid()
  const pass = object(row.pass, ['id', 'version', 'issuerOrganizationId', 'name', 'price', 'currency', 'validDays', 'credits'])
  const issuerOrganizationId = id(pass.issuerOrganizationId), passVersion = integer(pass.version), validDays = integer(pass.validDays, 1, 3660)
  const passCredits = pass.credits === null ? null : integer(pass.credits, 1, 1_000_000)
  const source = object(row.source, ['organizationId', 'linkId', 'linkVersion', 'configId', 'configVersion', 'scopeHash', 'catalogEvidenceHash', 'binding'])
  const sourceOrganizationId = id(source.organizationId), bound = binding(source.binding)
  if (bound.passVersion !== passVersion || (bound.kind === 'ISSUER_LOCAL') !== (sourceOrganizationId === issuerOrganizationId)) return invalid()
  const buyer = object(row.buyer, ['actorId', 'organizationId', 'customerProfileId', 'beneficiaryCustomerProfileId'])
  if (id(buyer.organizationId) !== issuerOrganizationId) return invalid()
  const commercialPolicy = object(row.commercialPolicy, ['id', 'version', 'hash'])
  const terms = object(row.terms, ['id', 'version', 'hash', 'body'])
  const price = readNetworkPurchasePrice(row.price, currencies)
  const policyHash = hash(commercialPolicy.hash)
  if (price.tax.components.some(component => component.basis.kind === 'POLICY_BASE' && component.basis.policyHash !== policyHash)) return invalid()
  if (price.currency !== pass.currency || price.listedAmount !== amount(pass.price)) return invalid()
  const benefits = readNetworkPurchaseBenefits(row.benefits, validDays, passCredits)
  const issuedAt = timestamp(row.issuedAt), expiresAt = timestamp(row.expiresAt)
  if (Date.parse(expiresAt) <= Date.parse(issuedAt) || Date.parse(expiresAt) - Date.parse(issuedAt) > 86_400_000) return invalid()
  return { schemaVersion: 1, quoteId: id(row.quoteId),
    pass: { id: id(pass.id), version: passVersion, issuerOrganizationId, name: text(pass.name, 300), price: amount(pass.price), currency: price.currency, validDays, credits: passCredits },
    source: { organizationId: sourceOrganizationId, linkId: id(source.linkId), linkVersion: integer(source.linkVersion), configId: id(source.configId), configVersion: integer(source.configVersion),
      scopeHash: hash(source.scopeHash), catalogEvidenceHash: hash(source.catalogEvidenceHash), binding: bound },
    commercialPolicy: { id: id(commercialPolicy.id), version: integer(commercialPolicy.version), hash: policyHash },
    buyer: { actorId: id(buyer.actorId), organizationId: issuerOrganizationId, customerProfileId: id(buyer.customerProfileId), beneficiaryCustomerProfileId: id(buyer.beneficiaryCustomerProfileId) },
    terms: { id: id(terms.id), version: integer(terms.version), hash: hash(terms.hash), body: termsBody(terms.body) },
    price, benefits, issuedAt, expiresAt }
}
/** This assertion is additional to current DB authorization, exact snapshot hash verification and atomic SQL guards. */
export function assertNetworkPurchaseAdmission(authority: NetworkPurchaseScope, command: NetworkPurchaseCommand,
  snapshot: NetworkPurchaseSnapshot, verifiedQuoteHash: string, databaseNow: string): void {
  assertNetworkPurchaseScope(authority, command.expectedScope)
  if (snapshot.pass.issuerOrganizationId !== authority.issuerOrganizationId || snapshot.buyer.actorId !== authority.actorId
    || snapshot.buyer.organizationId !== authority.issuerOrganizationId || snapshot.quoteId !== command.quoteId
    || hash(verifiedQuoteHash) !== command.expectedQuoteHash || snapshot.terms.hash !== command.acceptedTermsHash) {
    throw new NetworkPassPurchaseError('NETWORK_PURCHASE_QUOTE_CHANGED', 409)
  }
  const now = Date.parse(timestamp(databaseNow))
  if (now < Date.parse(snapshot.issuedAt) || now >= Date.parse(snapshot.expiresAt)) throw new NetworkPassPurchaseError('NETWORK_PURCHASE_QUOTE_EXPIRED', 409)
}
export interface NetworkPurchaseReceipt {
  schemaVersion: 1; commandId: string; commandKey: string; actorId: string; issuerOrganizationId: string; quoteHash: string;
  snapshot: NetworkPurchaseSnapshot; invoice: { id: string; organizationId: string; customerProfileId: string; amount: string; currency: string; status: 'PENDING' };
  checkoutSessionId: string; status: 'PENDING_PAYMENT' | 'AWAITING_ACTIVATION'; recordedAt: string; paymentVerified: false; holderActivated: false
}
export function readNetworkPurchaseReceipt(raw: unknown, currencies: NetworkPurchaseCurrencyPolicy): NetworkPurchaseReceipt {
  const row = object(raw, ['schemaVersion', 'commandId', 'commandKey', 'actorId', 'issuerOrganizationId', 'quoteHash', 'snapshot', 'invoice',
    'checkoutSessionId', 'status', 'recordedAt', 'paymentVerified', 'holderActivated'])
  if (row.schemaVersion !== 1 || row.paymentVerified !== false || row.holderActivated !== false) return invalid()
  const snapshot = readNetworkPurchaseSnapshot(row.snapshot, currencies), invoice = object(row.invoice, ['id', 'organizationId', 'customerProfileId', 'amount', 'currency', 'status'])
  const status = snapshot.price.totalAmount === '0.0000' ? 'AWAITING_ACTIVATION' : 'PENDING_PAYMENT'
  if (row.status !== status) return invalid()
  const issuerOrganizationId = id(row.issuerOrganizationId), actorId = id(row.actorId), recordedAt = timestamp(row.recordedAt)
  if (issuerOrganizationId !== snapshot.pass.issuerOrganizationId || actorId !== snapshot.buyer.actorId
    || invoice.organizationId !== issuerOrganizationId || invoice.customerProfileId !== snapshot.buyer.customerProfileId
    || invoice.amount !== snapshot.price.totalAmount || invoice.currency !== snapshot.price.currency || invoice.status !== 'PENDING'
    || recordedAt < snapshot.issuedAt || recordedAt >= snapshot.expiresAt) return invalid()
  return { schemaVersion: 1, commandId: id(row.commandId), commandKey: parseNetworkPurchaseCommandKey(row.commandKey), actorId, issuerOrganizationId,
    quoteHash: hash(row.quoteHash), snapshot, invoice: { id: id(invoice.id), organizationId: issuerOrganizationId, customerProfileId: snapshot.buyer.customerProfileId,
      amount: snapshot.price.totalAmount, currency: snapshot.price.currency, status: 'PENDING' }, checkoutSessionId: id(row.checkoutSessionId),
    status, recordedAt, paymentVerified: false, holderActivated: false }
}
/** Correlate before clearing a durable client journal; replay does not re-run new-purchase expiry admission. */
export function assertNetworkPurchaseReceiptIntent(authority: NetworkPurchaseScope, command: NetworkPurchaseCommand, receipt: NetworkPurchaseReceipt): void {
  assertNetworkPurchaseScope(authority, command.expectedScope)
  if (receipt.commandKey !== command.commandKey || receipt.actorId !== authority.actorId || receipt.issuerOrganizationId !== authority.issuerOrganizationId
    || receipt.snapshot.quoteId !== command.quoteId || receipt.quoteHash !== command.expectedQuoteHash || receipt.snapshot.terms.hash !== command.acceptedTermsHash) {
    throw new NetworkPassPurchaseError('NETWORK_PURCHASE_RESULT_CHANGED', 409)
  }
}
