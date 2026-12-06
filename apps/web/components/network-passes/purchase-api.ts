import {
  assertNetworkPurchaseReceiptIntent, networkPurchaseIntent, parseNetworkPurchaseCommand, readNetworkPurchaseReceipt,
  type NetworkPurchaseCurrencyPolicy, type NetworkPurchaseReceipt,
} from '@stuvin/organization/network-pass-purchase-contract'
import { networkPassC2CanonicalJson } from '@stuvin/organization/network-pass-eligibility-contract'
import {
  purchaseIdentityKey, validatePurchaseClientIntent,
  type PurchaseClientDependencies, type PurchaseClientScope, type PurchasePending,
} from './purchase-client-controller'

export function purchaseCommand(pending: PurchasePending, scope: PurchaseClientScope) {
  if (pending.owner.origin !== scope.origin || pending.owner.issuerOrganizationId !== scope.issuerOrganizationId || pending.owner.actorId !== scope.actorId) throw new Error('STUVIN_PURCHASE_OWNER_CHANGED')
  // Renew only transport context after the caller verifies the current signed session.
  // Original key, quote/hash, terms and business intent remain unchanged.
  return parseNetworkPurchaseCommand({ ...validatePurchaseClientIntent(pending.intent, scope), commandKey: pending.commandKey, confirmed: true,
    expectedScope: { issuerOrganizationId: scope.issuerOrganizationId, actorId: scope.actorId, sessionId: scope.sessionId } })
}
export function purchaseReceipt(raw: unknown, pending: PurchasePending, scope: PurchaseClientScope, currencies: NetworkPurchaseCurrencyPolicy): NetworkPurchaseReceipt {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('STUVIN_PURCHASE_RECEIPT_INVALID')
  const row = raw as Record<string, unknown>, keys = Object.keys(row).sort().join(',')
  if ('state' in row) {
    if (keys !== 'receipt,state' || row.state !== 'RECORDED') throw new Error('STUVIN_PURCHASE_NOT_RECORDED')
  } else if (keys !== 'receipt,replayed' || typeof row.replayed !== 'boolean') throw new Error('STUVIN_PURCHASE_RECEIPT_INVALID')
  const receipt = readNetworkPurchaseReceipt(row.receipt, currencies)
  assertNetworkPurchaseReceiptIntent(scope, purchaseCommand(pending, scope), receipt)
  return receipt
}
export async function purchaseLocalDigest(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, '0')).join('')
}
/** Main must provide the actual frozen registry and a signed-session verifier. No token or buyer PII is journaled. */
export function purchaseDependencies(scope: PurchaseClientScope, currencies: NetworkPurchaseCurrencyPolicy,
  dependencies: Pick<PurchaseClientDependencies<NetworkPurchaseReceipt>, 'storage' | 'fetch' | 'verifySession'>): PurchaseClientDependencies<NetworkPurchaseReceipt> {
  if (typeof window === 'undefined' || scope.origin !== window.location.origin) throw new Error('STUVIN_PURCHASE_ORIGIN_CHANGED')
  const owner = Object.freeze({ ...scope })
  return { ...dependencies, uuid: () => crypto.randomUUID(), digest: purchaseLocalDigest,
    canonicalize: intent => networkPassC2CanonicalJson(networkPurchaseIntent(parseNetworkPurchaseCommand({ ...validatePurchaseClientIntent(intent, owner),
      commandKey: '00000000-0000-4000-8000-000000000000', confirmed: true,
      expectedScope: { issuerOrganizationId: owner.issuerOrganizationId, actorId: owner.actorId, sessionId: owner.sessionId } }))),
    request: (pending, current) => ({ endpoint: '/api/network-pass-purchases/commands', body: purchaseCommand(pending, current) }),
    lookup: pending => '/api/network-pass-purchases/commands/' + encodeURIComponent(pending.commandKey),
    readReceipt: (raw, pending) => purchaseReceipt(raw, pending, owner, currencies),
    exclusive: async work => {
      if (!navigator.locks) throw new Error('STUVIN_PURCHASE_STORAGE_LOCK_UNAVAILABLE')
      return navigator.locks.request('STUVIN:network-purchase:' + purchaseIdentityKey(owner), { mode: 'exclusive', ifAvailable: true }, async lock => {
        if (!lock) return false
        await work(); return true
      })
    },
    // The current API has no documented no-commit marker; errors/UNKNOWN retain the original journal.
    canRelease: () => false,
  }
}
