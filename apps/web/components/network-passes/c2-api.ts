import { isNetworkPassC2DefinitiveRejection } from '@stuvin/organization/network-pass-eligibility-disposition'
import { networkPassC2BusinessIntent, networkPassC2CanonicalJson, parseNetworkPassC2Command, readNetworkPassC2CommandRecovery, readNetworkPassC2CommandView, readNetworkPassEligibilityWorkspace, readNetworkPassC2CatalogPage, readNetworkPassEligibilityPreview, type NetworkPassEligibilityWorkspace, type NetworkPassC2CatalogKind, type NetworkPassEligibilityTarget, type NetworkPassC2Command, type NetworkPassC2CommandView } from '@stuvin/organization/network-pass-eligibility-contract'
import { c2ExpectedHeaders, type C2ClientDependencies, type C2ClientIntent, type C2ClientScope, type C2Pending } from './c2-client-controller'

export class C2HttpError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code || `HTTP_${status}`) }
}
export const c2ScopeBody = (scope: C2ClientScope) => ({ organizationId: scope.organizationId, actorId: scope.actorId, sessionId: scope.sessionId })
export const c2PassEndpoint = (passId: string) => `/api/networks/passes/${encodeURIComponent(passId)}`
export function c2Command(intent: C2ClientIntent, commandKey: string, scope: C2ClientScope): NetworkPassC2Command {
  if (!intent.payload || typeof intent.payload !== 'object' || Array.isArray(intent.payload)) throw new Error('STUVIN_INTENT_INVALID')
  return parseNetworkPassC2Command({ ...intent.payload, schemaVersion: 1, operation: intent.operation, commandKey, confirmed: true, expectedScope: c2ScopeBody(scope) })
}
const placeholderKey = '00000000-0000-4000-8000-000000000000'
export function canonicalC2ClientIntent(intent: C2ClientIntent, scope: C2ClientScope) {
  return networkPassC2CanonicalJson(networkPassC2BusinessIntent(intent.passId, c2Command(intent, placeholderKey, scope)))
}
export async function c2LocalDigest(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}
export function c2Request(pending: C2Pending, scope: C2ClientScope) {
  const command = c2Command(pending.intent, pending.commandKey, scope), base = c2PassEndpoint(pending.intent.passId)
  const suffix = command.operation === 'SAVE_CONFIG' ? '/eligibility' : command.operation === 'REVOKE_CONFIG' ? '/eligibility/revoke'
    : command.operation === 'PUBLISH_LINK' ? '/share-links' : `/share-links/${encodeURIComponent(command.linkId)}/revoke`
  return { endpoint: base + suffix, body: command }
}
const equal = (a: unknown, b: unknown) => networkPassC2CanonicalJson(a) === networkPassC2CanonicalJson(b)
export function c2Receipt(raw: unknown, pending: C2Pending, scope: C2ClientScope): NetworkPassC2CommandView {
  let view: NetworkPassC2CommandView
  if (raw && typeof raw === 'object' && 'state' in raw) {
    const recovery = readNetworkPassC2CommandRecovery(raw)
    if (recovery.state !== 'RECORDED') throw new Error('STUVIN_COMMAND_NOT_RECORDED')
    view = recovery.command
  } else view = readNetworkPassC2CommandView(raw)
  const receipt = view.receipt, command = c2Command(pending.intent, pending.commandKey, scope)
  if (receipt.commandKey !== pending.commandKey || receipt.organizationId !== scope.organizationId || receipt.actorId !== scope.actorId
    || receipt.serviceOrganizationId !== scope.organizationId || receipt.passId !== pending.intent.passId || receipt.operation !== command.operation
    || !equal(receipt.binding, command.expectedBinding) || !equal(view.intent, networkPassC2BusinessIntent(pending.intent.passId, command))) throw new Error('STUVIN_RECEIPT_MISMATCH')
  if (command.operation === 'SAVE_CONFIG') {
    if (receipt.operation !== 'SAVE_CONFIG' || receipt.config.version !== command.expectedConfigVersion + 1 || receipt.config.status !== 'CONFIRMED'
      || receipt.config.scopeHash !== command.scopeHash || receipt.config.catalogEvidenceHash !== command.catalogEvidenceHash
      || !equal(receipt.config.snapshot.targets, command.targets)) throw new Error('STUVIN_RECEIPT_MISMATCH')
  } else if (command.operation === 'REVOKE_CONFIG') {
    if (receipt.operation !== 'REVOKE_CONFIG' || receipt.config.version !== command.expectedConfigVersion || receipt.config.scopeHash !== command.expectedConfigHash || receipt.config.status !== 'REVOKED') throw new Error('STUVIN_RECEIPT_MISMATCH')
  } else if (command.operation === 'PUBLISH_LINK') {
    if (receipt.operation !== 'PUBLISH_LINK' || receipt.link.version !== command.expectedLinkVersion + 1 || receipt.link.configVersion !== command.configVersion
      || receipt.link.scopeHash !== command.scopeHash || receipt.link.status !== 'PUBLISHED') throw new Error('STUVIN_RECEIPT_MISMATCH')
  } else if (receipt.operation !== 'REVOKE_LINK' || receipt.link.id !== command.linkId || receipt.link.version !== command.expectedLinkVersion || receipt.link.status !== 'REVOKED') throw new Error('STUVIN_RECEIPT_MISMATCH')
  // localIntentHash is a browser journal checksum, not PostgreSQL's jsonb intentHash.
  return view
}
export const c2CanRelease = isNetworkPassC2DefinitiveRejection
export function c2Dependencies(scope: C2ClientScope, dependencies: Pick<C2ClientDependencies<NetworkPassC2CommandView>, 'storage' | 'fetch' | 'verifySession'>): C2ClientDependencies<NetworkPassC2CommandView> {
  return { ...dependencies, uuid: () => crypto.randomUUID(), digest: c2LocalDigest,
    canonicalize: intent => canonicalC2ClientIntent(intent, scope), readReceipt: (raw, pending) => c2Receipt(raw, pending, scope), request: c2Request,
    canRelease: c2CanRelease, lookup: pending => `${c2PassEndpoint(pending.intent.passId)}/commands/${encodeURIComponent(pending.commandKey)}` }
}
export async function c2Read<T>(endpoint: string, scope: C2ClientScope, read: (raw: unknown) => T, signal: AbortSignal, fetcher: typeof fetch = fetch, body?: unknown): Promise<T> {
  const combinedSignal = AbortSignal.any([signal, AbortSignal.timeout(20_000)])
  const response = await fetcher(endpoint, { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', signal: combinedSignal,
    headers: { ...c2ExpectedHeaders(scope), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const value: unknown = await response.json()
  combinedSignal.throwIfAborted()
  const envelope = value as { data?: unknown; code?: unknown }
  if (!response.ok) throw new C2HttpError(response.status, typeof envelope?.code === 'string' ? envelope.code : '')
  return read(envelope?.data)
}

export function c2WorkspaceFor(raw: unknown, scope: C2ClientScope, pass: { id: string; version: number; issuerOrganizationId: string | null }) {
  const value = readNetworkPassEligibilityWorkspace(raw)
  if (!equal(value.scope, c2ScopeBody(scope)) || value.passId !== pass.id || value.serviceOrganizationId !== scope.organizationId
    || value.binding.passVersion !== pass.version || value.issuerOrganizationId !== pass.issuerOrganizationId) throw new Error('STUVIN_CONTEXT_CHANGED')
  return value
}
export function c2CatalogFor(raw: unknown, scope: C2ClientScope, workspace: NetworkPassEligibilityWorkspace, kind: NetworkPassC2CatalogKind) {
  const value = readNetworkPassC2CatalogPage(raw)
  if (value.kind !== kind || value.passId !== workspace.passId || value.serviceOrganizationId !== scope.organizationId
    || !equal(value.scope, c2ScopeBody(scope)) || !equal(value.binding, workspace.binding)) throw new Error('STUVIN_CATALOG_MISMATCH')
  return value
}
export function c2PreviewFor(raw: unknown, scope: C2ClientScope, workspace: NetworkPassEligibilityWorkspace, targets: NetworkPassEligibilityTarget[]) {
  const result = readNetworkPassEligibilityPreview(raw), snapshot = result.snapshot
  if (snapshot.passId !== workspace.passId || snapshot.serviceOrganizationId !== scope.organizationId || snapshot.issuerOrganizationId !== workspace.issuerOrganizationId
    || snapshot.configVersion !== (workspace.config?.version ?? 0) + 1 || !equal(snapshot.binding, workspace.binding) || !equal(snapshot.targets, targets)) throw new Error('STUVIN_PREVIEW_MISMATCH')
  return result
}
/** Append only the same current configuration/binding. A concurrent change requires a fresh first page. */
export function c2MergeLinkPage(current: NetworkPassEligibilityWorkspace, page: NetworkPassEligibilityWorkspace): NetworkPassEligibilityWorkspace {
  if (current.passId !== page.passId || current.issuerOrganizationId !== page.issuerOrganizationId || current.serviceOrganizationId !== page.serviceOrganizationId
    || !equal(current.scope, page.scope) || !equal(current.binding, page.binding) || !equal(current.config, page.config)) throw new Error('STUVIN_LINK_HISTORY_CHANGED')
  const links = new Map(current.links.map(link => [link.id, link]))
  for (const link of page.links) {
    if (links.has(link.id) && !equal(links.get(link.id), link)) throw new Error('STUVIN_LINK_HISTORY_CHANGED')
    links.set(link.id, link)
  }
  return { ...current, ...(page.locationLabels === undefined ? {} : { locationLabels: page.locationLabels }), links: Array.from(links.values()).sort((a, b) => b.version - a.version), nextLinkBeforeVersion: page.nextLinkBeforeVersion }
}
