import type { NetworkPurchaseScope } from './network-pass-purchase.contract'

export class NetworkPassPurchasePartyError extends Error {
  constructor(readonly code = 'NETWORK_PURCHASE_PARTY_INPUT_INVALID', readonly status = 400) {
    super('Chưa thể xác nhận hồ sơ mua thẻ tại STUVIN. Vui lòng kiểm tra lại phạm vi hiện tại.')
    this.name = 'NetworkPassPurchasePartyError'
  }
}
export function networkPurchasePartyId(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/u.test(raw)) throw new NetworkPassPurchasePartyError()
  return raw
}
export interface NetworkPurchasePartyQuery { after: string | null; limit: number }
export function parseNetworkPurchasePartyQuery(search: URLSearchParams): NetworkPurchasePartyQuery {
  const seen = new Set<string>()
  for (const [key] of search) {
    if (!['after', 'limit'].includes(key) || seen.has(key)) throw new NetworkPassPurchasePartyError()
    seen.add(key)
  }
  const rawLimit = search.get('limit'), rawAfter = search.get('after')
  if (rawLimit !== null && (!/^(?:[1-9]|[1-4][0-9]|50)$/u.test(rawLimit))) throw new NetworkPassPurchasePartyError()
  return { after: rawAfter === null || rawAfter === '' ? null : networkPurchasePartyId(rawAfter), limit: rawLimit === null ? 25 : Number(rawLimit) }
}
export function readNetworkPurchasePartyQuery(raw: NetworkPurchasePartyQuery): NetworkPurchasePartyQuery {
  if (!raw || Reflect.ownKeys(raw).length !== 2 || !Object.hasOwn(raw, 'after') || !Object.hasOwn(raw, 'limit')
    || !Number.isSafeInteger(raw.limit) || raw.limit < 1 || raw.limit > 50) throw new NetworkPassPurchasePartyError()
  return { after: raw.after === null ? null : networkPurchasePartyId(raw.after), limit: raw.limit }
}
export interface NetworkPurchasePartyOption { id: string; name: string }
export function readNetworkPurchasePartyOptions(raw: unknown, query: NetworkPurchasePartyQuery): NetworkPurchasePartyOption[] {
  try {
    if (!Array.isArray(raw) || raw.length > query.limit + 1) throw new Error()
    let prior = query.after
    return raw.map(value => {
      if (!value || typeof value !== 'object' || Reflect.ownKeys(value).length !== 2 || !Object.hasOwn(value, 'id') || !Object.hasOwn(value, 'name')) throw new Error()
      const row = value as Record<string, unknown>, id = networkPurchasePartyId(row.id)
      if (prior !== null && id <= prior) throw new Error()
      if (typeof row.name !== 'string' || row.name.length > 500 || !row.name.trim() || Array.from(row.name).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) throw new Error()
      prior = id
      return { id, name: row.name }
    })
  } catch { throw new NetworkPassPurchasePartyError('NETWORK_PURCHASE_PARTY_RESULT_INVALID', 503) }
}
export type NetworkPurchaseBuyerPartyPage = { state: 'READY' | 'ONBOARDING_REQUIRED'; scope: NetworkPurchaseScope; items: NetworkPurchasePartyOption[]; nextAfter: string | null }
export interface NetworkPurchaseBeneficiaryPartyPage { state: 'READY'; scope: NetworkPurchaseScope; buyerId: string; items: NetworkPurchasePartyOption[]; nextAfter: string | null }
export function networkPurchasePartyPage(items: NetworkPurchasePartyOption[], query: NetworkPurchasePartyQuery) {
  const page = items.slice(0, query.limit)
  return { items: page, nextAfter: items.length > query.limit ? page.at(-1)!.id : null }
}
export function networkPurchasePartyDatabaseError(error: unknown): never {
  if (error instanceof NetworkPassPurchasePartyError) throw error
  const candidate = error as { meta?: { code?: unknown; message?: unknown; database_error?: unknown } } | null
  if (candidate?.meta?.code === '23514' || candidate?.meta?.code === '42501') {
    const message = [candidate.meta.message, candidate.meta.database_error].filter((v): v is string => typeof v === 'string').join('\n')
    if (/\bNETWORK_PURCHASE_SESSION_UNAVAILABLE\b/u.test(message)) throw new NetworkPassPurchasePartyError('NETWORK_PURCHASE_PARTY_SESSION_UNAVAILABLE', 401)
    if (/\bNETWORK_PURCHASE_(?:BUYER_UNAVAILABLE|BENEFICIARY_UNAVAILABLE|BENEFICIARY_UNAUTHORIZED|PORTAL_UNAVAILABLE|ISSUER_UNAVAILABLE|CONTEXT_REQUIRED)\b/u.test(message)) throw new NetworkPassPurchasePartyError('NETWORK_PURCHASE_PARTY_UNAVAILABLE', 403)
  }
  throw new NetworkPassPurchasePartyError('NETWORK_PURCHASE_PARTY_UNAVAILABLE', 503)
}
