import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { Prisma, withTenantContext, type PrismaClient } from '@stuvin/db'
import {
  NetworkPassC2Error, assertNetworkPassC2ExpectedScope, networkPassC2BusinessIntent, networkPassC2CanonicalJson,
  parseNetworkPassC2Command, parseNetworkPassC2CommandKey, parseNetworkPassC2PreviewRequest,
  parseNetworkPassC2CatalogQuery, parseNetworkPassShareToken, readNetworkPassC2CommandResult,
  readNetworkPassC2CommandView, readNetworkPassC2CatalogPage, readNetworkPassEligibilityPreview,
  readNetworkPassEligibilityWorkspace, readNetworkPassPublicShareView, readNetworkPassShareLinkDelivery,
  type NetworkPassC2Authority, type NetworkPassC2CommandResult, type NetworkPassC2CommandView,
  type NetworkPassEligibilityServicePort, type NetworkPassC2CommandRecovery,
} from './network-pass-eligibility.contract'
import { NetworkPassLinkVaultError, type NetworkPassLinkVault } from './network-pass-link-vault'

const unavailable = () => new NetworkPassC2Error('NETWORK_PASS_C2_UNAVAILABLE', 503, 'Chưa hoàn tất thao tác. Kiểm tra kết quả yêu cầu đã lưu trước khi thử lại.')
const invalidResult = () => new NetworkPassC2Error('NETWORK_PASS_C2_RESULT_INVALID', 503, 'Kết quả cần được kiểm tra lại trước khi tiếp tục.')
function identifier(value: string) {
  if (!/^[A-Za-z0-9_-]{1,200}$/u.test(value)) throw new NetworkPassC2Error()
  return value
}
function one(rows: Array<{ value: unknown }>): unknown {
  if (rows.length !== 1) throw invalidResult()
  return rows[0]!.value
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidResult()
  return value as Record<string, unknown>
}
function mapError(error: unknown): never {
  if (error instanceof NetworkPassC2Error) throw error
  if (error instanceof NetworkPassLinkVaultError) throw new NetworkPassC2Error(error.code, 503, 'Chưa thể khôi phục đường dẫn chia sẻ. Vui lòng kiểm tra cấu hình và gửi lại đúng yêu cầu.')
  const candidate = error as { code?: unknown; meta?: { code?: unknown; message?: unknown; database_error?: unknown }; message?: unknown }
  const message = [candidate?.message, candidate?.meta?.message, candidate?.meta?.database_error].filter((value): value is string => typeof value === 'string').join('\n')
  const code = message.match(/\bNETWORK_[A-Z0-9_]+\b/u)?.[0]
  if (code) {
    const status = /SESSION/u.test(code) ? 401 : /CONTEXT|PERMISSION|MEMBERSHIP|ACTOR|ROLE|STUDIO_RESTRICTED|ORGANIZATION_UNAVAILABLE/u.test(code) ? 403 : /NOT_FOUND|UNAVAILABLE/u.test(code) ? 404 : 409
    throw new NetworkPassC2Error(code, status, 'Phạm vi, đường dẫn hoặc quyền truy cập đã thay đổi. Vui lòng kiểm tra lại kết quả.')
  }
  if (candidate?.code === 'P2034' || candidate?.code === 'P2028' || candidate?.meta?.code === '55P03' || candidate?.meta?.code === '40P01') throw unavailable()
  // Do not expose SQL, local catalog IDs, command bodies or encrypted delivery material.
  throw unavailable()
}

/** C2 alone configures host eligibility and unlisted links; it never takes money or grants usage. */
export class NetworkPassEligibilityService implements NetworkPassEligibilityServicePort {
  constructor(private readonly db: PrismaClient, private readonly tokenVault: () => NetworkPassLinkVault) {}

  private async run<T>(authority: NetworkPassC2Authority, write: boolean, operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      identifier(authority.organizationId); identifier(authority.actorId); identifier(authority.sessionId)
      return await withTenantContext(authority.organizationId, async tx => {
        await tx.$executeRaw`SELECT set_config('app.current_user_id',${authority.actorId},true),set_config('app.current_session_id',${authority.sessionId},true)`
        await tx.$queryRaw`SELECT public.stuvin_network_c2_fresh(${write ? 'org.settings.write' : 'org.settings.read'})`
        const result = await operation(tx)
        await tx.$queryRaw`SELECT public.stuvin_network_c2_fresh(${write ? 'org.settings.write' : 'org.settings.read'})`
        return result
      }, this.db, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })
    } catch (error) { return mapError(error) }
  }

  private async workspaceIn(tx: Prisma.TransactionClient, authority: NetworkPassC2Authority, passId: string, linksBeforeVersion?: number) {
    if (linksBeforeVersion !== undefined && (!Number.isSafeInteger(linksBeforeVersion) || linksBeforeVersion < 1 || linksBeforeVersion > 2_147_483_646)) throw new NetworkPassC2Error()
    const raw = record(one(await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_c2_read(${identifier(passId)},${linksBeforeVersion ?? null}::integer) AS value`))
    const base = { ...raw, scope: { ...authority }, targetLabels: [] }
    // Names are an authoring read-model only, separate from immutable consent hashes.
    const config = raw.config === null ? null : record(raw.config)
    const snapshot = config ? record(config.snapshot) : null
    const targets = snapshot?.targets
    if (targets !== undefined && !Array.isArray(targets)) throw invalidResult()
    const selections = (targets ?? []) as unknown[]
    if (selections.length > 100) throw invalidResult()
    const locationIds = [...new Set(selections.flatMap(value => {
      const venue = record(record(value).venueScope)
      if (venue.mode !== 'LOCATIONS') return []
      if (!Array.isArray(venue.locationIds) || venue.locationIds.length > 50) throw invalidResult()
      return venue.locationIds.map(id => identifier(String(id)))
    }))]
    const locations = locationIds.length ? await tx.location.findMany({ where: { organizationId: authority.organizationId, id: { in: locationIds } }, select: { id: true, name: true, status: true, deletedAt: true } }) : []
    const locationsById = new Map(locations.map(row => [row.id, row]))
    const locationLabels = locationIds.map(id => {
      const location = locationsById.get(id)
      return { id, name: location?.name ?? null, available: Boolean(location && location.status === 'ACTIVE' && location.deletedAt === null) }
    })
    const classIds = selections.filter(value => record(value).kind === 'CLASS_SCHEDULE').map(value => identifier(String(record(value).classScheduleId)))
    const serviceIds = selections.filter(value => record(value).kind === 'APPOINTMENT_SERVICE').map(value => identifier(String(record(value).serviceProfileId)))
    const classes = classIds.length ? await tx.classSchedule.findMany({ where: { id: { in: classIds }, organizationId: authority.organizationId }, select: { id: true, name: true, status: true, deletedAt: true } }) : []
    const services = serviceIds.length ? await tx.$queryRaw<Array<{ id: string; name: string | null; available: boolean }>>`SELECT s.id,o.name,(s.status='ACTIVE' AND o.status='ACTIVE' AND o.type='SERVICE' AND o."deletedAt" IS NULL) AS available
      FROM public.appointment_service_profiles s LEFT JOIN public.offerings o ON o.id=s."offeringId" AND o."organizationId"=s."organizationId"
      WHERE s."organizationId"=${authority.organizationId} AND s.id IN (${Prisma.join(serviceIds)})` : []
    const classLabels = new Map(classes.map(row => [row.id, { name: row.name, available: row.deletedAt === null && ['SCHEDULED', 'ONGOING'].includes(row.status) }]))
    const serviceLabels = new Map(services.map(row => [row.id, { name: row.name, available: row.available }]))
    const labels = selections.map(target => {
      const selection = record(target)
      if (selection.kind === 'CLASS_SCHEDULE') {
        const id = identifier(String(selection.classScheduleId)), label = classLabels.get(id)
        return { kind: 'CLASS_SCHEDULE' as const, id, name: label?.name ?? null, available: label?.available ?? false }
      }
      if (selection.kind !== 'APPOINTMENT_SERVICE') throw invalidResult()
      const id = identifier(String(selection.serviceProfileId)), label = serviceLabels.get(id)
      return { kind: 'APPOINTMENT_SERVICE' as const, id, name: label?.name ?? null, available: label?.available ?? false }
    })
    return readNetworkPassEligibilityWorkspace({ ...base, targetLabels: labels, locationLabels })
  }

  workspace(authority: NetworkPassC2Authority, passId: string, linksBeforeVersion?: number) {
    return this.run(authority, false, tx => this.workspaceIn(tx, authority, passId, linksBeforeVersion))
  }

  catalogPage(authority: NetworkPassC2Authority, passId: string, rawQuery: unknown) {
    const query = parseNetworkPassC2CatalogQuery(rawQuery)
    return this.run(authority, false, async tx => {
      // The SQL read revalidates local C1 participation before any local catalog query.
      const workspace = await this.workspaceIn(tx, authority, passId)
      const pattern = '%' + query.search.replace(/[\\%_]/gu, value => '\\' + value) + '%'
      const take = query.limit + 1, org = authority.organizationId
      let items: Array<Record<string, unknown>>
      if (query.kind === 'CLASS_SCHEDULE') {
        items = await tx.$queryRaw<Array<Record<string, unknown>>>`SELECT c.id,c.name,c."classType",c."isPrivate",c."deliveryMode",
          CASE WHEN c."deliveryMode"='ONLINE' THEN NULL ELSE l.id END AS "locationId",
          CASE WHEN c."deliveryMode"='ONLINE' THEN NULL ELSE l.name END AS "locationName"
          FROM public.class_schedules c
          LEFT JOIN public.rooms r ON r.id=c."roomId" AND r."organizationId"=c."organizationId" AND r.status='ACTIVE' AND r."deletedAt" IS NULL
          LEFT JOIN public.locations l ON l.id=COALESCE(c."locationId",r."locationId") AND l."organizationId"=c."organizationId" AND l.status='ACTIVE' AND l."deletedAt" IS NULL
          WHERE c."organizationId"=${org} AND c."deletedAt" IS NULL AND c.status IN ('SCHEDULED','ONGOING')
          AND c."classType" IN ('CLASS','PRIVATE_CLASS','WORKSHOP','COURSE','SEMESTER') AND c."deliveryMode" IN ('IN_PERSON','ONLINE')
          AND (c."roomId" IS NULL OR r.id IS NOT NULL) AND (c."locationId" IS NULL OR r.id IS NULL OR c."locationId"=r."locationId")
          AND (NOT (c."isPrivate" OR c."classType"='PRIVATE_CLASS') OR COALESCE(c."maxCapacity",0)>=1)
          AND (c."deliveryMode"='ONLINE' OR (l.id IS NOT NULL AND (c."roomId" IS NULL OR (r.id IS NOT NULL AND r."locationId"=l.id))))
          AND (${query.after}::text IS NULL OR c.id>${query.after}) AND c.name ILIKE ${pattern}
          ORDER BY c.id LIMIT ${take}`
      } else if (query.kind === 'APPOINTMENT_SERVICE') {
        items = await tx.$queryRaw<Array<Record<string, unknown>>>`SELECT s.id AS "serviceProfileId",s."offeringId",o.name,s.version AS "serviceVersion",o.version AS "offeringVersion",o."isAllLocations"
          FROM public.appointment_service_profiles s JOIN public.offerings o ON o.id=s."offeringId" AND o."organizationId"=s."organizationId"
          WHERE s."organizationId"=${org} AND s.status='ACTIVE' AND o.status='ACTIVE' AND o.type='SERVICE' AND o."deletedAt" IS NULL
          AND (${query.after}::text IS NULL OR s.id>${query.after}) AND o.name ILIKE ${pattern} ORDER BY s.id LIMIT ${take}`
      } else {
        if (query.serviceProfileId) {
          const eligible = await tx.$queryRaw<Array<{ id: string }>>`SELECT s.id FROM public.appointment_service_profiles s JOIN public.offerings o ON o.id=s."offeringId" AND o."organizationId"=s."organizationId"
            WHERE s.id=${query.serviceProfileId} AND s."organizationId"=${org} AND s.status='ACTIVE' AND o.status='ACTIVE' AND o.type='SERVICE' AND o."deletedAt" IS NULL`
          if (eligible.length !== 1) throw new NetworkPassC2Error('NETWORK_PASS_C2_SERVICE_UNAVAILABLE', 404, 'Dịch vụ không còn khả dụng tại studio.')
        }
        items = await tx.$queryRaw<Array<Record<string, unknown>>>`SELECT l.id,l.name FROM public.locations l
          WHERE l."organizationId"=${org} AND l.status='ACTIVE' AND l."deletedAt" IS NULL AND (${query.after}::text IS NULL OR l.id>${query.after}) AND l.name ILIKE ${pattern}
          AND (${query.serviceProfileId ?? null}::text IS NULL OR EXISTS(SELECT 1 FROM public.appointment_service_profiles s JOIN public.offerings o ON o.id=s."offeringId" AND o."organizationId"=s."organizationId"
            WHERE s.id=${query.serviceProfileId ?? null} AND s."organizationId"=${org} AND s.status='ACTIVE' AND o.status='ACTIVE' AND o.type='SERVICE' AND o."deletedAt" IS NULL
            AND (o."isAllLocations" OR EXISTS(SELECT 1 FROM public.offering_location_availabilities a WHERE a."organizationId"=${org} AND a."offeringId"=o.id AND a."locationId"=l.id)))) ORDER BY l.id LIMIT ${take}`
      }
      const hasMore = items.length > query.limit, selected = items.slice(0, query.limit)
      const last = selected.at(-1)
      const nextAfter = hasMore ? String(query.kind === 'APPOINTMENT_SERVICE' ? last?.serviceProfileId : last?.id) : null
      return readNetworkPassC2CatalogPage({ schemaVersion: 1, passId, serviceOrganizationId: org, scope: { ...authority }, binding: workspace.binding,
        kind: query.kind, items: selected, nextAfter })
    })
  }

  preview(authority: NetworkPassC2Authority, passId: string, raw: unknown) {
    const input = parseNetworkPassC2PreviewRequest(raw)
    assertNetworkPassC2ExpectedScope(authority, input.expectedScope)
    return this.run(authority, true, async tx => {
      const value = record(one(await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_c2_preview(${identifier(passId)},${JSON.stringify(input.expectedBinding)}::jsonb,${input.expectedConfigVersion}::integer,${JSON.stringify(input.targets)}::jsonb) AS value`))
      const workspace = await this.workspaceIn(tx, authority, passId)
      if ((workspace.config?.version ?? 0) !== input.expectedConfigVersion || (workspace.config?.scopeHash ?? null) !== input.expectedConfigHash) throw new NetworkPassC2Error('NETWORK_PASS_C2_VERSION_CHANGED', 409, 'Cấu hình đã thay đổi. Vui lòng xem lại trước khi xác nhận.')
      const { scopeSnapshot, ...metadata } = value
      return readNetworkPassEligibilityPreview({ ...metadata, snapshot: scopeSnapshot })
    })
  }

  private deliver(authority: NetworkPassC2Authority, raw: unknown): NetworkPassC2CommandView {
    const value = readNetworkPassC2CommandResult(raw), receipt = value.result
    if (receipt.organizationId !== authority.organizationId || receipt.actorId !== authority.actorId || receipt.serviceOrganizationId !== authority.organizationId) throw invalidResult()
    let delivery: { sharePath: string } | null = null
    if (receipt.operation === 'PUBLISH_LINK') {
      if (!value.encryptedToken) throw invalidResult()
      const token = this.tokenVault().open(JSON.stringify(value.encryptedToken), { organizationId: receipt.organizationId, actorId: receipt.actorId, commandId: receipt.commandId, linkId: receipt.link.id })
      delivery = { sharePath: '/network-passes/share/' + token }
    }
    return readNetworkPassC2CommandView({ receipt, intent: value.intent, replayed: value.replayed, delivery })
  }

  execute(authority: NetworkPassC2Authority, passId: string, raw: unknown) {
    const input = parseNetworkPassC2Command(raw), intent = networkPassC2BusinessIntent(identifier(passId), input)
    assertNetworkPassC2ExpectedScope(authority, input.expectedScope)
    return this.run(authority, true, async tx => {
      const commandId = randomUUID()
      let delivery: Record<string, unknown> | null = null
      if (input.operation === 'PUBLISH_LINK') {
        const linkId = randomUUID(), token = randomBytes(32).toString('base64url')
        delivery = { linkId, tokenDigest: createHash('sha256').update(token, 'utf8').digest('hex'),
          encryptedToken: JSON.parse(this.tokenVault().seal(token, { organizationId: authority.organizationId, actorId: authority.actorId, commandId, linkId })) as unknown }
      }
      const value = one(await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_c2_command(${commandId},${input.commandKey}::uuid,${JSON.stringify(intent)}::jsonb,${delivery === null ? null : JSON.stringify(delivery)}::jsonb) AS value`)
      const parsed = readNetworkPassC2CommandResult(value)
      const [digest] = await tx.$queryRaw<Array<{ hash: string }>>`SELECT public.stuvin_network_hash(${JSON.stringify(intent)}::jsonb) AS hash`
      if (parsed.result.passId !== passId || parsed.result.commandKey !== input.commandKey || parsed.result.intentHash !== digest?.hash || networkPassC2CanonicalJson(parsed.intent) !== networkPassC2CanonicalJson(intent)) throw invalidResult()
      return this.deliver(authority, parsed)
    })
  }

  commandStatus(authority: NetworkPassC2Authority, passId: string, commandKey: string): Promise<NetworkPassC2CommandRecovery> {
    const key = parseNetworkPassC2CommandKey(commandKey)
    return this.run(authority, false, async tx => {
      const value = one(await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_c2_recover(${identifier(passId)},${key}::uuid) AS value`)
      if (value === null) return { state: 'UNKNOWN', commandKey: key }
      const parsed: NetworkPassC2CommandResult = readNetworkPassC2CommandResult(value)
      if (parsed.result.commandKey !== key || parsed.result.passId !== passId) throw invalidResult()
      return { state: 'RECORDED', command: this.deliver(authority, parsed) }
    })
  }

  linkDelivery(authority: NetworkPassC2Authority, passId: string, linkId: string) {
    return this.run(authority, false, async tx => {
      const value = record(one(await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_c2_link_delivery(${identifier(passId)},${identifier(linkId)}) AS value`))
      if (value.organizationId !== authority.organizationId || value.linkId !== linkId || typeof value.actorId !== 'string' || typeof value.commandId !== 'string' || !value.encryptedToken) throw invalidResult()
      const token = this.tokenVault().open(JSON.stringify(value.encryptedToken), { organizationId: authority.organizationId, actorId: value.actorId, commandId: value.commandId, linkId })
      return readNetworkPassShareLinkDelivery({ sharePath: '/network-passes/share/' + token })
    })
  }

  async resolvePublicLink(rawToken: string) {
    try {
      const token = parseNetworkPassShareToken(rawToken), hash = createHash('sha256').update(token, 'utf8').digest('hex')
      return await this.db.$transaction(async tx => {
        const value = one(await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_c2_resolve_digest(${hash}) AS value`)
        return readNetworkPassPublicShareView(value ?? { available: false, checkoutAvailable: false })
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })
    } catch (error) { return mapError(error) }
  }
}
