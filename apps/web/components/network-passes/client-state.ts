import type { NetworkPassCommandResult, NetworkPassOperation, NetworkPassTerms } from '@stuvin/organization/network-pass-contract'

export interface NetworkScope { organizationId: string; actorId: string }
export interface PendingCommand {
  version: 1
  scope: NetworkScope
  endpoint: string
  label: string
  operation: NetworkPassOperation
  body: Record<string, unknown> & { commandKey: string; confirmed: true }
}
export const scopeKey = (scope: NetworkScope) => JSON.stringify([scope.organizationId, scope.actorId])
export const storageKey = (scope: NetworkScope) => `STUVIN:network-pass:v1:${scopeKey(scope)}`
export const scopeHeaders = (scope: NetworkScope) => ({
  'x-network-pass-workspace': scope.organizationId, 'x-network-pass-actor': scope.actorId,
})

export function readPending(raw: string, scope: NetworkScope): PendingCommand {
  const value = JSON.parse(raw) as PendingCommand
  if (value?.version !== 1 || !value.scope || scopeKey(value.scope) !== scopeKey(scope)
    || typeof value.label !== 'string' || value.label.length > 300
    || !['CREATE_PASS', 'INVITE', 'ACCEPT', 'DECLINE', 'REVOKE'].includes(value.operation)
    || typeof value.endpoint !== 'string' || !/^\/api\/networks\/passes(?:\/[A-Za-z0-9_%.-]+\/agreements(?:\/[A-Za-z0-9_%.-]+)?)?$/.test(value.endpoint)
    || !value.body || value.body.confirmed !== true || typeof value.body.commandKey !== 'string'
    || !/^[A-Za-z0-9_-]{16,100}$/.test(value.body.commandKey)) throw new Error('NETWORK_PENDING_INVALID')
  return value
}

export function commandReceipt(raw: unknown, pending: PendingCommand): NetworkPassCommandResult {
  const row = raw as NetworkPassCommandResult | null
  const target = /^\/api\/networks\/passes\/([^/]+)\/agreements(?:\/([^/]+))?$/.exec(pending.endpoint)
  if (!row || row.commandKey !== pending.body.commandKey || row.organizationId !== pending.scope.organizationId
    || row.actorId !== pending.scope.actorId || row.operation !== pending.operation
    || typeof row.commandId !== 'string' || !row.commandId || typeof row.passId !== 'string'
    || !Number.isInteger(row.version) || row.version < 1 || row.checkoutAvailable !== false
    || !['ACTIVE', 'INVITED', 'ACCEPTED', 'DECLINED', 'REVOKED'].includes(row.status)) throw new Error('NETWORK_RECEIPT_INVALID')
  if (pending.operation === 'CREATE_PASS') {
    if (pending.endpoint !== '/api/networks/passes' || row.status !== 'ACTIVE' || row.version !== 1
      || row.issuerOrganizationId !== pending.scope.organizationId) throw new Error('NETWORK_RECEIPT_INVALID')
  } else {
    if (!target || row.passId !== decodeURIComponent(target[1]!) || row.termsHash !== pending.body.termsHash
      || typeof pending.body.expectedVersion !== 'number' || row.version !== pending.body.expectedVersion + 1) throw new Error('NETWORK_RECEIPT_INVALID')
    if (pending.operation === 'INVITE') {
      if (target[2] || row.partnerOrganizationId !== pending.body.partnerOrganizationId || row.status !== 'INVITED'
        || row.issuerOrganizationId !== pending.scope.organizationId) throw new Error('NETWORK_RECEIPT_INVALID')
    } else if (!target[2] || row.agreementId !== decodeURIComponent(target[2])
      || row.status !== ({ ACCEPT: 'ACCEPTED', DECLINE: 'DECLINED', REVOKE: 'REVOKED' } as const)[pending.operation]) throw new Error('NETWORK_RECEIPT_INVALID')
  }
  return row
}

/** Keep the server's decimal string exact; never round money through Number. */
export function moneyLabel(amount: string, currency: string, locale: string) {
  if (!/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/.test(amount) || !/^[A-Z]{3}$/.test(currency)) return `${amount} ${currency}`
  const [integer = '0', decimal = ''] = amount.split('.')
  const fraction = decimal.replace(/0+$/, '')
  const separator = new Intl.NumberFormat(locale).formatToParts(1.1).find(part => part.type === 'decimal')?.value ?? '.'
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(BigInt(integer))}${fraction ? separator + fraction : ''} ${currency}`
}

export function readTerms(raw: unknown): NetworkPassTerms | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as NetworkPassTerms
  if (row.schemaVersion !== 1 || typeof row.name !== 'string' || typeof row.price !== 'string'
    || !/^(0|[1-9]\d{0,14})\.\d{4}$/.test(row.price) || !/^[A-Z]{3}$/.test(row.currency)
    || typeof row.issuerOrganizationId !== 'string' || typeof row.partnerOrganizationId !== 'string'
    || typeof row.passId !== 'string' || !Number.isInteger(row.passVersion) || row.passVersion < 1
    || !Number.isInteger(row.validDays) || row.validDays < 1
    || (row.credits !== null && (!Number.isInteger(row.credits) || row.credits < 1))
    || row.checkoutAvailable !== false || row.revenueModel !== 'ISSUER_RECEIVES_ALL'
    || row.partnerSettlement !== 'EXTERNAL_BETWEEN_STUDIOS' || row.eligibility !== 'NOT_CONFIGURED') return null
  return row
}

/** A rejected replay cannot erase an earlier request whose response was lost. */
export function canReleaseRejectedCommand(status: number, uncertainBeforeSend: boolean, code = '') {
  return !uncertainBeforeSend && status >= 400 && status < 500 && ![401, 408, 429].includes(status)
    && !['NETWORK_PASS_CONTEXT_CHANGED', 'NETWORK_PASS_COMMAND_CONFLICT'].includes(code)
}
