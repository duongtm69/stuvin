import { describe, expect, it } from 'vitest'
import { canonicalNetworkPassEligibilityTargets, networkPassC2BusinessIntent, parseNetworkPassC2Command, readNetworkPassEligibilityWorkspace, readNetworkPassShareLinkDelivery } from '@stuvin/organization/network-pass-eligibility-contract'
import { canonicalC2ClientIntent, c2CanRelease, c2CatalogFor, c2Command, c2LocalDigest, c2MergeLinkPage, c2PreviewFor, c2Read, c2Receipt, c2Request, c2WorkspaceFor } from '../../components/network-passes/c2-api'
import { c2ExpectedHeaders, type C2ClientIntent, type C2Pending } from '../../components/network-passes/c2-client-controller'

/** Actual pure C2 contract/adapter with declared server DTOs. No HTTP, auth, React or PostgreSQL acceptance. */
const scope = { origin: 'https://studio.example.invalid', organizationId: 'org-a', actorId: 'actor-a', sessionId: 'session-a' }
const expectedScope = { organizationId: scope.organizationId, actorId: scope.actorId, sessionId: scope.sessionId }
const binding = { kind: 'ISSUER_LOCAL' as const, passVersion: 1 }, hash = 'a'.repeat(64), evidence = 'b'.repeat(64)
const key = '97f48f5b-1eb2-4da8-8bf9-4d3a4c92dd62', commandId = '84f48f5b-1eb2-4da8-8bf9-4d3a4c92dd61'
const targets = canonicalNetworkPassEligibilityTargets([{ kind: 'CLASS_SCHEDULE', classScheduleId: 'class-a', venueScope: { mode: 'ONLINE' } }])
const intent: C2ClientIntent = { operation: 'SAVE_CONFIG', passId: 'pass-a', payload: { expectedBinding: binding, expectedConfigVersion: 0, expectedConfigHash: null, scopeHash: hash, catalogEvidenceHash: evidence, targets } }
const snapshot = { schemaVersion: 1, configVersion: 1, passId: 'pass-a', passVersion: 1, issuerOrganizationId: 'org-a', serviceOrganizationId: 'org-a', binding, targets }
const config = { id: 'config-a', version: 1, status: 'CONFIRMED', scopeHash: hash, catalogEvidenceHash: evidence, snapshot, checkoutAvailable: false }
const rawWorkspace = { schemaVersion: 1, passId: 'pass-a', issuerOrganizationId: 'org-a', serviceOrganizationId: 'org-a', scope: expectedScope, binding, config, links: [], nextLinkBeforeVersion: null, targetLabels: [{ kind: 'CLASS_SCHEDULE', id: 'class-a', name: 'STUVIN online class', available: true }], checkoutAvailable: false }
const workspace = () => readNetworkPassEligibilityWorkspace(structuredClone(rawWorkspace))
const pass = { id: 'pass-a', version: 1, issuerOrganizationId: 'org-a' }
async function pending(value = intent, owner = scope): Promise<C2Pending> {
  const canonicalIntent = canonicalC2ClientIntent(value, owner)
  return { schemaVersion: 1, owner: { origin: owner.origin, organizationId: owner.organizationId, actorId: owner.actorId }, commandKey: key, intent: value, canonicalIntent, localIntentHash: await c2LocalDigest(canonicalIntent) }
}
function view() {
  const command = c2Command(intent, key, scope)
  return { receipt: { schemaVersion: 1, commandId, commandKey: key, intentHash: 'c'.repeat(64), organizationId: 'org-a', actorId: 'actor-a', passId: 'pass-a', issuerOrganizationId: 'org-a', serviceOrganizationId: 'org-a', binding, checkoutAvailable: false, operation: 'SAVE_CONFIG', config }, intent: networkPassC2BusinessIntent('pass-a', command), replayed: false, delivery: null }
}
const link = (version: number) => ({ id: 'link-' + version, version, status: 'PUBLISHED', visibility: 'UNLISTED', configId: 'config-a', configVersion: 1, scopeHash: hash, binding, checkoutAvailable: false })

describe('STUVIN C2 actual contract adapters', () => {
  const selectedVenues = () => ({ ...structuredClone(rawWorkspace),
    config: { ...structuredClone(config), snapshot: { ...structuredClone(snapshot), targets: canonicalNetworkPassEligibilityTargets([{ kind: 'CLASS_SCHEDULE', classScheduleId: 'class-a', venueScope: { mode: 'LOCATIONS', locationIds: ['venue-a', 'venue-b'] } }]) } },
    locationLabels: [{ id: 'venue-a', name: 'STUVIN venue A', available: true }, { id: 'venue-b', name: 'STUVIN venue B', available: true }] })
  it('reads venue names only for the exact selected IDs and preserves immutable configuration evidence', () => {
    const raw = selectedVenues(), renamed = { ...raw, locationLabels: raw.locationLabels.map(row => ({ ...row, name: row.name + ' renamed' })) }
    const first = readNetworkPassEligibilityWorkspace(raw), second = readNetworkPassEligibilityWorkspace(renamed)
    expect(second.locationLabels?.[0]?.name).toBe('STUVIN venue A renamed')
    expect(second.config).toEqual(first.config)
  })
  it('rejects extra, missing or duplicated venue labels instead of associating names by position', () => {
    const raw = selectedVenues()
    for (const labels of [raw.locationLabels.slice(0, 1), [...raw.locationLabels, { id: 'foreign-venue', name: 'Foreign venue', available: true }], [raw.locationLabels[0], raw.locationLabels[0]]]) {
      expect(() => readNetworkPassEligibilityWorkspace({ ...raw, locationLabels: labels })).toThrow()
    }
  })
  it('requires trustworthy availability/name shapes and supports unavailable selected venues', () => {
    const raw = selectedVenues()
    for (const wrong of [{ id: 'venue-a', name: null, available: true }, { id: 'venue-a', name: 'STUVIN venue A', available: 'yes' }]) {
      expect(() => readNetworkPassEligibilityWorkspace({ ...raw, locationLabels: [wrong, raw.locationLabels[1]] })).toThrow()
    }
    expect(readNetworkPassEligibilityWorkspace({ ...raw, locationLabels: [{ id: 'venue-a', name: null, available: false }, raw.locationLabels[1]] }).locationLabels?.[0]?.available).toBe(false)
  })
  it('keeps legacy authoring DTOs readable but never accepts presentation names in a business command', () => {
    expect(readNetworkPassEligibilityWorkspace(rawWorkspace)).not.toHaveProperty('locationLabels')
    expect(() => parseNetworkPassC2Command({ ...c2Command(intent, key, scope), locationLabels: [] })).toThrow()
    expect(() => readNetworkPassEligibilityWorkspace({ ...rawWorkspace, locationLabels: [{ id: 'unselected-venue', name: 'STUVIN venue', available: true }] })).toThrow()
  })
  it('canonicalizes exact business input independently of key/session and preserves server PG hash authority', async () => {
    const saved = await pending(), command = c2Command(intent, commandId, { ...scope, sessionId: 'renewed-session' })
    expect(canonicalC2ClientIntent(intent, { ...scope, sessionId: 'renewed-session' })).toBe(saved.canonicalIntent)
    expect(command.expectedScope.sessionId).toBe('renewed-session')
    expect(c2Receipt(view(), saved, scope).receipt.intentHash).toBe('c'.repeat(64))
    expect(saved.localIntentHash).not.toBe('c'.repeat(64))
  })
  it('rejects ACKs with another actor, pass, key, binding, targets or echoed old intent', async () => {
    const saved = await pending()
    for (const delta of [{ actorId: 'actor-b' }, { passId: 'pass-b' }, { commandKey: commandId }, { binding: { ...binding, passVersion: 2 } }]) expect(() => c2Receipt({ ...view(), receipt: { ...view().receipt, ...delta } }, saved, scope)).toThrow()
    expect(() => c2Receipt({ ...view(), intent: { ...view().intent, expectedConfigHash: 'd'.repeat(64), expectedConfigVersion: 1 } }, saved, scope)).toThrow()
    expect(() => c2Receipt({ ...view(), receipt: { ...view().receipt, config: { ...config, snapshot: { ...snapshot, targets: [] } } } }, saved, scope)).toThrow()
  })
  it('reads recorded command recovery but never accepts UNKNOWN as an ACK', async () => {
    const saved = await pending()
    expect(c2Receipt({ state: 'RECORDED', command: view() }, saved, scope).receipt.commandKey).toBe(key)
    expect(() => c2Receipt({ state: 'UNKNOWN', commandKey: key }, saved, scope)).toThrow('STUVIN_COMMAND_NOT_RECORDED')
  })
  it('routes four actual command operations and renews expected selectors without altering business data', async () => {
    const values: C2ClientIntent[] = [intent,
      { operation: 'REVOKE_CONFIG', passId: 'pass-a', payload: { expectedBinding: binding, expectedConfigVersion: 1, expectedConfigHash: hash, reason: 'STUVIN revoke configuration' } },
      { operation: 'PUBLISH_LINK', passId: 'pass-a', payload: { expectedBinding: binding, configVersion: 1, scopeHash: hash, expectedLinkVersion: 1 } },
      { operation: 'REVOKE_LINK', passId: 'pass-a', payload: { expectedBinding: binding, linkId: 'link-a', expectedLinkVersion: 1, reason: 'STUVIN revoke publication' } }]
    const suffixes = ['/eligibility', '/eligibility/revoke', '/share-links', '/share-links/link-a/revoke']
    for (let i = 0; i < values.length; i++) {
      const request = c2Request(await pending(values[i]), { ...scope, sessionId: 'renewed' })
      expect(request.endpoint).toBe('/api/networks/passes/pass-a' + suffixes[i]); expect(request.body.expectedScope.sessionId).toBe('renewed'); expect(request.body.commandKey).toBe(key)
    }
  })
  it('requires exact first-attempt definitive no-commit flag+status+whitelisted code', () => {
    expect(c2CanRelease(409, { code: 'NETWORK_PASS_C2_CONFIG_CHANGED', definitiveRejection: true })).toBe(true)
    for (const body of [{ code: 'NETWORK_PASS_C2_CONFIG_CHANGED' }, { code: 'NETWORK_PASS_C2_CONFIG_CHANGED', definitiveRejection: false }, { code: 'NETWORK_PASS_C2_COMMAND_CONFLICT', definitiveRejection: true }, { code: 'NETWORK_PASS_C2_CONTEXT_CHANGED', definitiveRejection: true }, { code: 'NETWORK_PASS_C2_PERMISSION_REQUIRED', definitiveRejection: true }]) expect(c2CanRelease(409, body)).toBe(false)
    expect(c2CanRelease(500, { code: 'NETWORK_PASS_C2_INPUT_INVALID', definitiveRejection: true })).toBe(false)
  })
  it('validates full workspace identity and fails closed for another tenant, session, pass or generation', () => {
    expect(c2WorkspaceFor(rawWorkspace, scope, pass).config?.version).toBe(1)
    for (const other of [{ ...scope, organizationId: 'org-b' }, { ...scope, actorId: 'actor-b' }, { ...scope, sessionId: 'session-b' }]) expect(() => c2WorkspaceFor(rawWorkspace, other, pass)).toThrow()
    expect(() => c2WorkspaceFor(rawWorkspace, scope, { ...pass, id: 'pass-b' })).toThrow()
    expect(() => c2WorkspaceFor(rawWorkspace, scope, { ...pass, version: 2 })).toThrow()
  })
  it('cross-binds paginated catalog by tenant/session/pass/binding/kind and keeps next-page cursor explicit', () => {
    const page = { schemaVersion: 1, passId: 'pass-a', serviceOrganizationId: 'org-a', scope: expectedScope, binding, kind: 'CLASS_SCHEDULE', items: [{ id: 'class-a', name: 'STUVIN class', classType: 'SEMESTER', isPrivate: false, deliveryMode: 'ONLINE', locationId: null, locationName: null }], nextAfter: 'class-a' }
    expect(c2CatalogFor(page, scope, workspace(), 'CLASS_SCHEDULE').nextAfter).toBe('class-a')
    for (const delta of [{ passId: 'pass-b' }, { serviceOrganizationId: 'org-b' }, { scope: { ...expectedScope, sessionId: 'session-b' } }, { binding: { ...binding, passVersion: 2 } }]) expect(() => c2CatalogFor({ ...page, ...delta }, scope, workspace(), 'CLASS_SCHEDULE')).toThrow()
    expect(() => c2CatalogFor(page, scope, workspace(), 'APPOINTMENT_SERVICE')).toThrow()
  })
  it('accepts only preview for the selected exact targets and next config revision, including explicit empty scope', () => {
    const next = { snapshot: { ...snapshot, configVersion: 2 }, scopeHash: hash, catalogEvidenceHash: evidence, publishable: true, checkoutAvailable: false }
    expect(c2PreviewFor(next, scope, workspace(), targets).publishable).toBe(true)
    expect(() => c2PreviewFor({ ...next, snapshot: { ...next.snapshot, configVersion: 1 } }, scope, workspace(), targets)).toThrow()
    expect(() => c2PreviewFor(next, scope, workspace(), [])).toThrow()
    expect(c2PreviewFor({ ...next, snapshot: { ...next.snapshot, targets: [] }, publishable: false }, scope, workspace(), []).publishable).toBe(false)
  })
  it('reads no-store with all3 selectors and rejects an aborted stale response even when fetch double ignores AbortSignal', async () => {
    const abort = new AbortController(); let resolve!: (value: Response) => void; let captured: RequestInit | undefined
    const response = new Promise<Response>(yes => { resolve = yes })
    const request = c2Read('/api/networks/passes/pass-a/eligibility', scope, value => c2WorkspaceFor(value, scope, pass), abort.signal, async (_, init) => { captured = init; return response })
    expect(captured?.headers).toEqual(c2ExpectedHeaders(scope)); expect(captured?.cache).toBe('no-store'); expect(captured?.credentials).toBe('same-origin')
    abort.abort(); resolve(Response.json({ data: rawWorkspace })); await expect(request).rejects.toThrow()
  })
  it('merges all101 real-shaped link DTOs across pages without dropping older active publications', () => {
    const first = readNetworkPassEligibilityWorkspace({ ...rawWorkspace, links: Array.from({ length: 50 }, (_, i) => link(101 - i)), nextLinkBeforeVersion: 52 })
    const second = readNetworkPassEligibilityWorkspace({ ...rawWorkspace, links: Array.from({ length: 50 }, (_, i) => link(51 - i)), nextLinkBeforeVersion: 2 })
    const last = readNetworkPassEligibilityWorkspace({ ...rawWorkspace, links: [link(1)], nextLinkBeforeVersion: null })
    const all = c2MergeLinkPage(c2MergeLinkPage(first, second), last)
    expect(all.links).toHaveLength(101); expect(all.links[0]?.version).toBe(101); expect(all.links[100]?.id).toBe('link-1'); expect(all.nextLinkBeforeVersion).toBeNull()
    expect(c2MergeLinkPage(first, first).links).toHaveLength(50)
    expect(() => c2MergeLinkPage(first, { ...second, binding: { ...binding, passVersion: 2 } })).toThrow()
    expect(() => c2MergeLinkPage(first, { ...second, config: { ...second.config!, scopeHash: 'd'.repeat(64) } })).toThrow()
  })
  it('uses only canonical server delivery paths and rejects external/guessed/extra token metadata', () => {
    const path = '/network-passes/share/' + 'A'.repeat(43)
    expect(readNetworkPassShareLinkDelivery({ sharePath: path }).sharePath).toBe(path)
    for (const value of [{ sharePath: 'https://other.invalid/' }, { sharePath: path + '?x=1' }, { sharePath: path, actorId: 'private-actor' }]) expect(() => readNetworkPassShareLinkDelivery(value)).toThrow()
  })
  it('matches a real-shaped publication receipt and rejects a substituted historical link binding', async () => {
    const value: C2ClientIntent = { operation: 'PUBLISH_LINK', passId: 'pass-a', payload: { expectedBinding: binding, configVersion: 1, scopeHash: hash, expectedLinkVersion: 0 } }
    const command = c2Command(value, key, scope), saved = await pending(value)
    const raw: Record<string, unknown> = { ...view(), intent: networkPassC2BusinessIntent('pass-a', command), delivery: { sharePath: '/network-passes/share/' + 'A'.repeat(43) } }
    const result: Record<string, unknown> = { ...view().receipt, operation: 'PUBLISH_LINK', link: link(1) }; delete result.config; raw.receipt = result
    expect(c2Receipt(raw, saved, scope).delivery?.sharePath).toBe('/network-passes/share/' + 'A'.repeat(43))
    expect(() => c2Receipt({ ...raw, receipt: { ...result, link: { ...link(1), binding: { ...binding, passVersion: 2 } } } }, saved, scope)).toThrow()
  })
  it('preserves stored partner generation for historical revocation while renewing the actual session', async () => {
    const owner = { ...scope, organizationId: 'org-b', sessionId: 'renewed-session' }
    const oldBinding = { kind: 'PARTNER', passVersion: 1, agreementId: 'agreement-a', agreementVersion: 1, termsHash: hash }
    const value: C2ClientIntent = { operation: 'REVOKE_CONFIG', passId: 'pass-a', payload: { expectedBinding: oldBinding, expectedConfigVersion: 1, expectedConfigHash: hash, reason: 'STUVIN revoke historical scope' } }
    const request = c2Request(await pending(value, owner), owner)
    expect(request.body.expectedBinding).toEqual(oldBinding); expect(request.body.expectedScope.sessionId).toBe('renewed-session')
    const raw = { ...view(), receipt: { ...view().receipt, operation: 'REVOKE_CONFIG', organizationId: 'org-b', serviceOrganizationId: 'org-b', binding: oldBinding,
      config: { ...config, status: 'REVOKED', snapshot: { ...snapshot, serviceOrganizationId: 'org-b', binding: oldBinding } } }, intent: networkPassC2BusinessIntent('pass-a', request.body) }
    expect(c2Receipt(raw, await pending(value, owner), owner).receipt.binding).toEqual(oldBinding)
  })

})
