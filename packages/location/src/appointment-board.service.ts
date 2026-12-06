import { Prisma, prisma, withTenantContext, type PrismaClient } from '@stuvin/db'
import { AppointmentCatalogError, type CatalogAuthority } from './appointment-catalog.contract.ts'
import {
  parseAppointmentBoardCommand, parseAppointmentBoardCommandKey, readAppointmentBoard,
  readAppointmentBoardDisposition, type AppointmentBoardCommand, type AppointmentBoardDisposition,
  type AppointmentBoardIntent, type AppointmentBoardView, type AppointmentBoardServiceOption,
} from './appointment-board.contract.ts'

type Tx = Prisma.TransactionClient
type StoredCommand = { state: string; commandKey: string; intent: Prisma.JsonValue; intentHash: string; result: Prisma.JsonValue }

/** Board state, its exact intent, command outcome and audit commit in one app-role tenant transaction. */
export class AppointmentBoardService {
  constructor(private readonly db: PrismaClient = prisma) {}

  private async transaction<T>(ctx: CatalogAuthority, permission: 'appointment.read' | 'appointment.manage' | 'appointment.history', run: (tx: Tx) => Promise<T>) {
    if (ctx.actorKind !== 'STAFF' || !ctx.organizationId || !ctx.userId || !ctx.sessionId)
      throw new AppointmentCatalogError('APPOINTMENT_BOARD_STAFF_REQUIRED', 403, 'Chỉ nhân sự có quyền được quản lý bảng lịch.')
    return withTenantContext(ctx.organizationId, async tx => {
      await tx.$executeRaw`SELECT set_config('app.current_user_id',${ctx.userId},true),set_config('app.current_session_id',${ctx.sessionId},true)`
      await tx.$queryRaw`SELECT public.stuvin_appointment_board_actor(${permission})`
      const result = await run(tx)
      // The actual expiry is evaluated again after command, board and offering lock waits.
      await tx.$queryRaw`SELECT public.stuvin_appointment_board_actor(${permission})`
      return result
    }, this.db, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })
  }

  async list(ctx: CatalogAuthority): Promise<AppointmentBoardView[]> {
    return this.transaction(ctx, 'appointment.read', async tx => {
      const rows = await tx.$queryRaw<Array<{ value: Prisma.JsonValue }>>`
        SELECT public.stuvin_appointment_board_result(${ctx.organizationId},id) AS value
        FROM public.appointment_boards WHERE "organizationId"=${ctx.organizationId} AND "deletedAt" IS NULL
        ORDER BY name COLLATE "C",id COLLATE "C"`
      return rows.map(row => readAppointmentBoard(row.value))
    })
  }
  /** Preserve actual names for archived/deleted assignments so an operator can review and remove them. */
  async listServices(ctx: CatalogAuthority): Promise<AppointmentBoardServiceOption[]> {
    return this.transaction(ctx, 'appointment.read', async tx => {
      const rows = await tx.offering.findMany({where:{organizationId:ctx.organizationId,type:'SERVICE'},
        select:{id:true,name:true,status:true,deletedAt:true},orderBy:[{name:'asc'},{id:'asc'}]})
      return rows.map(row => ({id:row.id,name:row.name,active:row.status==='ACTIVE'&&row.deletedAt===null}))
    })
  }

  private disposition(row: StoredCommand): AppointmentBoardDisposition {
    return readAppointmentBoardDisposition({ state: row.state, commandKey: row.commandKey, intent: row.intent,
      ...(row.state === 'APPLIED' ? { board: row.result } : {}) })
  }

  async lookup(ctx: CatalogAuthority, rawKey: unknown): Promise<AppointmentBoardDisposition> {
    const commandKey = parseAppointmentBoardCommandKey(rawKey)
    return this.transaction(ctx, 'appointment.history', async tx => {
      const row = await tx.appointmentBoardCommand.findUnique({ where: { organizationId_actorUserId_commandKey: {
        organizationId: ctx.organizationId, actorUserId: ctx.userId, commandKey,
      } } })
      return row ? this.disposition(row) : { state: 'UNKNOWN', commandKey }
    })
  }

  private async commandContext(tx: Tx, ctx: CatalogAuthority, command: AppointmentBoardCommand) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([ctx.organizationId, ctx.userId, command.commandKey])},0))`
    const intent = JSON.stringify(command.intent)
    await tx.$executeRaw`SELECT set_config('app.appointment_board_command_key',${command.commandKey},true),set_config('app.appointment_board_intent',${intent},true)`
    const [digest] = await tx.$queryRaw<Array<{ hash: string }>>`SELECT public.stuvin_appointment_quote_hash(${intent}::jsonb) AS hash`
    if (!digest) throw new AppointmentCatalogError('APPOINTMENT_BOARD_UNAVAILABLE', 503, 'Chưa đối chiếu được yêu cầu bảng lịch.')
    const row = await tx.appointmentBoardCommand.findUnique({ where: { organizationId_actorUserId_commandKey: {
      organizationId: ctx.organizationId, actorUserId: ctx.userId, commandKey: command.commandKey,
    } } })
    if (row && row.intentHash !== digest.hash)
      throw new AppointmentCatalogError('APPOINTMENT_BOARD_COMMAND_CONFLICT', 409, 'Mã yêu cầu đã dùng cho thay đổi khác. Vui lòng đối chiếu kết quả trước.')
    return { existing: row, intentHash: digest.hash }
  }

  private async record(tx: Tx, ctx: CatalogAuthority, command: AppointmentBoardCommand, intentHash: string, board: AppointmentBoardView | null) {
    const row = await tx.appointmentBoardCommand.create({ data: {
      organizationId: ctx.organizationId, actorUserId: ctx.userId, actorSessionId: ctx.sessionId,
      commandKey: command.commandKey, boardId: command.intent.id, operation: command.intent.operation,
      state: board ? 'APPLIED' : 'CLOSED', intent: command.intent as unknown as Prisma.InputJsonValue, intentHash,
      result: board ? board as unknown as Prisma.InputJsonValue : Prisma.JsonNull,
    } })
    return this.disposition(row)
  }

  /** Closing an unknown intent serializes with a late execution; a closed key can never mutate a board. */
  async close(ctx: CatalogAuthority, raw: unknown): Promise<AppointmentBoardDisposition> {
    const command = parseAppointmentBoardCommand(raw)
    return this.transaction(ctx, 'appointment.history', async tx => {
      const { existing, intentHash } = await this.commandContext(tx, ctx, command)
      return existing ? this.disposition(existing) : this.record(tx, ctx, command, intentHash, null)
    })
  }

  private async services(tx: Tx, ctx: CatalogAuthority, intent: AppointmentBoardIntent) {
    if (intent.operation === 'DELETE' || intent.value.serviceIds.length === 0) return
    const ids = intent.value.serviceIds
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.offerings
      WHERE "organizationId"=${ctx.organizationId} AND id=ANY(${ids}::text[]) AND type='SERVICE' AND status='ACTIVE' AND "deletedAt" IS NULL
      ORDER BY id COLLATE "C" FOR SHARE`
    if (rows.length !== ids.length)
      throw new AppointmentCatalogError('APPOINTMENT_BOARD_SERVICE_UNAVAILABLE', 422, 'Có dịch vụ không thuộc studio hoặc không còn hoạt động. Vui lòng chọn lại.')
  }

  async execute(ctx: CatalogAuthority, raw: unknown, operation: AppointmentBoardIntent['operation']): Promise<AppointmentBoardDisposition> {
    const command = parseAppointmentBoardCommand(raw), { intent } = command
    if (intent.operation !== operation)
      throw new AppointmentCatalogError('APPOINTMENT_BOARD_INPUT_INVALID', 400, 'Thao tác không khớp yêu cầu bảng lịch.')
    return this.transaction(ctx, 'appointment.manage', async tx => {
      const { existing, intentHash } = await this.commandContext(tx, ctx, command)
      if (existing) return this.disposition(existing)
      const [found] = await tx.$queryRaw<Array<{ version: number; deletedAt: Date | null }>>`
        SELECT version,"deletedAt" FROM public.appointment_boards WHERE "organizationId"=${ctx.organizationId} AND id=${intent.id} FOR UPDATE`
      if (intent.operation === 'CREATE' ? !!found : !found || !!found.deletedAt || found.version !== intent.expectedVersion)
        throw new AppointmentCatalogError('APPOINTMENT_BOARD_VERSION_CONFLICT', 409, 'Bảng lịch đã thay đổi. Hãy đối chiếu và tải lại trước khi sửa.')
      await this.services(tx, ctx, intent)
      const key = { organizationId: ctx.organizationId, id: intent.id }
      const evidence = { lastCommandKey: command.commandKey, lastActorUserId: ctx.userId }
      if (intent.operation === 'CREATE') {
        await tx.appointmentBoard.create({ data: { ...key, name: intent.value.name, slotInterval: intent.value.slotInterval,
          color: intent.value.color, ...evidence } })
      } else {
        const fields = intent.operation === 'UPDATE'
          ? { name: intent.value.name, slotInterval: intent.value.slotInterval, color: intent.value.color }
          : { deletedAt: new Date() }
        await tx.appointmentBoard.update({ where: { organizationId_id: key }, data: { ...fields, ...evidence, version: { increment: 1 } } })
      }
      if (intent.operation !== 'DELETE') {
        await tx.appointmentBoardService.deleteMany({ where: { organizationId: ctx.organizationId, boardId: intent.id,
          offeringId: { notIn: intent.value.serviceIds } } })
        const current = await tx.appointmentBoardService.findMany({ where: { organizationId: ctx.organizationId, boardId: intent.id }, select: { offeringId: true } })
        const retained = new Set(current.map(row => row.offeringId))
        const added = intent.value.serviceIds.filter(id => !retained.has(id))
        if (added.length) await tx.appointmentBoardService.createMany({ data: added.map(offeringId => ({ organizationId: ctx.organizationId, boardId: intent.id, offeringId })) })
      }
      const [row] = await tx.$queryRaw<Array<{ value: Prisma.JsonValue }>>`SELECT public.stuvin_appointment_board_result(${ctx.organizationId},${intent.id}) AS value`
      if (!row) throw new AppointmentCatalogError('APPOINTMENT_BOARD_UNAVAILABLE', 503, 'Chưa đọc được kết quả bảng lịch.')
      return this.record(tx, ctx, command, intentHash, readAppointmentBoard(row.value))
    })
  }
}
