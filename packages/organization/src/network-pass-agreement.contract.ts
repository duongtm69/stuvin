/** C1 governance only. Consent never enables checkout, holder activation or booking rights. */
export type NetworkPassIssuerState = 'LEGACY_REVIEW' | 'RECORDED'
export type NetworkAgreementStatus = 'INVITED' | 'ACCEPTED' | 'DECLINED' | 'REVOKED'
export type NetworkPassOperation = 'CREATE_PASS' | 'INVITE' | 'ACCEPT' | 'DECLINE' | 'REVOKE'
export interface NetworkPartnerView { id: string; name: string; slug: string }
export interface NetworkPassAuthority { organizationId: string; actorId: string; sessionId: string }
export class NetworkPassError extends Error {
  constructor(readonly code: string, readonly status: number, message: string) { super(message); this.name = 'NetworkPassError' }
}
const invalid = (): never => { throw new NetworkPassError('NETWORK_PASS_INPUT_INVALID', 400, 'Thông tin thẻ liên studio không hợp lệ.') }
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  const result = value as Record<string, unknown>
  if (Object.keys(result).some(key => !keys.includes(key))) return invalid()
  return result
}
function text(value: unknown, maximum = 200): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maximum) return invalid()
  return value.trim()
}
function nullableText(value: unknown, maximum: number): string | null {
  if (value === undefined || value === null || value === '') return null
  return text(value, maximum)
}
function integer(value: unknown, minimum: number, maximum: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < minimum || value > maximum) return invalid()
  return value
}
function envelope(value: Record<string, unknown>) {
  const commandKey = text(value.commandKey, 100)
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(commandKey) || value.confirmed !== true) return invalid()
  return { commandKey, confirmed: true as const }
}
function hash(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) return invalid()
  return value
}
export interface NetworkPassCreateInput {
  commandKey: string; confirmed: true; name: string; description: string | null; price: string;
  currency: string; validDays: number; credits: number | null; networkName: string | null;
}
export function parseNetworkPassCreate(raw: unknown): NetworkPassCreateInput {
  const value = object(raw, ['commandKey', 'confirmed', 'name', 'description', 'price', 'currency', 'validDays', 'credits', 'networkName'])
  if (typeof value.price !== 'string' || !/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/.test(value.price)) return invalid()
  const currency = value.currency ?? 'VND'
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return invalid()
  return { ...envelope(value), name: text(value.name), description: nullableText(value.description, 2000), price: value.price,
    currency, validDays: integer(value.validDays ?? 30, 1, 3660),
    credits: value.credits === undefined || value.credits === null ? null : integer(value.credits, 1, 1000000),
    networkName: nullableText(value.networkName, 200) }
}
export interface NetworkPassInviteInput {
  commandKey: string; confirmed: true; partnerOrganizationId: string; expectedVersion: number; termsHash: string;
}
export function parseNetworkPassInvite(raw: unknown): NetworkPassInviteInput {
  const value = object(raw, ['commandKey', 'confirmed', 'partnerOrganizationId', 'expectedVersion', 'termsHash'])
  return { ...envelope(value), partnerOrganizationId: text(value.partnerOrganizationId),
    expectedVersion: integer(value.expectedVersion, 0, 2147483646), termsHash: hash(value.termsHash) }
}
export interface NetworkPassDecisionInput {
  commandKey: string; confirmed: true; operation: 'ACCEPT' | 'DECLINE' | 'REVOKE';
  expectedVersion: number; termsHash: string; reason: string | null;
}
export function parseNetworkPassDecision(raw: unknown): NetworkPassDecisionInput {
  const value = object(raw, ['commandKey', 'confirmed', 'operation', 'expectedVersion', 'termsHash', 'reason'])
  if (value.operation !== 'ACCEPT' && value.operation !== 'DECLINE' && value.operation !== 'REVOKE') return invalid()
  const reason = nullableText(value.reason, 1000)
  if ((value.operation === 'DECLINE' || value.operation === 'REVOKE') && (!reason || reason.length < 5)) return invalid()
  if (value.operation === 'ACCEPT' && reason !== null) return invalid()
  return { ...envelope(value), operation: value.operation, expectedVersion: integer(value.expectedVersion, 1, 2147483646), termsHash: hash(value.termsHash), reason }
}
export interface NetworkPassTerms {
  schemaVersion: 1; passId: string; passVersion: number; issuerOrganizationId: string; partnerOrganizationId: string;
  name: string; description: string | null; price: string; currency: string; validDays: number; credits: number | null;
  revenueModel: 'ISSUER_RECEIVES_ALL'; partnerSettlement: 'EXTERNAL_BETWEEN_STUDIOS'; checkoutAvailable: false;
  eligibility: 'NOT_CONFIGURED';
}
export interface NetworkPassView {
  issuerOrganizationName?: string | null; issuerOrganizationSlug?: string | null;
  id: string; networkId: string; name: string; description: string | null; price: string; currency: string;
  validDays: number; credits: number | null; status: string; version: number; issuerOrganizationId: string | null;
  issuerState: NetworkPassIssuerState; issuerRecordedAt: string | null; issuerReviewRequired: boolean;
  checkoutAvailable: false; createdAt: string; updatedAt: string;
}
export interface NetworkPassAgreementView {
  issuerOrganizationName?: string | null; issuerOrganizationSlug?: string | null;
  partnerOrganizationName?: string | null; partnerOrganizationSlug?: string | null;
  id: string; passId: string; issuerOrganizationId: string; partnerOrganizationId: string;
  status: NetworkAgreementStatus; version: number; termsHash: string; termsSnapshot: unknown;
  createdAt: string; updatedAt: string;
}
export interface NetworkPassCommandResult {
  commandId: string; commandKey: string; organizationId: string; actorId: string; operation: NetworkPassOperation;
  passId: string; issuerOrganizationId: string; partnerOrganizationId: string | null; agreementId: string | null;
  status: 'ACTIVE' | NetworkAgreementStatus; version: number; termsHash: string | null; replayed: boolean; checkoutAvailable: false;
}
/** Validate persisted JSON before returning a durable result; never trust metadata as authority. */
export function readNetworkPassCommandResult(raw: unknown): NetworkPassCommandResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid()
  const value = raw as Record<string, unknown>
  const operation = value.operation
  if (!['CREATE_PASS', 'INVITE', 'ACCEPT', 'DECLINE', 'REVOKE'].includes(String(operation))
    || !['ACTIVE', 'INVITED', 'ACCEPTED', 'DECLINED', 'REVOKED'].includes(String(value.status))
    || typeof value.replayed !== 'boolean' || value.checkoutAvailable !== false) return invalid()
  return {
    commandId: text(value.commandId), commandKey: text(value.commandKey, 100), organizationId: text(value.organizationId), actorId: text(value.actorId),
    operation: operation as NetworkPassOperation, passId: text(value.passId), issuerOrganizationId: text(value.issuerOrganizationId),
    partnerOrganizationId: nullableText(value.partnerOrganizationId, 200), agreementId: nullableText(value.agreementId, 200),
    status: value.status as NetworkPassCommandResult['status'], version: integer(value.version, 1, 2147483647),
    termsHash: value.termsHash === null ? null : hash(value.termsHash), replayed: value.replayed, checkoutAvailable: false,
  }
}

/** Strict DTO parsing keeps stored JSON from becoming an untyped authority. */
export function readNetworkPassTerms(raw: unknown): NetworkPassTerms {
  const value = object(raw, ['schemaVersion', 'passId', 'passVersion', 'issuerOrganizationId', 'partnerOrganizationId',
    'name', 'description', 'price', 'currency', 'validDays', 'credits', 'revenueModel', 'partnerSettlement', 'checkoutAvailable', 'eligibility'])
  if (value.schemaVersion !== 1 || value.revenueModel !== 'ISSUER_RECEIVES_ALL'
    || value.partnerSettlement !== 'EXTERNAL_BETWEEN_STUDIOS' || value.checkoutAvailable !== false
    || value.eligibility !== 'NOT_CONFIGURED' || typeof value.price !== 'string'
    || !/^(0|[1-9]\d{0,14})\.\d{4}$/.test(value.price)
    || typeof value.currency !== 'string' || !/^[A-Z]{3}$/.test(value.currency)) return invalid()
  return { schemaVersion: 1, passId: text(value.passId), passVersion: integer(value.passVersion, 1, 2147483647),
    issuerOrganizationId: text(value.issuerOrganizationId), partnerOrganizationId: text(value.partnerOrganizationId),
    name: text(value.name), description: nullableText(value.description, 2000), price: value.price, currency: value.currency,
    validDays: integer(value.validDays, 1, 3660), credits: value.credits === null ? null : integer(value.credits, 1, 1000000),
    revenueModel: 'ISSUER_RECEIVES_ALL', partnerSettlement: 'EXTERNAL_BETWEEN_STUDIOS', checkoutAvailable: false, eligibility: 'NOT_CONFIGURED' }
}
