import { createHash, randomUUID } from 'node:crypto'
import { Prisma, withTenantContext, type PrismaClient } from '@stuvin/db'
import {
  NetworkPassPurchaseError, assertNetworkPurchaseScope, networkPurchaseIntent,
  parseNetworkPurchaseCommand, parseNetworkPurchaseCommandKey, parseNetworkPurchaseQuoteRequest,
  type NetworkPurchaseCurrencyPolicy, type NetworkPurchaseScope,
} from './network-pass-purchase.contract'
import { networkPurchaseCurrencyPolicy } from './network-pass-purchase-currency'
import { readNetworkPurchaseQuoteEnvelope, readNetworkPurchaseExecutionEnvelope, readNetworkPurchaseRecoveryEnvelope,
  networkPurchaseDatabaseError } from './network-pass-purchase-protocol'

function identifier(raw: string) {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/u.test(raw)) throw new NetworkPassPurchaseError()
  return raw
}
function one(rows: Array<{ value: unknown }>): unknown {
  if (rows.length !== 1) throw new NetworkPassPurchaseError('NETWORK_PURCHASE_RESULT_INVALID', 503)
  return rows[0]!.value
}

/** Actual PostgreSQL protocol adapter. SQL guards, not the DTO parser, authorize and atomically record business effects. */
export class NetworkPassPurchaseService {
  constructor(private readonly db: PrismaClient, private readonly currencies: NetworkPurchaseCurrencyPolicy = networkPurchaseCurrencyPolicy()) {}

  private async transaction<T>(authority: NetworkPurchaseScope, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      identifier(authority.issuerOrganizationId); identifier(authority.actorId); identifier(authority.sessionId)
      return await withTenantContext(authority.issuerOrganizationId, async tx => {
        await tx.$executeRaw`SELECT set_config('app.current_user_id',${authority.actorId},true),set_config('app.current_session_id',${authority.sessionId},true)`
        if (one(await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_purchase_actor() AS value`) !== true) throw new NetworkPassPurchaseError('NETWORK_PURCHASE_CONTEXT_REQUIRED', 403)
        const result = await work(tx)
        if (one(await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_purchase_actor() AS value`) !== true) throw new NetworkPassPurchaseError('NETWORK_PURCHASE_CONTEXT_REQUIRED', 403)
        return result
      }, this.db, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })
    } catch (error) { return networkPurchaseDatabaseError(error) }
  }
  quote(authority: NetworkPurchaseScope, raw: unknown) {
    const request = parseNetworkPurchaseQuoteRequest(raw)
    assertNetworkPurchaseScope(authority, request.expectedScope)
    const quoteId = randomUUID(), tokenDigest = createHash('sha256').update(request.shareToken, 'utf8').digest('hex')
    return this.transaction(authority, async tx => {
      const rows = await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_purchase_quote(${quoteId},${tokenDigest},${request.buyerCustomerProfileId},${request.beneficiaryCustomerProfileId}) AS value`
      return readNetworkPurchaseQuoteEnvelope(one(rows), authority, request, quoteId, this.currencies)
    })
  }
  execute(authority: NetworkPurchaseScope, raw: unknown) {
    const command = parseNetworkPurchaseCommand(raw)
    assertNetworkPurchaseScope(authority, command.expectedScope)
    const commandId = randomUUID(), intent = JSON.stringify(networkPurchaseIntent(command))
    return this.transaction(authority, async tx => {
      const rows = await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_purchase_execute(${commandId},${command.commandKey}::uuid,${intent}::jsonb) AS value`
      return readNetworkPurchaseExecutionEnvelope(one(rows), authority, command, this.currencies)
    })
  }
  recover(authority: NetworkPurchaseScope, commandKey: string) {
    const key = parseNetworkPurchaseCommandKey(commandKey)
    return this.transaction(authority, async tx => {
      const rows = await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_purchase_recovery(${key}::uuid) AS value`
      return readNetworkPurchaseRecoveryEnvelope(one(rows), authority, key, this.currencies)
    })
  }
}
