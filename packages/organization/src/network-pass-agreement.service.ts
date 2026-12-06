import { randomUUID } from 'node:crypto'
import { Prisma, withTenantContext, type PrismaClient, type NetworkMembershipPass, type NetworkPassAgreement } from '@stuvin/db'
import {
  NetworkPassError, parseNetworkPassCreate, parseNetworkPassInvite, parseNetworkPassDecision, readNetworkPassCommandResult,
  type NetworkPassAuthority, type NetworkPassCommandResult, type NetworkPassOperation, type NetworkPassView,
  type NetworkPassAgreementView, type NetworkAgreementStatus, type NetworkPartnerView,
} from './network-pass-agreement.contract'
import { NetworkPassAgreementRepository } from './network-pass-agreement.repository'

type OrganizationLabels = Map<string, NetworkPartnerView>

function passView(pass: NetworkMembershipPass, labels?: OrganizationLabels): NetworkPassView {
  return { issuerOrganizationName: labels?.get(pass.issuerOrganizationId ?? '')?.name ?? null,
    issuerOrganizationSlug: labels?.get(pass.issuerOrganizationId ?? '')?.slug ?? null,
    id: pass.id, networkId: pass.networkId, name: pass.name, description: pass.description,
    price: pass.price.toFixed(4), currency: pass.currency, validDays: pass.validDays, credits: pass.credits,
    status: pass.status, version: pass.version, issuerOrganizationId: pass.issuerOrganizationId,
    issuerState: pass.issuerState, issuerRecordedAt: pass.issuerRecordedAt?.toISOString() ?? null,
    issuerReviewRequired: pass.issuerState !== 'RECORDED', checkoutAvailable: false,
    createdAt: pass.createdAt.toISOString(), updatedAt: pass.updatedAt.toISOString() }
}
function agreementView(agreement: NetworkPassAgreement, labels?: OrganizationLabels): NetworkPassAgreementView {
  return { issuerOrganizationName: labels?.get(agreement.issuerOrganizationId)?.name ?? null,
    issuerOrganizationSlug: labels?.get(agreement.issuerOrganizationId)?.slug ?? null,
    partnerOrganizationName: labels?.get(agreement.partnerOrganizationId)?.name ?? null,
    partnerOrganizationSlug: labels?.get(agreement.partnerOrganizationId)?.slug ?? null,
    id: agreement.id, passId: agreement.passId, issuerOrganizationId: agreement.issuerOrganizationId,
    partnerOrganizationId: agreement.partnerOrganizationId, status: agreement.status, version: agreement.version,
    termsHash: agreement.termsHash, termsSnapshot: agreement.termsSnapshot,
    createdAt: agreement.createdAt.toISOString(), updatedAt: agreement.updatedAt.toISOString() }
}
function recorded(pass: NetworkMembershipPass | null): asserts pass is NetworkMembershipPass & { issuerOrganizationId: string } {
  if (!pass) throw new NetworkPassError('NETWORK_PASS_NOT_FOUND', 404, 'Không tìm thấy thẻ liên studio.')
  if (pass.issuerState !== 'RECORDED' || !pass.issuerOrganizationId) {
    throw new NetworkPassError('NETWORK_PASS_ISSUER_REVIEW_REQUIRED', 422, 'Thẻ lịch sử cần xác minh studio phát hành trước khi chia sẻ.')
  }
  if (pass.status !== 'ACTIVE' || pass.deletedAt !== null) throw new NetworkPassError('NETWORK_PASS_UNAVAILABLE', 422, 'Thẻ liên studio không còn hoạt động.')
}
function conflict(code: string, message: string): never { throw new NetworkPassError(code, 409, message) }

/** Signed-request authority is supplied by the server; the database rechecks it in the same transaction. */
export class NetworkPassAgreementService {
  constructor(private readonly db: PrismaClient, private readonly currencyDecimals: (currency: string) => number) {}

  private async run<T>(authority: NetworkPassAuthority, write: boolean,
    operation: (repository: NetworkPassAgreementRepository) => Promise<T>): Promise<T> {
    try {
      return await withTenantContext(authority.organizationId, async tx => {
        const repository = new NetworkPassAgreementRepository(tx)
        await repository.authorize(authority, write)
        return operation(repository)
      }, this.db, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })
    } catch (error: unknown) {
      if (error instanceof NetworkPassError) throw error
      if (!(error instanceof Error)) throw error
      const code = error.message.match(/\bNETWORK_[A-Z_]+\b/)?.[0]
      if (code === 'NETWORK_PASS_SESSION_UNAVAILABLE') throw new NetworkPassError(code, 401, 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.')
      if (code && /CONTEXT|PERMISSION|MEMBERSHIP|STUDIO_RESTRICTED|CUSTOM_ROLE|ORGANIZATION_UNAVAILABLE/.test(code)) {
        throw new NetworkPassError(code, 403, 'Bạn không có quyền quản trị thẻ liên studio trong trạng thái hiện tại.')
      }
      if (code) throw new NetworkPassError(code, 409, 'Dữ liệu thẻ hoặc thỏa thuận đã thay đổi. Vui lòng tải lại trước khi thử lại.')
      if ('code' in error && (error.code === 'P2002' || error.code === 'P2034')) {
        throw new NetworkPassError('NETWORK_PASS_CONCURRENCY_CONFLICT', 409, 'Một thao tác đồng thời đã thay đổi dữ liệu. Vui lòng tải lại.')
      }
      throw error
    }
  }

  private async replay(repository: NetworkPassAgreementRepository, authority: NetworkPassAuthority,
    commandKey: string, intentHash: string) {
    const command = await repository.command(authority.organizationId, commandKey)
    if (!command) return null
    if (command.actorId !== authority.actorId || command.intentHash !== intentHash) {
      conflict('NETWORK_PASS_COMMAND_CONFLICT', 'Mã thao tác đã được dùng cho một ý định hoặc người thực hiện khác.')
    }
    return { ...readNetworkPassCommandResult(command.result), replayed: true }
  }

  private async record(repository: NetworkPassAgreementRepository, authority: NetworkPassAuthority,
    input: { commandKey: string; operation: NetworkPassOperation; passId: string; issuerOrganizationId: string;
      partnerOrganizationId: string | null; agreementId: string | null; expectedVersion: number; version: number;
      previousStatus: NetworkAgreementStatus | null; status: NetworkAgreementStatus | null; termsHash: string | null;
      reason: string | null; intentHash: string; intentSnapshot: Prisma.InputJsonObject }): Promise<NetworkPassCommandResult> {
    const commandId = randomUUID()
    const result: NetworkPassCommandResult = { commandId, commandKey: input.commandKey, organizationId: authority.organizationId,
      actorId: authority.actorId, operation: input.operation, passId: input.passId, issuerOrganizationId: input.issuerOrganizationId,
      partnerOrganizationId: input.partnerOrganizationId, agreementId: input.agreementId, status: input.status ?? 'ACTIVE',
      version: input.version, termsHash: input.termsHash, replayed: false, checkoutAvailable: false }
    await repository.tx.networkPassCommand.create({ data: {
      ...input, id: commandId, organizationId: authority.organizationId, actorId: authority.actorId,
      sessionId: authority.sessionId, result: { ...result },
    } })
    await repository.tx.auditLogBusiness.create({ data: {
      organizationId: authority.organizationId, actorId: authority.actorId, entity: 'NetworkPass', entityId: input.passId,
      action: `network.pass.${input.operation.toLowerCase()}`, after: { ...result },
      metadata: { networkPassCommandId: commandId, intentHash: input.intentHash, termsHash: input.termsHash },
    } })
    await repository.tx.outboxEvent.create({ data: {
      organizationId: authority.organizationId, eventType: 'NETWORK_PASS_GOVERNANCE_RECORDED', aggregateType: 'NETWORK_PASS',
      aggregateId: input.passId, idempotencyKey: `network-pass-command:${commandId}`, payload: { ...result },
    } })
    return result
  }

  partnerDirectory(authority: NetworkPassAuthority, rawQuery: unknown): Promise<NetworkPartnerView[]> {
    if (typeof rawQuery !== 'string' || rawQuery.trim().length < 2 || rawQuery.trim().length > 100)
      throw new NetworkPassError('NETWORK_PARTNER_SEARCH_INVALID', 400, 'Nhập từ 2 đến 100 ký tự tên hoặc địa chỉ studio.')
    const query = rawQuery.trim(), literal = query.replace(/[\\%_]/g, character => '\\' + character)
    return this.run(authority, false, repository => repository.tx.organization.findMany({
      where: { id: { not: authority.organizationId }, deletedAt: null,
        OR: [{ name: { contains: literal, mode: 'insensitive' } }, { slug: { contains: literal, mode: 'insensitive' } }] },
      select: { id: true, name: true, slug: true }, take: 20, orderBy: [{ name: 'asc' }, { id: 'asc' }],
    }))
  }

  private async organizationLabels(repository: NetworkPassAgreementRepository, identifiers: Array<string | null>): Promise<OrganizationLabels> {
    const ids = [...new Set(identifiers.filter((value): value is string => value !== null))]
    if (!ids.length) return new Map()
    // Display labels only for already-authorized pass/agreement parties, including archived history.
    const rows = await repository.tx.organization.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, slug: true } })
    return new Map(rows.map(row => [row.id, row]))
  }

  list(authority: NetworkPassAuthority) {
    return this.run(authority, false, async repository => {
      const passes = await repository.tx.networkMembershipPass.findMany({ where: { deletedAt: null, OR: [
        { issuerOrganizationId: authority.organizationId },
        { issuerState: 'LEGACY_REVIEW', network: { ownerOrgId: authority.organizationId, deletedAt: null } },
        { agreements: { some: { partnerOrganizationId: authority.organizationId } } },
      ] }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] })
      const labels = await this.organizationLabels(repository, passes.map(pass => pass.issuerOrganizationId))
      return passes.map(pass => passView(pass, labels))
    })
  }

  get(authority: NetworkPassAuthority, passId: string) {
    return this.run(authority, false, async repository => {
      const pass = await repository.pass(passId)
      if (!pass) throw new NetworkPassError('NETWORK_PASS_NOT_FOUND', 404, 'Không tìm thấy thẻ liên studio.')
      return passView(pass, await this.organizationLabels(repository, [pass.issuerOrganizationId]))
    })
  }

  create(authority: NetworkPassAuthority, raw: unknown) {
    const parsed = parseNetworkPassCreate(raw)
    const price = new Prisma.Decimal(parsed.price)
    const precision = this.currencyDecimals(parsed.currency)
    if (!Number.isInteger(precision) || precision < 0 || precision > 4 || price.decimalPlaces() > precision) {
      throw new NetworkPassError('NETWORK_PASS_PRICE_PRECISION_INVALID', 422, 'Số tiền không phù hợp với độ chính xác của tiền tệ.')
    }
    const input = { ...parsed, price: price.toFixed(4) }
    return this.run(authority, true, async repository => {
      const intentSnapshot = { schemaVersion: 1, organizationId: authority.organizationId, actorId: authority.actorId,
        operation: 'CREATE_PASS', targetId: null, input: { ...input } }
      const intentHash = await repository.hash(intentSnapshot)
      await repository.lockCommand(authority.organizationId, input.commandKey)
      const replay = await this.replay(repository, authority, input.commandKey, intentHash)
      if (replay) return replay
      await repository.tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'network-pass-network:' + authority.organizationId},0))`
      let network = await repository.tx.networkMembershipNetwork.findFirst({ where: {
        ownerOrgId: authority.organizationId, deletedAt: null,
      }, orderBy: { id: 'asc' } })
      if (!network) network = await repository.tx.networkMembershipNetwork.create({ data: {
        name: input.networkName ?? 'STUVIN partner network', ownerOrgId: authority.organizationId,
      } })
      const pass = await repository.tx.networkMembershipPass.create({ data: {
        networkId: network.id, name: input.name, description: input.description, price: input.price, currency: input.currency,
        validDays: input.validDays, credits: input.credits, status: 'ACTIVE',
      } })
      recorded(pass)
      return this.record(repository, authority, { commandKey: input.commandKey, operation: 'CREATE_PASS', passId: pass.id,
        issuerOrganizationId: pass.issuerOrganizationId, partnerOrganizationId: null, agreementId: null,
        expectedVersion: 0, version: 1, previousStatus: null, status: null, termsHash: null, reason: null, intentHash, intentSnapshot })
    })
  }

  previewTerms(authority: NetworkPassAuthority, passId: string, partnerOrganizationId: string) {
    return this.run(authority, false, async repository => {
      const pass = await repository.pass(passId); recorded(pass)
      if (pass.issuerOrganizationId !== authority.organizationId) throw new NetworkPassError('NETWORK_PASS_ISSUER_REQUIRED', 403, 'Chỉ studio phát hành được mời đối tác.')
      await repository.assertPartner(partnerOrganizationId, authority.organizationId)
      return repository.terms(passId, partnerOrganizationId)
    })
  }

  agreements(authority: NetworkPassAuthority, passId: string) {
    return this.run(authority, false, async repository => {
      if (!await repository.pass(passId)) throw new NetworkPassError('NETWORK_PASS_NOT_FOUND', 404, 'Không tìm thấy thẻ liên studio.')
      const rows = await repository.tx.networkPassAgreement.findMany({ where: { passId, OR: [
        { issuerOrganizationId: authority.organizationId }, { partnerOrganizationId: authority.organizationId },
      ] }, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }] })
      const labels = await this.organizationLabels(repository, rows.flatMap(row => [row.issuerOrganizationId, row.partnerOrganizationId]))
      return rows.map(row => agreementView(row, labels))
    })
  }

  invite(authority: NetworkPassAuthority, passId: string, raw: unknown) {
    const input = parseNetworkPassInvite(raw)
    return this.run(authority, true, async repository => {
      const intentSnapshot = { schemaVersion: 1, organizationId: authority.organizationId, actorId: authority.actorId,
        operation: 'INVITE', targetId: passId, input: { ...input } }
      const intentHash = await repository.hash(intentSnapshot)
      await repository.lockCommand(authority.organizationId, input.commandKey)
      const replay = await this.replay(repository, authority, input.commandKey, intentHash)
      if (replay) return replay
      await repository.lockPass(passId)
      const pass = await repository.pass(passId); recorded(pass)
      if (pass.issuerOrganizationId !== authority.organizationId) throw new NetworkPassError('NETWORK_PASS_ISSUER_REQUIRED', 403, 'Chỉ studio phát hành được mời đối tác.')
      await repository.assertPartner(input.partnerOrganizationId, authority.organizationId)
      const snapshot = await repository.terms(passId, input.partnerOrganizationId)
      if (snapshot.hash !== input.termsHash) conflict('NETWORK_PASS_TERMS_CONFLICT', 'Điều khoản đã thay đổi. Vui lòng xem lại trước khi gửi lời mời.')
      const existing = await repository.tx.networkPassAgreement.findUnique({ where: { passId_issuerOrganizationId_partnerOrganizationId: {
        passId, issuerOrganizationId: authority.organizationId, partnerOrganizationId: input.partnerOrganizationId,
      } } })
      if ((existing?.version ?? 0) !== input.expectedVersion) conflict('NETWORK_PASS_VERSION_CONFLICT', 'Phiên bản thỏa thuận đã thay đổi.')
      if (existing && existing.status !== 'DECLINED' && existing.status !== 'REVOKED') {
        conflict('NETWORK_PASS_TRANSITION_CONFLICT', 'Lời mời đang chờ hoặc đã được chấp thuận; không thể ghi đè điều khoản.')
      }
      const agreement = existing
        ? await repository.tx.networkPassAgreement.update({ where: { id: existing.id }, data: {
          status: 'INVITED', version: existing.version + 1, termsHash: snapshot.hash, termsSnapshot: { ...snapshot.terms },
        } })
        : await repository.tx.networkPassAgreement.create({ data: {
          passId, issuerOrganizationId: authority.organizationId, partnerOrganizationId: input.partnerOrganizationId,
          termsHash: snapshot.hash, termsSnapshot: { ...snapshot.terms }, status: 'INVITED', version: 1,
        } })
      return this.record(repository, authority, { commandKey: input.commandKey, operation: 'INVITE', passId,
        issuerOrganizationId: authority.organizationId, partnerOrganizationId: input.partnerOrganizationId, agreementId: agreement.id,
        expectedVersion: input.expectedVersion, version: agreement.version, previousStatus: existing?.status ?? null,
        status: 'INVITED', termsHash: snapshot.hash, reason: null, intentHash, intentSnapshot })
    })
  }

  decide(authority: NetworkPassAuthority, passId: string, agreementId: string, raw: unknown) {
    const input = parseNetworkPassDecision(raw)
    return this.run(authority, true, async repository => {
      const intentSnapshot = { schemaVersion: 1, organizationId: authority.organizationId, actorId: authority.actorId,
        operation: input.operation, targetId: agreementId, input: { ...input, passId } }
      const intentHash = await repository.hash(intentSnapshot)
      await repository.lockCommand(authority.organizationId, input.commandKey)
      const replay = await this.replay(repository, authority, input.commandKey, intentHash)
      if (replay) return replay
      await repository.lockPass(passId)
      const pass = await repository.pass(passId); recorded(pass)
      const agreement = await repository.agreement(passId, agreementId)
      if (!agreement) throw new NetworkPassError('NETWORK_PASS_AGREEMENT_NOT_FOUND', 404, 'Không tìm thấy thỏa thuận.')
      if (agreement.version !== input.expectedVersion) conflict('NETWORK_PASS_VERSION_CONFLICT', 'Phiên bản thỏa thuận đã thay đổi.')
      if (agreement.termsHash !== input.termsHash) conflict('NETWORK_PASS_TERMS_CONFLICT', 'Điều khoản đã thay đổi. Vui lòng xem lại trước khi quyết định.')
      const issuer = authority.organizationId === agreement.issuerOrganizationId
      const partner = authority.organizationId === agreement.partnerOrganizationId
      if ((input.operation === 'ACCEPT' || input.operation === 'DECLINE') && !partner) {
        throw new NetworkPassError('NETWORK_PASS_PARTNER_REQUIRED', 403, 'Chỉ studio nhận lời mời được chấp thuận hoặc từ chối.')
      }
      const allowed = input.operation === 'REVOKE'
        ? (issuer && (agreement.status === 'INVITED' || agreement.status === 'ACCEPTED')) || (partner && agreement.status === 'ACCEPTED')
        : partner && agreement.status === 'INVITED'
      if (!allowed) conflict('NETWORK_PASS_TRANSITION_CONFLICT', 'Không thể thực hiện quyết định trên trạng thái hiện tại.')
      const status = input.operation === 'ACCEPT' ? 'ACCEPTED' : input.operation === 'DECLINE' ? 'DECLINED' : 'REVOKED'
      const updated = await repository.tx.networkPassAgreement.update({ where: { id: agreement.id }, data: { status, version: agreement.version + 1 } })
      return this.record(repository, authority, { commandKey: input.commandKey, operation: input.operation, passId,
        issuerOrganizationId: agreement.issuerOrganizationId, partnerOrganizationId: agreement.partnerOrganizationId, agreementId,
        expectedVersion: input.expectedVersion, version: updated.version, previousStatus: agreement.status, status,
        termsHash: agreement.termsHash, reason: input.reason, intentHash, intentSnapshot })
    })
  }

  commandStatus(authority: NetworkPassAuthority, commandKey: string) {
    return this.run(authority, false, async repository => {
      const command = await repository.command(authority.organizationId, commandKey)
      if (!command) throw new NetworkPassError('NETWORK_PASS_COMMAND_NOT_FOUND', 404, 'Không tìm thấy thao tác.')
      return readNetworkPassCommandResult(command.result)
    })
  }
}
