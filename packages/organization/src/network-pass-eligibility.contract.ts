/**
 * Proposed C2 contract. Independent of frozen C1 terms and receipts.
 * Parsing proves shape only; the service/database must prove tenant ownership,
 * live consent, catalog eligibility and command evidence under shared locks.
 * No price, provider, payment, credit consumption or holder authority lives here.
 */
export const NETWORK_PASS_C2_SCHEMA_VERSION = 1 as const
export const NETWORK_PASS_C2_MAX_BODY_BYTES = 65_536
export const NETWORK_PASS_C2_MAX_TARGETS = 100
export const NETWORK_PASS_C2_MAX_LOCATIONS_PER_TARGET = 50

declare const entityId: unique symbol
export type NetworkPassC2Id<Kind extends string> = string & { readonly [entityId]: Kind }
export type NetworkPassId = NetworkPassC2Id<'NETWORK_PASS'>
export type NetworkPassConfigId = NetworkPassC2Id<'NETWORK_PASS_CONFIG'>
export type NetworkPassLinkId = NetworkPassC2Id<'NETWORK_PASS_LINK'>
export type NetworkPassAgreementId = NetworkPassC2Id<'NETWORK_PASS_AGREEMENT'>
export type ClassScheduleId = NetworkPassC2Id<'CLASS_SCHEDULE'>
export type AppointmentServiceProfileId = NetworkPassC2Id<'APPOINTMENT_SERVICE_PROFILE'>
export type NetworkPassOfferingId = NetworkPassC2Id<'OFFERING'>
export type NetworkPassLocationId = NetworkPassC2Id<'LOCATION'>

export class NetworkPassC2Error extends Error {
  readonly code: string
  readonly status: number
  constructor(code = 'NETWORK_PASS_C2_INPUT_INVALID', status = 400, message = 'Thông tin phạm vi thẻ liên studio chưa hợp lệ.') {
    super(message)
    this.name = 'NetworkPassC2Error'
    this.code = code
    this.status = status
  }
}
const invalid = (): never => { throw new NetworkPassC2Error() }
const ordinal = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0
const bytes = (value: string) => new TextEncoder().encode(value).byteLength
function object(raw: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid()
  if (Object.getPrototypeOf(raw) !== Object.prototype && Object.getPrototypeOf(raw) !== null) return invalid()
  if (Reflect.ownKeys(raw).some(key => typeof key !== 'string' || !keys.includes(key))) return invalid()
  return raw as Record<string, unknown>
}
function exactKeys(raw: Record<string, unknown>, required: readonly string[]) {
  if (required.some(key => !Object.hasOwn(raw, key))) return invalid()
}
function id<Kind extends string>(raw: unknown): NetworkPassC2Id<Kind> {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(raw)) return invalid()
  return raw as NetworkPassC2Id<Kind>
}
function positive(raw: unknown, minimum = 1, maximum = 2_147_483_647): number {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < minimum || raw > maximum) return invalid()
  return raw
}
function digest(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[a-f0-9]{64}$/.test(raw)) return invalid()
  return raw
}
function nullableDigest(raw: unknown): string | null { return raw === null ? null : digest(raw) }
function reason(raw: unknown): string {
  if (typeof raw !== 'string') return invalid()
  const value = raw.trim()
  if ([...value].length < 5 || bytes(value) > 1_000) return invalid()
  return value
}
function label(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim() || bytes(raw) > 800) return invalid()
  return raw
}
export function parseNetworkPassC2CommandKey(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(raw)) return invalid()
  return raw
}
export function parseNetworkPassShareToken(raw: unknown): string {
  // Canonical unpadded base64url encoding of exactly 32 bytes. Last sextet has two zero bits.
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(raw)) return invalid()
  return raw
}

export interface NetworkPassC2Authority { organizationId: string; actorId: string; sessionId: string }
export interface NetworkPassC2ExpectedScope { organizationId: string; actorId: string; sessionId: string }
export type NetworkPassC2Binding =
  | { kind: 'ISSUER_LOCAL'; passVersion: number }
  | { kind: 'PARTNER'; passVersion: number; agreementId: NetworkPassAgreementId; agreementVersion: number; termsHash: string }

export function readNetworkPassC2Binding(raw: unknown): NetworkPassC2Binding {
  const row = object(raw, ['kind', 'passVersion', 'agreementId', 'agreementVersion', 'termsHash'])
  if (row.kind === 'ISSUER_LOCAL') {
    object(raw, ['kind', 'passVersion']); exactKeys(row, ['kind', 'passVersion'])
    return { kind: 'ISSUER_LOCAL', passVersion: positive(row.passVersion) }
  }
  if (row.kind !== 'PARTNER') return invalid()
  exactKeys(row, ['kind', 'passVersion', 'agreementId', 'agreementVersion', 'termsHash'])
  return { kind: 'PARTNER', passVersion: positive(row.passVersion), agreementId: id<'NETWORK_PASS_AGREEMENT'>(row.agreementId),
    agreementVersion: positive(row.agreementVersion), termsHash: digest(row.termsHash) }
}
function expectedScope(raw: unknown): NetworkPassC2ExpectedScope {
  const row = object(raw, ['organizationId', 'actorId', 'sessionId'])
  exactKeys(row, ['organizationId', 'actorId', 'sessionId'])
  return { organizationId: id(row.organizationId), actorId: id(row.actorId), sessionId: id(row.sessionId) }
}
/** expectedScope is an assertion against signed authority, never an authority source. */
export function assertNetworkPassC2ExpectedScope(authority: NetworkPassC2Authority, scope: NetworkPassC2ExpectedScope): void {
  if (authority.organizationId !== scope.organizationId || authority.actorId !== scope.actorId || authority.sessionId !== scope.sessionId) {
    throw new NetworkPassC2Error('NETWORK_PASS_C2_CONTEXT_CHANGED', 409, 'Studio hoặc phiên đăng nhập đã thay đổi. Vui lòng tải lại.')
  }
}

export type NetworkPassLocalVenueScope = { mode: 'LOCATIONS'; locationIds: NetworkPassLocationId[] }
export type NetworkPassClassVenueScope = NetworkPassLocalVenueScope | { mode: 'ONLINE' }
export type NetworkPassEligibilityTarget =
  | { kind: 'CLASS_SCHEDULE'; classScheduleId: ClassScheduleId; venueScope: NetworkPassClassVenueScope }
  | { kind: 'APPOINTMENT_SERVICE'; serviceProfileId: AppointmentServiceProfileId; offeringId: NetworkPassOfferingId; venueScope: NetworkPassLocalVenueScope }

function venue(raw: unknown, allowOnline: boolean): NetworkPassClassVenueScope {
  const row = object(raw, ['mode', 'locationIds'])
  if (row.mode === 'ONLINE') {
    object(raw, ['mode']); exactKeys(row, ['mode'])
    if (!allowOnline) return invalid()
    return { mode: 'ONLINE' }
  }
  if (row.mode !== 'LOCATIONS') return invalid()
  exactKeys(row, ['mode', 'locationIds'])
  if (!Array.isArray(row.locationIds) || row.locationIds.length < 1 || row.locationIds.length > NETWORK_PASS_C2_MAX_LOCATIONS_PER_TARGET) return invalid()
  const locationIds = row.locationIds.map(value => id<'LOCATION'>(value)).sort(ordinal)
  if (new Set(locationIds).size !== locationIds.length) return invalid()
  return { mode: 'LOCATIONS', locationIds }
}
export function canonicalNetworkPassEligibilityTargets(raw: unknown): NetworkPassEligibilityTarget[] {
  if (!Array.isArray(raw) || raw.length > NETWORK_PASS_C2_MAX_TARGETS) return invalid()
  const targets = raw.map((value): NetworkPassEligibilityTarget => {
    const row = object(value, ['kind', 'classScheduleId', 'serviceProfileId', 'offeringId', 'venueScope'])
    if (row.kind === 'CLASS_SCHEDULE') {
      object(value, ['kind', 'classScheduleId', 'venueScope']); exactKeys(row, ['kind', 'classScheduleId', 'venueScope'])
      return { kind: 'CLASS_SCHEDULE', classScheduleId: id<'CLASS_SCHEDULE'>(row.classScheduleId), venueScope: venue(row.venueScope, true) }
    }
    if (row.kind !== 'APPOINTMENT_SERVICE') return invalid()
    object(value, ['kind', 'serviceProfileId', 'offeringId', 'venueScope']); exactKeys(row, ['kind', 'serviceProfileId', 'offeringId', 'venueScope'])
    const local = venue(row.venueScope, false)
    if (local.mode !== 'LOCATIONS') return invalid()
    return { kind: 'APPOINTMENT_SERVICE', serviceProfileId: id<'APPOINTMENT_SERVICE_PROFILE'>(row.serviceProfileId),
      offeringId: id<'OFFERING'>(row.offeringId), venueScope: local }
  })
  const key = (target: NetworkPassEligibilityTarget) => target.kind + ':' + (target.kind === 'CLASS_SCHEDULE' ? target.classScheduleId : target.serviceProfileId)
  targets.sort((a, b) => ordinal(key(a), key(b)))
  if (new Set(targets.map(key)).size !== targets.length) return invalid()
  const offerings = targets.flatMap(target => target.kind === 'APPOINTMENT_SERVICE' ? [target.offeringId] : [])
  if (new Set(offerings).size !== offerings.length) return invalid()
  return targets
}

interface Envelope {
  schemaVersion: 1
  commandKey: string
  confirmed: true
  expectedScope: NetworkPassC2ExpectedScope
  expectedBinding: NetworkPassC2Binding
}
export interface NetworkPassSaveConfigCommand extends Envelope {
  operation: 'SAVE_CONFIG'; expectedConfigVersion: number; expectedConfigHash: string | null;
  scopeHash: string; catalogEvidenceHash: string; targets: NetworkPassEligibilityTarget[]
}
export interface NetworkPassRevokeConfigCommand extends Envelope {
  operation: 'REVOKE_CONFIG'; expectedConfigVersion: number; expectedConfigHash: string; reason: string
}
export interface NetworkPassPublishLinkCommand extends Envelope {
  operation: 'PUBLISH_LINK'; configVersion: number; scopeHash: string; expectedLinkVersion: number
}
export interface NetworkPassRevokeLinkCommand extends Envelope {
  operation: 'REVOKE_LINK'; linkId: NetworkPassLinkId; expectedLinkVersion: number; reason: string
}
export type NetworkPassC2Command = NetworkPassSaveConfigCommand | NetworkPassRevokeConfigCommand | NetworkPassPublishLinkCommand | NetworkPassRevokeLinkCommand
const envelopeKeys = ['schemaVersion', 'operation', 'commandKey', 'confirmed', 'expectedScope', 'expectedBinding'] as const
function envelope(row: Record<string, unknown>): Envelope {
  exactKeys(row, envelopeKeys)
  if (row.schemaVersion !== 1 || row.confirmed !== true) return invalid()
  return { schemaVersion: 1, commandKey: parseNetworkPassC2CommandKey(row.commandKey), confirmed: true,
    expectedScope: expectedScope(row.expectedScope), expectedBinding: readNetworkPassC2Binding(row.expectedBinding) }
}
function boundedObject(raw: unknown): void {
  let serialized: string | undefined
  try { serialized = JSON.stringify(raw) } catch { return invalid() }
  if (typeof serialized !== 'string' || bytes(serialized) > NETWORK_PASS_C2_MAX_BODY_BYTES) return invalid()
}
export function parseNetworkPassC2Command(raw: unknown): NetworkPassC2Command {
  boundedObject(raw)
  const initial = object(raw, [...envelopeKeys, 'expectedConfigVersion', 'expectedConfigHash', 'scopeHash', 'catalogEvidenceHash', 'targets', 'configVersion', 'expectedLinkVersion', 'linkId', 'reason'])
  const base = envelope(initial)
  if (initial.operation === 'SAVE_CONFIG') {
    const keys = [...envelopeKeys, 'expectedConfigVersion', 'expectedConfigHash', 'scopeHash', 'catalogEvidenceHash', 'targets']
    const row = object(raw, keys); exactKeys(row, keys)
    const expectedConfigVersion = positive(row.expectedConfigVersion, 0, 2_147_483_646), expectedConfigHash = nullableDigest(row.expectedConfigHash)
    if ((expectedConfigVersion === 0) !== (expectedConfigHash === null)) return invalid()
    return { ...base, operation: 'SAVE_CONFIG', expectedConfigVersion, expectedConfigHash,
      scopeHash: digest(row.scopeHash), catalogEvidenceHash: digest(row.catalogEvidenceHash), targets: canonicalNetworkPassEligibilityTargets(row.targets) }
  }
  if (initial.operation === 'REVOKE_CONFIG') {
    const keys = [...envelopeKeys, 'expectedConfigVersion', 'expectedConfigHash', 'reason']
    const row = object(raw, keys); exactKeys(row, keys)
    return { ...base, operation: 'REVOKE_CONFIG', expectedConfigVersion: positive(row.expectedConfigVersion),
      expectedConfigHash: digest(row.expectedConfigHash), reason: reason(row.reason) }
  }
  if (initial.operation === 'PUBLISH_LINK') {
    const keys = [...envelopeKeys, 'configVersion', 'scopeHash', 'expectedLinkVersion']
    const row = object(raw, keys); exactKeys(row, keys)
    return { ...base, operation: 'PUBLISH_LINK', configVersion: positive(row.configVersion), scopeHash: digest(row.scopeHash),
      expectedLinkVersion: positive(row.expectedLinkVersion, 0, 2_147_483_646) }
  }
  if (initial.operation === 'REVOKE_LINK') {
    const keys = [...envelopeKeys, 'linkId', 'expectedLinkVersion', 'reason']
    const row = object(raw, keys); exactKeys(row, keys)
    return { ...base, operation: 'REVOKE_LINK', linkId: id<'NETWORK_PASS_LINK'>(row.linkId),
      expectedLinkVersion: positive(row.expectedLinkVersion), reason: reason(row.reason) }
  }
  return invalid()
}
/** HTTP adapters must read a capped stream before calling this; Content-Length alone is insufficient. */
export function parseNetworkPassC2CommandJson(body: string): NetworkPassC2Command {
  if (typeof body !== 'string' || bytes(body) > NETWORK_PASS_C2_MAX_BODY_BYTES) return invalid()
  let raw: unknown
  try { raw = JSON.parse(body) } catch { return invalid() }
  return parseNetworkPassC2Command(raw)
}

/** Capped single-consumption body reader; never trusts Content-Length or clones a stream. */
export async function readNetworkPassC2Body(request: Pick<Request, 'body' | 'headers'>): Promise<unknown> {
  const contentType = request.headers.get('content-type') ?? ''
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.test(contentType)) {
    throw new NetworkPassC2Error('NETWORK_PASS_C2_CONTENT_TYPE_REQUIRED', 415, 'Yêu cầu phải dùng nội dung JSON UTF-8.')
  }
  if (!request.body) return invalid()
  const reader = request.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true })
  let count = 0, body = '', finished = false
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) { finished = true; break }
      count += next.value.byteLength
      if (count > NETWORK_PASS_C2_MAX_BODY_BYTES) {
        await reader.cancel().catch(() => undefined)
        throw new NetworkPassC2Error('NETWORK_PASS_C2_BODY_TOO_LARGE', 413, 'Nội dung yêu cầu vượt giới hạn cho phép.')
      }
      body += decoder.decode(next.value, { stream: true })
    }
    body += decoder.decode()
    try { return JSON.parse(body) as unknown } catch { return invalid() }
  } catch (error: unknown) {
    if (error instanceof NetworkPassC2Error) throw error
    return invalid()
  } finally {
    if (!finished) await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

export interface NetworkPassC2PreviewRequest {
  schemaVersion: 1; expectedScope: NetworkPassC2ExpectedScope; expectedBinding: NetworkPassC2Binding;
  expectedConfigVersion: number; expectedConfigHash: string | null; targets: NetworkPassEligibilityTarget[]
}
export function parseNetworkPassC2PreviewRequest(raw: unknown): NetworkPassC2PreviewRequest {
  boundedObject(raw)
  const keys = ['schemaVersion', 'expectedScope', 'expectedBinding', 'expectedConfigVersion', 'expectedConfigHash', 'targets']
  const row = object(raw, keys); exactKeys(row, keys)
  if (row.schemaVersion !== 1) return invalid()
  const expectedConfigVersion = positive(row.expectedConfigVersion, 0, 2_147_483_646), expectedConfigHash = nullableDigest(row.expectedConfigHash)
  if ((expectedConfigVersion === 0) !== (expectedConfigHash === null)) return invalid()
  return { schemaVersion: 1, expectedScope: expectedScope(row.expectedScope), expectedBinding: readNetworkPassC2Binding(row.expectedBinding),
    expectedConfigVersion, expectedConfigHash, targets: canonicalNetworkPassEligibilityTargets(row.targets) }
}

/** Business intent excludes session scope; every request still asserts the fresh expectedScope. */
export function networkPassC2BusinessIntent(passId: string, command: NetworkPassC2Command) {
  const parsed = parseNetworkPassC2Command(command)
  const { commandKey: _key, expectedScope: _scope, confirmed: _confirmed, ...business } = parsed
  return { ...business, passId: id<'NETWORK_PASS'>(passId) }
}
export type NetworkPassC2BusinessIntent = ReturnType<typeof networkPassC2BusinessIntent>
export function readNetworkPassC2BusinessIntent(raw: unknown): NetworkPassC2BusinessIntent {
  const row = object(raw, ['schemaVersion', 'operation', 'passId', 'expectedBinding', 'expectedConfigVersion', 'expectedConfigHash',
    'scopeHash', 'catalogEvidenceHash', 'targets', 'configVersion', 'expectedLinkVersion', 'linkId', 'reason'])
  exactKeys(row, ['schemaVersion', 'operation', 'passId', 'expectedBinding'])
  const { passId, ...business } = row
  const command = parseNetworkPassC2Command({ ...business, commandKey: '00000000-0000-4000-8000-000000000000', confirmed: true,
    expectedScope: { organizationId: 'scope', actorId: 'scope', sessionId: 'scope' } })
  const result = networkPassC2BusinessIntent(id<'NETWORK_PASS'>(passId), command)
  if (networkPassC2CanonicalJson(result) !== networkPassC2CanonicalJson(raw)) return invalid()
  return result
}

/** Stable local comparison/journal encoding only. PostgreSQL jsonb::text remains the hash authority. */
export function networkPassC2CanonicalJson(raw: unknown): string {
  const canonical = (value: unknown): unknown => {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
    if (typeof value === 'number' && Number.isSafeInteger(value)) return value
    if (Array.isArray(value)) return value.map(canonical)
    const row = object(value, Object.keys(value && typeof value === 'object' ? value : {}))
    return Object.fromEntries(Object.keys(row).sort(ordinal).map(key => [key, canonical(row[key])]))
  }
  return JSON.stringify(canonical(raw))
}

export interface NetworkPassEligibilitySnapshot {
  schemaVersion: 1; configVersion: number; passId: NetworkPassId; passVersion: number;
  issuerOrganizationId: string; serviceOrganizationId: string; binding: NetworkPassC2Binding;
  targets: NetworkPassEligibilityTarget[]
}
/** No labels or actor data. Hash this exact structure using the database's jsonb SHA-256 authority. */
export function readNetworkPassEligibilitySnapshot(raw: unknown): NetworkPassEligibilitySnapshot {
  const keys = ['schemaVersion', 'configVersion', 'passId', 'passVersion', 'issuerOrganizationId', 'serviceOrganizationId', 'binding', 'targets']
  const row = object(raw, keys); exactKeys(row, keys)
  if (row.schemaVersion !== 1) return invalid()
  const issuerOrganizationId = id(row.issuerOrganizationId), serviceOrganizationId = id(row.serviceOrganizationId)
  const binding = readNetworkPassC2Binding(row.binding), passVersion = positive(row.passVersion)
  if (binding.passVersion !== passVersion || ((issuerOrganizationId === serviceOrganizationId) !== (binding.kind === 'ISSUER_LOCAL'))) return invalid()
  const targets = canonicalNetworkPassEligibilityTargets(row.targets)
  if (networkPassC2CanonicalJson(targets) !== networkPassC2CanonicalJson(row.targets)) return invalid()
  return { schemaVersion: 1, configVersion: positive(row.configVersion), passId: id<'NETWORK_PASS'>(row.passId), passVersion,
    issuerOrganizationId, serviceOrganizationId, binding, targets }
}
export interface NetworkPassEligibilityPreview {
  snapshot: NetworkPassEligibilitySnapshot; scopeHash: string; catalogEvidenceHash: string; publishable: boolean; checkoutAvailable: false
}
export interface NetworkPassEligibilityConfigView {
  id: NetworkPassConfigId; version: number; status: 'CONFIRMED' | 'REVOKED'; scopeHash: string; catalogEvidenceHash: string;
  snapshot: NetworkPassEligibilitySnapshot; checkoutAvailable: false
}
export interface NetworkPassShareLinkView {
  id: NetworkPassLinkId; version: number; status: 'PUBLISHED' | 'REVOKED'; visibility: 'UNLISTED';
  configId: NetworkPassConfigId; configVersion: number; scopeHash: string; binding: NetworkPassC2Binding; checkoutAvailable: false
}

export type NetworkPassC2Operation = NetworkPassC2Command['operation']
interface ReceiptBase {
  schemaVersion: 1; commandId: string; commandKey: string; intentHash: string; organizationId: string; actorId: string;
  passId: NetworkPassId; issuerOrganizationId: string; serviceOrganizationId: string;
  binding: NetworkPassC2Binding; checkoutAvailable: false
}
export type NetworkPassC2Receipt =
  | (ReceiptBase & { operation: 'SAVE_CONFIG' | 'REVOKE_CONFIG'; config: NetworkPassEligibilityConfigView })
  | (ReceiptBase & { operation: 'PUBLISH_LINK' | 'REVOKE_LINK'; link: NetworkPassShareLinkView })
/** Decrypted token exists only in authorized delivery responses, never stored in receipt/result/audit/outbox. */
export interface NetworkPassC2CommandView {
  receipt: NetworkPassC2Receipt; intent: NetworkPassC2BusinessIntent; replayed: boolean; delivery: { sharePath: string } | null
}
export interface NetworkPassShareLinkDelivery { sharePath: string }
export type NetworkPassC2CommandRecovery = { state: 'UNKNOWN'; commandKey: string } | { state: 'RECORDED'; command: NetworkPassC2CommandView }

/** Only the acting host's local authoring catalog. Never return this through the public resolver. */
export interface NetworkPassClassCatalogItem {
  id: ClassScheduleId; name: string; classType: 'CLASS' | 'WORKSHOP' | 'PRIVATE_CLASS' | 'COURSE' | 'SEMESTER';
  isPrivate: boolean; deliveryMode: 'IN_PERSON' | 'ONLINE'; locationId: NetworkPassLocationId | null; locationName: string | null
}
export interface NetworkPassServiceCatalogItem {
  serviceProfileId: AppointmentServiceProfileId; offeringId: NetworkPassOfferingId; name: string;
  serviceVersion: number; offeringVersion: number; isAllLocations: boolean
}
export interface NetworkPassLocationCatalogItem { id: NetworkPassLocationId; name: string }
export type NetworkPassC2CatalogKind = 'CLASS_SCHEDULE' | 'APPOINTMENT_SERVICE' | 'LOCATION'
export interface NetworkPassC2CatalogQuery {
  kind: NetworkPassC2CatalogKind; search: string; after: string | null; limit: number; serviceProfileId?: AppointmentServiceProfileId
}
interface CatalogPageBase {
  schemaVersion: 1; passId: NetworkPassId; serviceOrganizationId: string; scope: NetworkPassC2ExpectedScope;
  binding: NetworkPassC2Binding; nextAfter: string | null
}
export type NetworkPassC2CatalogPage =
  | (CatalogPageBase & { kind: 'CLASS_SCHEDULE'; items: NetworkPassClassCatalogItem[] })
  | (CatalogPageBase & { kind: 'APPOINTMENT_SERVICE'; items: NetworkPassServiceCatalogItem[] })
  | (CatalogPageBase & { kind: 'LOCATION'; items: NetworkPassLocationCatalogItem[] })
export interface NetworkPassEligibilityWorkspace {
  schemaVersion: 1; passId: NetworkPassId; issuerOrganizationId: string; serviceOrganizationId: string;
  scope: NetworkPassC2ExpectedScope; binding: NetworkPassC2Binding;
  config: NetworkPassEligibilityConfigView | null; links: NetworkPassShareLinkView[];
  nextLinkBeforeVersion: number | null; targetLabels: NetworkPassC2TargetLabel[]; checkoutAvailable: false
  locationLabels?: NetworkPassC2LocationLabel[]
}
/** Own-host administrative presentation only. Labels never enter scope/intent hashes or public output. */
export interface NetworkPassC2TargetLabel { kind: NetworkPassEligibilityTarget['kind']; id: string; name: string | null; available: boolean }
export interface NetworkPassC2LocationLabel { id: NetworkPassLocationId; name: string | null; available: boolean }
export type NetworkPassPublicShareView =
  | { available: false; checkoutAvailable: false }
  | { available: true; checkoutAvailable: false; visibility: 'UNLISTED';
      pass: { id: NetworkPassId; name: string }; seller: { organizationId: string; name: string } }
export function readNetworkPassPublicShareView(raw: unknown): NetworkPassPublicShareView {
  const row = object(raw, ['available', 'checkoutAvailable', 'visibility', 'pass', 'seller'])
  if (row.checkoutAvailable !== false) return invalid()
  if (row.available === false) {
    object(raw, ['available', 'checkoutAvailable']); exactKeys(row, ['available', 'checkoutAvailable'])
    return { available: false, checkoutAvailable: false }
  }
  exactKeys(row, ['available', 'checkoutAvailable', 'visibility', 'pass', 'seller'])
  if (row.available !== true || row.visibility !== 'UNLISTED') return invalid()
  const pass = object(row.pass, ['id', 'name']), seller = object(row.seller, ['organizationId', 'name'])
  exactKeys(pass, ['id', 'name']); exactKeys(seller, ['organizationId', 'name'])
  return { available: true, checkoutAvailable: false, visibility: 'UNLISTED',
    pass: { id: id<'NETWORK_PASS'>(pass.id), name: label(pass.name) }, seller: { organizationId: id(seller.organizationId), name: label(seller.name) } }
}

/** Port only. Implementations must derive issuer/service/source, validate all local catalog rows and persist evidence. */
export interface NetworkPassEligibilityServicePort {
  workspace(authority: NetworkPassC2Authority, passId: string, linksBeforeVersion?: number): Promise<NetworkPassEligibilityWorkspace>
  catalogPage(authority: NetworkPassC2Authority, passId: string, rawQuery: unknown): Promise<NetworkPassC2CatalogPage>
  preview(authority: NetworkPassC2Authority, passId: string, raw: unknown): Promise<NetworkPassEligibilityPreview>
  execute(authority: NetworkPassC2Authority, passId: string, raw: unknown): Promise<NetworkPassC2CommandView>
  commandStatus(authority: NetworkPassC2Authority, passId: string, commandKey: string): Promise<NetworkPassC2CommandRecovery>
  linkDelivery(authority: NetworkPassC2Authority, passId: string, linkId: string): Promise<NetworkPassShareLinkDelivery>
  resolvePublicLink(token: string): Promise<NetworkPassPublicShareView>
}
export function readNetworkPassShareLinkDelivery(raw: unknown): NetworkPassShareLinkDelivery {
  const row = object(raw, ['sharePath']); exactKeys(row, ['sharePath'])
  if (typeof row.sharePath !== 'string' || !row.sharePath.startsWith(sharePrefix)) return invalid()
  return { sharePath: sharePrefix + parseNetworkPassShareToken(row.sharePath.slice(sharePrefix.length)) }
}

export function parseNetworkPassC2CatalogQuery(raw: unknown): NetworkPassC2CatalogQuery {
  const row = object(raw, ['kind', 'search', 'after', 'limit', 'serviceProfileId'])
  if (row.kind !== 'CLASS_SCHEDULE' && row.kind !== 'APPOINTMENT_SERVICE' && row.kind !== 'LOCATION') return invalid()
  const search = row.search === undefined ? '' : row.search
  if (typeof search !== 'string' || [...search].length > 100 || bytes(search) > 400) return invalid()
  const rawLimit = row.limit === undefined ? 50 : row.limit
  const limit = typeof rawLimit === 'string' && /^[1-9]\d{0,2}$/.test(rawLimit) ? Number(rawLimit) : rawLimit
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100) return invalid()
  const after = row.after === undefined || row.after === null ? null : id(row.after)
  if (row.serviceProfileId !== undefined && row.kind !== 'LOCATION') return invalid()
  return { kind: row.kind, search, after, limit,
    ...(row.serviceProfileId === undefined ? {} : { serviceProfileId: id<'APPOINTMENT_SERVICE_PROFILE'>(row.serviceProfileId) }) }
}
export function readNetworkPassEligibilityPreview(raw: unknown): NetworkPassEligibilityPreview {
  const keys = ['snapshot', 'scopeHash', 'catalogEvidenceHash', 'publishable', 'checkoutAvailable']
  const row = object(raw, keys); exactKeys(row, keys)
  const snapshot = readNetworkPassEligibilitySnapshot(row.snapshot)
  if (row.checkoutAvailable !== false || typeof row.publishable !== 'boolean' || (row.publishable && !snapshot.targets.length)) return invalid()
  return { snapshot, scopeHash: digest(row.scopeHash), catalogEvidenceHash: digest(row.catalogEvidenceHash),
    publishable: row.publishable, checkoutAvailable: false }
}
export function readNetworkPassEligibilityConfig(raw: unknown): NetworkPassEligibilityConfigView {
  const keys = ['id', 'version', 'status', 'scopeHash', 'catalogEvidenceHash', 'snapshot', 'checkoutAvailable']
  const row = object(raw, keys); exactKeys(row, keys)
  const snapshot = readNetworkPassEligibilitySnapshot(row.snapshot), version = positive(row.version)
  if (row.checkoutAvailable !== false || (row.status !== 'CONFIRMED' && row.status !== 'REVOKED') || version !== snapshot.configVersion) return invalid()
  return { id: id<'NETWORK_PASS_CONFIG'>(row.id), version, status: row.status, scopeHash: digest(row.scopeHash),
    catalogEvidenceHash: digest(row.catalogEvidenceHash), snapshot, checkoutAvailable: false }
}
export function readNetworkPassShareLink(raw: unknown): NetworkPassShareLinkView {
  const keys = ['id', 'version', 'status', 'visibility', 'configId', 'configVersion', 'scopeHash', 'binding', 'checkoutAvailable']
  const row = object(raw, keys); exactKeys(row, keys)
  if (row.checkoutAvailable !== false || row.visibility !== 'UNLISTED' || (row.status !== 'PUBLISHED' && row.status !== 'REVOKED')) return invalid()
  return { id: id<'NETWORK_PASS_LINK'>(row.id), version: positive(row.version), status: row.status, visibility: 'UNLISTED',
    configId: id<'NETWORK_PASS_CONFIG'>(row.configId), configVersion: positive(row.configVersion), scopeHash: digest(row.scopeHash),
    binding: readNetworkPassC2Binding(row.binding), checkoutAvailable: false }
}
export function readNetworkPassC2Receipt(raw: unknown): NetworkPassC2Receipt {
  const baseKeys = ['schemaVersion', 'commandId', 'commandKey', 'intentHash', 'organizationId', 'actorId', 'passId',
    'issuerOrganizationId', 'serviceOrganizationId', 'binding', 'checkoutAvailable', 'operation']
  const row = object(raw, [...baseKeys, 'config', 'link']); exactKeys(row, baseKeys)
  if (row.schemaVersion !== 1 || row.checkoutAvailable !== false) return invalid()
  const organizationId = id(row.organizationId), serviceOrganizationId = id(row.serviceOrganizationId), issuerOrganizationId = id(row.issuerOrganizationId)
  const binding = readNetworkPassC2Binding(row.binding)
  if (organizationId !== serviceOrganizationId || ((issuerOrganizationId === serviceOrganizationId) !== (binding.kind === 'ISSUER_LOCAL'))) return invalid()
  const base: ReceiptBase = { schemaVersion: 1, commandId: parseNetworkPassC2CommandKey(row.commandId), commandKey: parseNetworkPassC2CommandKey(row.commandKey),
    intentHash: digest(row.intentHash), organizationId, actorId: id(row.actorId), passId: id<'NETWORK_PASS'>(row.passId),
    issuerOrganizationId, serviceOrganizationId, binding, checkoutAvailable: false }
  if (row.operation === 'SAVE_CONFIG' || row.operation === 'REVOKE_CONFIG') {
    object(raw, [...baseKeys, 'config']); exactKeys(row, ['config'])
    const config = readNetworkPassEligibilityConfig(row.config), snapshot = config.snapshot
    if (snapshot.passId !== base.passId || snapshot.issuerOrganizationId !== issuerOrganizationId || snapshot.serviceOrganizationId !== serviceOrganizationId
      || networkPassC2CanonicalJson(snapshot.binding) !== networkPassC2CanonicalJson(binding)
      || config.status !== (row.operation === 'SAVE_CONFIG' ? 'CONFIRMED' : 'REVOKED')) return invalid()
    return { ...base, operation: row.operation, config }
  }
  if (row.operation !== 'PUBLISH_LINK' && row.operation !== 'REVOKE_LINK') return invalid()
  object(raw, [...baseKeys, 'link']); exactKeys(row, ['link'])
  const link = readNetworkPassShareLink(row.link)
  if (link.status !== (row.operation === 'PUBLISH_LINK' ? 'PUBLISHED' : 'REVOKED')
    || networkPassC2CanonicalJson(link.binding) !== networkPassC2CanonicalJson(binding)) return invalid()
  return { ...base, operation: row.operation, link }
}
const sharePrefix = '/network-passes/share/'
export function readNetworkPassC2CommandView(raw: unknown): NetworkPassC2CommandView {
  const row = object(raw, ['receipt', 'intent', 'replayed', 'delivery']); exactKeys(row, ['receipt', 'intent', 'replayed', 'delivery'])
  const receipt = readNetworkPassC2Receipt(row.receipt)
  const intent = readNetworkPassC2BusinessIntent(row.intent)
  assertNetworkPassC2ReceiptIntent(receipt, intent)
  if (typeof row.replayed !== 'boolean') return invalid()
  if (row.delivery === null) {
    if (receipt.operation === 'PUBLISH_LINK') return invalid()
    return { receipt, intent, replayed: row.replayed, delivery: null }
  }
  const delivery = object(row.delivery, ['sharePath']); exactKeys(delivery, ['sharePath'])
  if (receipt.operation !== 'PUBLISH_LINK' || typeof delivery.sharePath !== 'string' || !delivery.sharePath.startsWith(sharePrefix)) return invalid()
  const token = parseNetworkPassShareToken(delivery.sharePath.slice(sharePrefix.length))
  return { receipt, intent, replayed: row.replayed, delivery: { sharePath: sharePrefix + token } }
}
export function readNetworkPassC2CommandRecovery(raw: unknown): NetworkPassC2CommandRecovery {
  const row = object(raw, ['state', 'commandKey', 'command'])
  if (row.state === 'UNKNOWN') {
    object(raw, ['state', 'commandKey']); exactKeys(row, ['state', 'commandKey'])
    return { state: 'UNKNOWN', commandKey: parseNetworkPassC2CommandKey(row.commandKey) }
  }
  if (row.state !== 'RECORDED') return invalid()
  object(raw, ['state', 'command']); exactKeys(row, ['state', 'command'])
  return { state: 'RECORDED', command: readNetworkPassC2CommandView(row.command) }
}
export interface NetworkPassC2EncryptedDelivery { version: 1; keyId: string; iv: string; ciphertext: string; tag: string }
export interface NetworkPassC2CommandResult { result: NetworkPassC2Receipt; intent: NetworkPassC2BusinessIntent; encryptedToken: NetworkPassC2EncryptedDelivery | null; replayed: boolean }
/** Shape validation only; the injected AES-GCM vault must authenticate/decrypt with the exact receipt AAD. */
export function readNetworkPassC2CommandResult(raw: unknown): NetworkPassC2CommandResult {
  const row = object(raw, ['result', 'intent', 'encryptedToken', 'replayed']); exactKeys(row, ['result', 'intent', 'encryptedToken', 'replayed'])
  const result = readNetworkPassC2Receipt(row.result)
  const intent = readNetworkPassC2BusinessIntent(row.intent)
  assertNetworkPassC2ReceiptIntent(result, intent)
  if (typeof row.replayed !== 'boolean') return invalid()
  if (row.encryptedToken === null) {
    if (result.operation === 'PUBLISH_LINK') return invalid()
    return { result, intent, encryptedToken: null, replayed: row.replayed }
  }
  if (result.operation !== 'PUBLISH_LINK') return invalid()
  const keys = ['version', 'keyId', 'iv', 'ciphertext', 'tag'], value = object(row.encryptedToken, keys); exactKeys(value, keys)
  if (value.version !== 1 || typeof value.keyId !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(value.keyId)
    || typeof value.iv !== 'string' || !/^[A-Za-z0-9_-]{16}$/.test(value.iv)
    || typeof value.ciphertext !== 'string' || !/^[A-Za-z0-9_-]{57}[AQgw]$/.test(value.ciphertext)
    || typeof value.tag !== 'string' || !/^[A-Za-z0-9_-]{21}[AQgw]$/.test(value.tag)) return invalid()
  return { result, intent, encryptedToken: { version: 1, keyId: value.keyId, iv: value.iv, ciphertext: value.ciphertext, tag: value.tag }, replayed: row.replayed }
}

/** Structural binding complements the database's authoritative hash(intent) comparison. */
export function assertNetworkPassC2ReceiptIntent(receipt: NetworkPassC2Receipt, intent: NetworkPassC2BusinessIntent): void {
  if (intent.operation !== receipt.operation || intent.passId !== receipt.passId
    || networkPassC2CanonicalJson(intent.expectedBinding) !== networkPassC2CanonicalJson(receipt.binding)) return invalid()
  if (intent.operation === 'SAVE_CONFIG' && receipt.operation === 'SAVE_CONFIG') {
    if (receipt.config.version !== intent.expectedConfigVersion + 1 || receipt.config.scopeHash !== intent.scopeHash
      || receipt.config.catalogEvidenceHash !== intent.catalogEvidenceHash
      || networkPassC2CanonicalJson(receipt.config.snapshot.targets) !== networkPassC2CanonicalJson(intent.targets)) return invalid()
    return
  }
  if (intent.operation === 'REVOKE_CONFIG' && receipt.operation === 'REVOKE_CONFIG') {
    if (receipt.config.version !== intent.expectedConfigVersion || receipt.config.scopeHash !== intent.expectedConfigHash) return invalid()
    return
  }
  if (intent.operation === 'PUBLISH_LINK' && receipt.operation === 'PUBLISH_LINK') {
    if (receipt.link.version !== intent.expectedLinkVersion + 1 || receipt.link.configVersion !== intent.configVersion || receipt.link.scopeHash !== intent.scopeHash) return invalid()
    return
  }
  if (intent.operation === 'REVOKE_LINK' && receipt.operation === 'REVOKE_LINK') {
    if (receipt.link.id !== intent.linkId || receipt.link.version !== intent.expectedLinkVersion) return invalid()
    return
  }
  return invalid()
}
export function readNetworkPassEligibilityWorkspace(raw: unknown): NetworkPassEligibilityWorkspace {
  const keys = ['schemaVersion', 'passId', 'issuerOrganizationId', 'serviceOrganizationId', 'scope', 'binding', 'config', 'links', 'nextLinkBeforeVersion', 'targetLabels', 'checkoutAvailable']
  const row = object(raw, [...keys, 'locationLabels']); exactKeys(row, keys)
  if (row.schemaVersion !== 1 || row.checkoutAvailable !== false || !Array.isArray(row.links) || row.links.length > 100) return invalid()
  const passId = id<'NETWORK_PASS'>(row.passId), issuerOrganizationId = id(row.issuerOrganizationId), serviceOrganizationId = id(row.serviceOrganizationId)
  const scope = expectedScope(row.scope), binding = readNetworkPassC2Binding(row.binding)
  if (scope.organizationId !== serviceOrganizationId || ((issuerOrganizationId === serviceOrganizationId) !== (binding.kind === 'ISSUER_LOCAL'))) return invalid()
  const config = row.config === null ? null : readNetworkPassEligibilityConfig(row.config)
  if (config && (config.snapshot.passId !== passId || config.snapshot.issuerOrganizationId !== issuerOrganizationId || config.snapshot.serviceOrganizationId !== serviceOrganizationId)) return invalid()
  const links = row.links.map(readNetworkPassShareLink)
  if (new Set(links.map(link => link.id)).size !== links.length) return invalid()
  if (links.some((link, index) => index > 0 && link.version >= links[index - 1]!.version)) return invalid()
  const nextLinkBeforeVersion = row.nextLinkBeforeVersion === null ? null : positive(row.nextLinkBeforeVersion)
  if (nextLinkBeforeVersion !== null && (!links.length || nextLinkBeforeVersion !== links[links.length - 1]!.version)) return invalid()
  if (!Array.isArray(row.targetLabels) || row.targetLabels.length > NETWORK_PASS_C2_MAX_TARGETS) return invalid()
  const targetLabels = row.targetLabels.map((rawLabel): NetworkPassC2TargetLabel => {
    const value = object(rawLabel, ['kind', 'id', 'name', 'available']); exactKeys(value, ['kind', 'id', 'name', 'available'])
    if ((value.kind !== 'CLASS_SCHEDULE' && value.kind !== 'APPOINTMENT_SERVICE') || typeof value.available !== 'boolean') return invalid()
    const name = value.name === null ? null : label(value.name)
    if (value.available && name === null) return invalid()
    return { kind: value.kind, id: id(value.id), name, available: value.available }
  })
  const expectedLabels = (config?.snapshot.targets ?? []).map(target => target.kind + ':' + (target.kind === 'CLASS_SCHEDULE' ? target.classScheduleId : target.serviceProfileId)).sort(ordinal)
  const actualLabels = targetLabels.map(value => value.kind + ':' + value.id).sort(ordinal)
  if (networkPassC2CanonicalJson(actualLabels) !== networkPassC2CanonicalJson(expectedLabels)) return invalid()
  let locationLabels: NetworkPassC2LocationLabel[] | undefined
  if (Object.hasOwn(row, 'locationLabels')) {
    if (!Array.isArray(row.locationLabels) || row.locationLabels.length > NETWORK_PASS_C2_MAX_TARGETS * NETWORK_PASS_C2_MAX_LOCATIONS_PER_TARGET) return invalid()
    locationLabels = row.locationLabels.map((rawLabel): NetworkPassC2LocationLabel => {
      const value = object(rawLabel, ['id', 'name', 'available']); exactKeys(value, ['id', 'name', 'available'])
      if (typeof value.available !== 'boolean') return invalid()
      const name = value.name === null ? null : label(value.name)
      if (value.available && name === null) return invalid()
      return { id: id<'LOCATION'>(value.id), name, available: value.available }
    })
    const expectedLocations = [...new Set((config?.snapshot.targets ?? []).flatMap(target => target.venueScope.mode === 'LOCATIONS' ? target.venueScope.locationIds : []))].sort(ordinal)
    const actualLocations = locationLabels.map(value => value.id).sort(ordinal)
    if (networkPassC2CanonicalJson(actualLocations) !== networkPassC2CanonicalJson(expectedLocations)) return invalid()
  }
  return { schemaVersion: 1, passId, issuerOrganizationId, serviceOrganizationId, scope, binding, config, links,
    nextLinkBeforeVersion, targetLabels, ...(locationLabels === undefined ? {} : { locationLabels }), checkoutAvailable: false }
}
export function readNetworkPassC2CatalogPage(raw: unknown): NetworkPassC2CatalogPage {
  const keys = ['schemaVersion', 'passId', 'serviceOrganizationId', 'scope', 'binding', 'kind', 'items', 'nextAfter']
  const row = object(raw, keys); exactKeys(row, keys)
  if (row.schemaVersion !== 1 || !Array.isArray(row.items) || row.items.length > 100) return invalid()
  const scope = expectedScope(row.scope), serviceOrganizationId = id(row.serviceOrganizationId)
  if (scope.organizationId !== serviceOrganizationId) return invalid()
  const base: CatalogPageBase = { schemaVersion: 1, passId: id<'NETWORK_PASS'>(row.passId), serviceOrganizationId, scope,
    binding: readNetworkPassC2Binding(row.binding), nextAfter: row.nextAfter === null ? null : id(row.nextAfter) }
  if (row.kind === 'LOCATION') {
    const items = row.items.map(rawItem => {
      const item = object(rawItem, ['id', 'name']); exactKeys(item, ['id', 'name'])
      return { id: id<'LOCATION'>(item.id), name: label(item.name) }
    })
    if (new Set(items.map(item => item.id)).size !== items.length) return invalid()
    return { ...base, kind: 'LOCATION', items }
  }
  if (row.kind === 'APPOINTMENT_SERVICE') {
    const items = row.items.map((rawItem): NetworkPassServiceCatalogItem => {
      const keys = ['serviceProfileId', 'offeringId', 'name', 'serviceVersion', 'offeringVersion', 'isAllLocations']
      const item = object(rawItem, keys); exactKeys(item, keys)
      if (typeof item.isAllLocations !== 'boolean') return invalid()
      return { serviceProfileId: id<'APPOINTMENT_SERVICE_PROFILE'>(item.serviceProfileId), offeringId: id<'OFFERING'>(item.offeringId),
        name: label(item.name), serviceVersion: positive(item.serviceVersion), offeringVersion: positive(item.offeringVersion), isAllLocations: item.isAllLocations }
    })
    if (new Set(items.map(item => item.serviceProfileId)).size !== items.length || new Set(items.map(item => item.offeringId)).size !== items.length) return invalid()
    return { ...base, kind: 'APPOINTMENT_SERVICE', items }
  }
  if (row.kind !== 'CLASS_SCHEDULE') return invalid()
  const items = row.items.map((rawItem): NetworkPassClassCatalogItem => {
    const keys = ['id', 'name', 'classType', 'isPrivate', 'deliveryMode', 'locationId', 'locationName']
    const item = object(rawItem, keys); exactKeys(item, keys)
    if (!['CLASS', 'WORKSHOP', 'PRIVATE_CLASS', 'COURSE', 'SEMESTER'].includes(String(item.classType)) || typeof item.isPrivate !== 'boolean'
      || (item.deliveryMode !== 'IN_PERSON' && item.deliveryMode !== 'ONLINE')) return invalid()
    const classType = item.classType as NetworkPassClassCatalogItem['classType']
    const locationId = item.locationId === null ? null : id<'LOCATION'>(item.locationId), locationName = item.locationName === null ? null : label(item.locationName)
    if ((locationId === null) !== (locationName === null)) return invalid()
    return { id: id<'CLASS_SCHEDULE'>(item.id), name: label(item.name), classType, isPrivate: item.isPrivate,
      deliveryMode: item.deliveryMode, locationId, locationName }
  })
  if (new Set(items.map(item => item.id)).size !== items.length) return invalid()
  return { ...base, kind: 'CLASS_SCHEDULE', items }
}
