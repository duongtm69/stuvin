import { NetworkPassPurchasePolicyError } from './network-pass-purchase-policy.contract'

export function networkPurchasePolicyDatabaseError(error: unknown): never {
  if (error instanceof NetworkPassPurchasePolicyError) throw error
  const candidate = error as { code?: unknown; meta?: { code?: unknown; message?: unknown; database_error?: unknown } } | null
  const message = [candidate?.meta?.message, candidate?.meta?.database_error].filter((v): v is string => typeof v === 'string').join('\n')
  if (candidate?.meta?.code === '23514' || candidate?.meta?.code === '42501') {
    const tag = message.match(/\bNETWORK_[A-Z0-9_]+\b/u)?.[0]
    const allowed: Record<string, [string, number]> = {
      NETWORK_PASS_SESSION_UNAVAILABLE: ['NETWORK_PURCHASE_POLICY_SESSION_UNAVAILABLE', 401],
      NETWORK_PURCHASE_SESSION_UNAVAILABLE: ['NETWORK_PURCHASE_POLICY_SESSION_UNAVAILABLE', 401],
      NETWORK_PASS_MEMBERSHIP_UNAVAILABLE: ['NETWORK_PURCHASE_POLICY_PERMISSION_REQUIRED', 403],
      NETWORK_PASS_PERMISSION_REQUIRED: ['NETWORK_PURCHASE_POLICY_PERMISSION_REQUIRED', 403],
      NETWORK_PASS_CUSTOM_ROLE_UNAVAILABLE: ['NETWORK_PURCHASE_POLICY_PERMISSION_REQUIRED', 403],
      NETWORK_PASS_ORGANIZATION_UNAVAILABLE: ['NETWORK_PURCHASE_POLICY_ISSUER_UNAVAILABLE', 403],
      NETWORK_PASS_STUDIO_RESTRICTED: ['NETWORK_PURCHASE_POLICY_ISSUER_UNAVAILABLE', 403],
      NETWORK_PASS_APP_CONTEXT_REQUIRED: ['NETWORK_PURCHASE_POLICY_CONTEXT_REQUIRED', 403],
      NETWORK_PURCHASE_CONTEXT_REQUIRED: ['NETWORK_PURCHASE_POLICY_CONTEXT_REQUIRED', 403],
      NETWORK_PURCHASE_ISSUER_UNAVAILABLE: ['NETWORK_PURCHASE_POLICY_ISSUER_UNAVAILABLE', 403],
      NETWORK_PURCHASE_COMMAND_CONFLICT: ['NETWORK_PURCHASE_POLICY_COMMAND_CONFLICT', 409],
      NETWORK_PURCHASE_POLICY_CHANGED: ['NETWORK_PURCHASE_POLICY_CHANGED', 409],
      NETWORK_PURCHASE_PASS_UNAVAILABLE: ['NETWORK_PURCHASE_POLICY_PASS_UNAVAILABLE', 404],
      NETWORK_PURCHASE_POLICY_INVALID: ['NETWORK_PURCHASE_POLICY_INPUT_INVALID', 400],
      NETWORK_PURCHASE_INPUT_INVALID: ['NETWORK_PURCHASE_POLICY_INPUT_INVALID', 400],
      NETWORK_PURCHASE_CURRENCY_UNSUPPORTED: ['NETWORK_PURCHASE_POLICY_INPUT_INVALID', 400],
    }
    if (tag && Object.hasOwn(allowed, tag)) { const [code, status] = allowed[tag]!; throw new NetworkPassPurchasePolicyError(code, status) }
  }
  // Unknown/connection/lock/serialization/constraint errors preserve uncertainty and disclose no SQL or credential.
  throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_UNAVAILABLE', 503)
}
