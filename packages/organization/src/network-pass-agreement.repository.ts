import { Prisma } from '@stuvin/db'
import type { NetworkPassAuthority, NetworkPassTerms } from './network-pass-agreement.contract'
import { NetworkPassError, readNetworkPassTerms } from './network-pass-agreement.contract'

/** C1 has a two-party boundary. Never use generic tenant injection or a platform writer. */
export class NetworkPassAgreementRepository {
  constructor(readonly tx: Prisma.TransactionClient) {}

  async authorize(authority: NetworkPassAuthority, write: boolean) {
    if (![authority.organizationId, authority.actorId, authority.sessionId].every(value => typeof value === 'string' && value.trim())) {
      throw new NetworkPassError('NETWORK_PASS_SESSION_REQUIRED', 401, 'Phiên đăng nhập không hợp lệ.')
    }
    await this.tx.$executeRaw`SELECT set_config('app.current_user_id',${authority.actorId},true),set_config('app.current_session_id',${authority.sessionId},true)`
    // This function also locks the current user/session, membership, organization,
    // custom role settings and subscription. RLS/triggers invoke the same authority.
    await this.tx.$queryRaw`SELECT public.stuvin_network_context(${write ? 'org.settings.write' : 'org.settings.read'})`
  }

  async lockCommand(organizationId: string, commandKey: string) {
    await this.tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'network-pass-command:' + organizationId + ':' + commandKey},0))`
  }
  async lockPass(passId: string) {
    await this.tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'network-pass:' + passId},0))`
  }
  async hash(snapshot: object) {
    const [row] = await this.tx.$queryRaw<Array<{ hash: string }>>`SELECT public.stuvin_network_hash(${JSON.stringify(snapshot)}::jsonb) AS hash`
    if (!row || !/^[a-f0-9]{64}$/.test(row.hash)) throw new Error('STUVIN network hash authority returned no digest')
    return row.hash
  }
  async terms(passId: string, partnerOrganizationId: string): Promise<{ terms: NetworkPassTerms; hash: string }> {
    const [row] = await this.tx.$queryRaw<Array<{ terms: Prisma.JsonValue; hash: string }>>`
      SELECT public.stuvin_network_terms(p,${partnerOrganizationId}) AS terms,
       public.stuvin_network_hash(public.stuvin_network_terms(p,${partnerOrganizationId})) AS hash
      FROM public.network_membership_passes p WHERE p.id=${passId} AND p."issuerState"='RECORDED'
       AND p.status='ACTIVE' AND p."deletedAt" IS NULL`
    if (!row) throw new NetworkPassError('NETWORK_PASS_NOT_FOUND', 404, 'Không tìm thấy thẻ liên studio đã xác minh.')
    return { terms: readNetworkPassTerms(row.terms), hash: row.hash }
  }
  command(organizationId: string, commandKey: string) {
    return this.tx.networkPassCommand.findUnique({ where: { organizationId_commandKey: { organizationId, commandKey } } })
  }
  pass(passId: string) { return this.tx.networkMembershipPass.findFirst({ where: { id: passId, deletedAt: null } }) }
  agreement(passId: string, agreementId: string) {
    return this.tx.networkPassAgreement.findFirst({ where: { id: agreementId, passId } })
  }
  async assertPartner(partnerId: string, issuerId: string) {
    if (partnerId === issuerId) throw new NetworkPassError('NETWORK_PASS_PARTNER_INVALID', 422, 'Studio đối tác phải khác studio phát hành.')
    const rows = await this.tx.$queryRaw<Array<{ id: string }>>`
      SELECT public.stuvin_network_partner_lookup(${partnerId}) AS id`
    if (rows.length !== 1 || rows[0]?.id !== partnerId) throw new NetworkPassError('NETWORK_PASS_PARTNER_INVALID', 422, 'Không tìm thấy studio đối tác đang hoạt động.')
  }
}
