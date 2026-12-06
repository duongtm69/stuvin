import { randomUUID } from 'node:crypto'
import { Prisma, withTenantContext, type PrismaClient } from '@stuvin/db'
import { assertNetworkPurchaseScope, type NetworkPurchaseScope } from './network-pass-purchase.contract'
import { networkPurchasePolicyDatabaseError } from './network-pass-purchase-policy-protocol'
import { networkPurchaseCurrencyPolicy } from './network-pass-purchase-currency'
import {
  NetworkPassPurchasePolicyError, networkPurchasePolicyId, parseNetworkPurchasePolicyKey, parseNetworkPurchasePolicyCommand,
  readNetworkPurchasePolicyRow, readNetworkPurchasePolicyRpc, assertNetworkPurchasePolicyCommand,
  type NetworkPurchasePolicy,
} from './network-pass-purchase-policy.contract'

const invalidResult = (): never => { throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_RESULT_INVALID', 503) }
function value(rows: Array<{ value: unknown }>): unknown { return rows.length === 1 ? rows[0]!.value : invalidResult() }
export interface NetworkPurchasePolicyCurrentPass {
  id: string; version: number; name: string; price: string; currency: string; validDays: number; credits: number | null; status: string; issuerState: string; deleted: boolean
}
export type NetworkPurchasePolicyRecovery = { state: 'UNKNOWN'; issuerOrganizationId: string; passId: string; commandKey: string } | { state: 'RECORDED'; policy: NetworkPurchasePolicy }
/** Real staff-only PostgreSQL adapter. No buyer helper, owner/platform writer or current-pass replay substitution. */
export class NetworkPassPurchasePolicyService {
  private readonly currencies = networkPurchaseCurrencyPolicy()
  constructor(private readonly db: PrismaClient) {}
  private async transaction<T>(authority: NetworkPurchaseScope, permission: 'org.settings.read' | 'org.settings.write', work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    networkPurchasePolicyId(authority.issuerOrganizationId); networkPurchasePolicyId(authority.actorId); networkPurchasePolicyId(authority.sessionId)
    try {
      return await withTenantContext(authority.issuerOrganizationId, async tx => {
        await tx.$executeRaw`SELECT set_config('app.current_user_id',${authority.actorId},true),set_config('app.current_session_id',${authority.sessionId},true)`
        const authorize = async () => {
          if (value(await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_purchase_actor() value`) !== true) throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_CONTEXT_REQUIRED', 403)
          if (value(await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_context(${permission}) value`) !== true) throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_PERMISSION_REQUIRED', 403)
          if (value(await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_purchase_actor() value`) !== true) throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_CONTEXT_REQUIRED', 403)
        }
        await authorize(); const result = await work(tx); await authorize(); return result
      }, this.db, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })
    } catch (error) { return networkPurchasePolicyDatabaseError(error) }
  }
  private async policy(tx: Prisma.TransactionClient, authority: NetworkPurchaseScope, passId: string, where: Prisma.Sql): Promise<NetworkPurchasePolicy | null> {
    const rows = await tx.$queryRaw<Array<{ value: unknown }>>(Prisma.sql`
      SELECT jsonb_build_object('id',p.id,'issuerOrganizationId',p."issuerOrganizationId",'passId',p."passId",'passVersion',p."passVersion",'version',p.version,
       'expectedVersion',p."expectedVersion",'actorId',p."actorId",'commandKey',p."commandKey"::text,'policyHash',p."policyHash",'configuration',p.configuration,
       'recordedAt',public.stuvin_network_purchase_stamp(p."recordedAt"),'registryVersion',p."registryVersion",'currency',p.currency,'currencyScale',p."currencyScale",
       'policyHashVerified',p."policyHash"=public.stuvin_network_hash(jsonb_build_object('registryVersion',1,'configuration',p.configuration)),
       'intentHashVerified',p."intentHash"=public.stuvin_network_hash(jsonb_build_object('passId',p."passId",'expectedVersion',p."expectedVersion",'configuration',p.configuration))) value
      FROM public.network_purchase_policies p WHERE p."issuerOrganizationId"=${authority.issuerOrganizationId} AND p."passId"=${passId} AND ${where} ORDER BY p.version DESC LIMIT 1`)
    return rows.length === 0 ? null : readNetworkPurchasePolicyRow(value(rows), authority, passId, this.currencies)
  }
  current(authority: NetworkPurchaseScope, rawPassId: string) {
    const passId = networkPurchasePolicyId(rawPassId)
    return this.transaction(authority, 'org.settings.read', async tx => {
      const pass = await tx.networkMembershipPass.findFirst({ where: { id: passId, issuerOrganizationId: authority.issuerOrganizationId }, select: { id: true, version: true, name: true, price: true, currency: true, validDays: true, credits: true, status: true, issuerState: true, deletedAt: true } })
      if (!pass) throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_PASS_UNAVAILABLE', 404)
      const current: NetworkPurchasePolicyCurrentPass = { id: pass.id, version: pass.version, name: pass.name, price: pass.price.toFixed(4), currency: pass.currency, validDays: pass.validDays, credits: pass.credits, status: pass.status, issuerState: pass.issuerState, deleted: pass.deletedAt !== null }
      return { issuerOrganizationId: authority.issuerOrganizationId, pass: current, policy: await this.policy(tx, authority, passId, Prisma.sql`true`) }
    })
  }
  configure(authority: NetworkPurchaseScope, rawPassId: string, raw: unknown) {
    const passId = networkPurchasePolicyId(rawPassId), command = parseNetworkPurchasePolicyCommand(raw, this.currencies)
    try { assertNetworkPurchaseScope(authority, command.expectedScope) } catch { throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_CONTEXT_CHANGED', 409) }
    return this.transaction(authority, 'org.settings.write', async tx => {
      const policyId = randomUUID(), rpc = readNetworkPurchasePolicyRpc(value(await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_purchase_policy(${passId},${policyId},${command.commandKey}::uuid,${command.expectedVersion}::int4,${JSON.stringify(command.configuration)}::jsonb) value`))
      const stored = await this.policy(tx, authority, passId, Prisma.sql`p.id=${rpc.policyId} AND p."actorId"=${authority.actorId} AND p."commandKey"=${command.commandKey}::uuid`)
      if (!stored || stored.version !== rpc.version || stored.policyHash !== rpc.policyHash || (!rpc.replayed && stored.id !== policyId)) return invalidResult()
      assertNetworkPurchasePolicyCommand(stored, authority, passId, command)
      return { state: 'RECORDED' as const, policy: stored, replayed: rpc.replayed }
    })
  }
  recover(authority: NetworkPurchaseScope, rawPassId: string, rawKey: string): Promise<NetworkPurchasePolicyRecovery> {
    const passId = networkPurchasePolicyId(rawPassId), commandKey = parseNetworkPurchasePolicyKey(rawKey)
    return this.transaction(authority, 'org.settings.read', async tx => {
      const policy = await this.policy(tx, authority, passId, Prisma.sql`p."actorId"=${authority.actorId} AND p."commandKey"=${commandKey}::uuid`)
      if (!policy) return { state: 'UNKNOWN' as const, issuerOrganizationId: authority.issuerOrganizationId, passId, commandKey }
      if (policy.actorId !== authority.actorId || policy.commandKey !== commandKey) return invalidResult()
      return { state: 'RECORDED' as const, policy }
    })
  }
}
