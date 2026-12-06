import { Prisma, withTenantContext, type PrismaClient } from '@stuvin/db'
import type { NetworkPurchaseScope } from './network-pass-purchase.contract'
import { NetworkPassPurchasePartyError, networkPurchasePartyId, readNetworkPurchasePartyQuery, readNetworkPurchasePartyOptions, networkPurchasePartyPage, networkPurchasePartyDatabaseError,
  type NetworkPurchasePartyQuery, type NetworkPurchaseBuyerPartyPage, type NetworkPurchaseBeneficiaryPartyPage } from './network-pass-purchase-parties.contract'

function signedScope(raw: NetworkPurchaseScope): NetworkPurchaseScope {
  return { issuerOrganizationId: networkPurchasePartyId(raw.issuerOrganizationId), actorId: networkPurchasePartyId(raw.actorId), sessionId: networkPurchasePartyId(raw.sessionId) }
}

/** Read-only selectors for actual existing issuer portal grants. They never create/link an account or establish a purchase quote. */
export class NetworkPassPurchasePartyService {
  constructor(private readonly db: PrismaClient) {}
  private async actor(tx: Prisma.TransactionClient) {
    const rows = await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_purchase_actor() value`
    if (rows.length !== 1 || rows[0]?.value !== true) throw new NetworkPassPurchasePartyError('NETWORK_PURCHASE_PARTY_UNAVAILABLE', 403)
  }
  private async parties(tx: Prisma.TransactionClient, buyerId: string, beneficiaryId: string) {
    const rows = await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_purchase_parties(${buyerId},${beneficiaryId},true) value`
    if (rows.length !== 1 || rows[0]?.value !== true) throw new NetworkPassPurchasePartyError('NETWORK_PURCHASE_PARTY_UNAVAILABLE', 403)
  }
  private async transaction<T>(scope: NetworkPurchaseScope, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    networkPurchasePartyId(scope.issuerOrganizationId); networkPurchasePartyId(scope.actorId); networkPurchasePartyId(scope.sessionId)
    try {
      return await withTenantContext(scope.issuerOrganizationId, async tx => {
        await tx.$executeRaw`SELECT set_config('app.current_user_id',${scope.actorId},true),set_config('app.current_session_id',${scope.sessionId},true)`
        await this.actor(tx)
        await tx.$queryRaw`SELECT id FROM public.feature_flags WHERE "organizationId"=${scope.issuerOrganizationId} AND key='feature_customer_portal_enabled' FOR SHARE NOWAIT`
        const enabled = await tx.$queryRaw<Array<{ enabled: boolean }>>`SELECT enabled FROM public.feature_flags WHERE "organizationId"=${scope.issuerOrganizationId} AND key='feature_customer_portal_enabled'`
        if (enabled.length !== 1 || enabled[0]?.enabled !== true) throw new NetworkPassPurchasePartyError('NETWORK_PURCHASE_PARTY_UNAVAILABLE', 403)
        const result = await work(tx); await this.actor(tx); return result
      }, this.db, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })
    } catch (error) { return networkPurchasePartyDatabaseError(error) }
  }
  buyers(authority: NetworkPurchaseScope, raw: NetworkPurchasePartyQuery = { after: null, limit: 25 }): Promise<NetworkPurchaseBuyerPartyPage> {
    const scope = signedScope(authority), query = readNetworkPurchasePartyQuery(raw)
    return this.transaction(scope, async tx => {
      const where = Prisma.sql`a."organizationId"=${scope.issuerOrganizationId} AND a."userId"=${scope.actorId} AND a.status='ACTIVE' AND a."deletedAt" IS NULL AND c.status='ACTIVE' AND c."archivedAt" IS NULL AND c."deletedAt" IS NULL`
      const exists = await tx.$queryRaw<Array<{ available: boolean }>>(Prisma.sql`SELECT EXISTS(SELECT 1 FROM public.customer_portal_accesses a JOIN public.customer_profiles c ON c.id=a."customerProfileId" AND c."organizationId"=a."organizationId" WHERE ${where}) available`)
      if (exists.length !== 1 || typeof exists[0]?.available !== 'boolean') throw new NetworkPassPurchasePartyError('NETWORK_PURCHASE_PARTY_RESULT_INVALID', 503)
      if (!exists[0].available) return { state: 'ONBOARDING_REQUIRED', scope: { ...scope }, items: [], nextAfter: null }
      const options = readNetworkPurchasePartyOptions(await tx.$queryRaw(Prisma.sql`SELECT c.id,c."fullName" name FROM public.customer_portal_accesses a JOIN public.customer_profiles c ON c.id=a."customerProfileId" AND c."organizationId"=a."organizationId" WHERE ${where} AND (${query.after}::text IS NULL OR c.id COLLATE "C">${query.after}) ORDER BY c.id COLLATE "C" LIMIT ${query.limit + 1}::int4`), query)
      for (const option of options) await this.parties(tx, option.id, option.id)
      const result: NetworkPurchaseBuyerPartyPage = { state: 'READY', scope: { ...scope }, ...networkPurchasePartyPage(options, query) }
      for (const option of options) await this.parties(tx, option.id, option.id)
      return result
    })
  }
  beneficiaries(authority: NetworkPurchaseScope, rawBuyerId: string, raw: NetworkPurchasePartyQuery = { after: null, limit: 25 }): Promise<NetworkPurchaseBeneficiaryPartyPage> {
    const scope = signedScope(authority), buyerId = networkPurchasePartyId(rawBuyerId), query = readNetworkPurchasePartyQuery(raw)
    return this.transaction(scope, async tx => {
      // The same opaque denial covers foreign, absent, revoked and unowned selected buyer IDs before any option enumeration.
      await this.parties(tx, buyerId, buyerId)
      const options = readNetworkPurchasePartyOptions(await tx.$queryRaw(Prisma.sql`
        SELECT c.id,c."fullName" name FROM public.customer_profiles c WHERE c."organizationId"=${scope.issuerOrganizationId} AND c.status='ACTIVE' AND c."archivedAt" IS NULL AND c."deletedAt" IS NULL
         AND (${query.after}::text IS NULL OR c.id COLLATE "C">${query.after})
         AND (c.id=${buyerId} OR EXISTS(SELECT 1 FROM public.customer_relationships r WHERE r."organizationId"=${scope.issuerOrganizationId} AND r."customerId"=${buyerId} AND r."relatedCustomerId"=c.id
          AND r."relationshipType" IN ('PARENT','GUARDIAN') AND r."isFinancialContact" AND r.status='ACTIVE' AND r."deletedAt" IS NULL AND r."effectiveDate"<=clock_timestamp() AND (r."endDate" IS NULL OR r."endDate">clock_timestamp())))
        ORDER BY c.id COLLATE "C" LIMIT ${query.limit + 1}::int4`), query)
      for (const option of options) await this.parties(tx, buyerId, option.id)
      const result: NetworkPurchaseBeneficiaryPartyPage = { state: 'READY', scope: { ...scope }, buyerId, ...networkPurchasePartyPage(options, query) }
      for (const option of options) await this.parties(tx, buyerId, option.id)
      await this.parties(tx, buyerId, buyerId)
      return result
    })
  }
}
