import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { PrismaClient, prisma, withTenantContext } from '@stuvin/db'
import { AppointmentBoardService } from '../src/appointment-board.service.ts'
import { AppointmentCatalogService } from '../src/appointment-catalog.service.ts'
import { parseAppointmentBoardCommand, type AppointmentBoardCommand } from '../src/appointment-board.contract.ts'
import type { CatalogAuthority } from '../src/appointment-catalog.contract.ts'
import { drainedTest } from '../../portal/tests/helpers/drained-test.ts'

const database = 'stuvin_web_gate_appointment_catalog_boards_20261102_22'
const ownership = 'STUVIN isolated appointment catalog boards 2026-11-02; clone22 from owned appointment_catalog_20261102_21; baseline schema137'
describe('Appointment boards through the actual app role and owned PostgreSQL', () => {
  const { it, drain } = drainedTest(), prefix = `board_native_${randomUUID().replaceAll('-', '')}`
  const organizations: string[] = [], users: string[] = [], boards = new AppointmentBoardService()
  let owner: PrismaClient, allowed = false, sequence = 0
  beforeAll(async () => {
    expect(process.env.TEST_USE_APP_ROLE).toBe('true')
    for (const [key, role] of Object.entries({ DATABASE_URL: 'stuvin', APP_DATABASE_URL: 'stuvin_app', PLATFORM_DATABASE_URL: 'stuvin_platform_admin' })) {
      const url = new URL(process.env[key]!)
      expect(url.username).toBe(role); expect(url.pathname).toBe('/' + database); expect(url.port).toBe('5434')
      expect(['localhost', '127.0.0.1']).toContain(url.hostname)
    }
    owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! })
    expect(await owner.$queryRaw`SELECT current_database() database,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`).toEqual([{ database, ownership }])
    expect(await prisma.$queryRaw`SELECT current_user role,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user`).toEqual([{ role: 'stuvin_app', rolsuper: false, rolbypassrls: false }])
    expect((await owner.$queryRaw<Array<{count:number}>>`SELECT count(*)::int count FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`)[0]!.count).toBe(142)
    allowed = true
  })
  afterAll(async () => {
    await drain()
    try { if (allowed && organizations.length) await owner.$transaction(async tx => {
      expect(organizations.every(id => id.startsWith(prefix + '_'))).toBe(true)
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      const tables = await tx.$queryRaw<Array<{name:string}>>`SELECT c.relname name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped)`
      for (const {name} of tables) { expect(name).toMatch(/^[a-z0-9_]+$/); await tx.$executeRawUnsafe(`DELETE FROM public."${name}" WHERE "organizationId"=ANY($1::text[])`, organizations) }
      await tx.session.deleteMany({where:{userId:{in:users}}}); await tx.account.deleteMany({where:{userId:{in:users}}})
      await tx.user.deleteMany({where:{id:{in:users}}}); await tx.organization.deleteMany({where:{id:{in:organizations}}})
    }, {timeout:20000}) } finally { await Promise.all([owner?.$disconnect(), prisma.$disconnect()]) }
  })
  async function fixture(role: 'ADMIN' | 'FRONT_DESK' = 'ADMIN') {
    const org = `${prefix}_${sequence++}`, userId = org + '_actor', sessionId = org + '_session'
    organizations.push(org); users.push(userId)
    const offering = await owner.$transaction(async tx => {
      await tx.organization.create({data:{id:org,slug:org,name:'STUVIN real board fixture',settings:{retained:'STUVIN unrelated configuration'}}})
      await tx.user.create({data:{id:userId,email:userId+'@example.invalid',name:'STUVIN board operator'}})
      await tx.session.create({data:{id:sessionId,userId,token:randomUUID(),expiresAt:new Date(Date.now()+3600000)}})
      await tx.membership.create({data:{organizationId:org,userId,role}})
      await tx.featureFlag.create({data:{organizationId:org,key:'feature_appointments_enabled',enabled:true}})
      return tx.offering.create({data:{organizationId:org,name:'STUVIN actual board service',type:'SERVICE',status:'ACTIVE'}})
    })
    const ctx: CatalogAuthority = {organizationId:org,userId,sessionId,actorKind:'STAFF'}
    return {org,userId,sessionId,ctx,offering}
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>
  function create(f: Fixture): AppointmentBoardCommand {
    return parseAppointmentBoardCommand({commandKey:randomUUID(),intent:{operation:'CREATE',id:'board_'+randomUUID().replaceAll('-',''),expectedVersion:0,
      value:{name:' STUVIN Board ',slotInterval:30,color:'#abc123',serviceIds:[f.offering.id]}}})
  }
  async function counts(f: Fixture) {
    const where = {organizationId:f.org}
    return {boards:await owner.appointmentBoard.count({where}),commands:await owner.appointmentBoardCommand.count({where}),audit:await owner.auditLogBusiness.count({where})}
  }
  it('returns a real empty list and does not fabricate boards from absent or subsequently edited settings', async () => {
    const f = await fixture(); expect(await boards.list(f.ctx)).toEqual([])
    await owner.organization.update({where:{id:f.org},data:{settings:{appointmentBoards:[{id:'board_rental',name:'Room rental'}]}}})
    expect(await boards.list(f.ctx)).toEqual([]); expect(await counts(f)).toEqual({boards:0,commands:0,audit:0})
  })
  it('commits board, tenant service links, exact command receipt and one audit together', async () => {
    const f = await fixture(), command = create(f), result = await boards.execute(f.ctx,command,'CREATE')
    expect(result.state).toBe('APPLIED'); if (result.state !== 'APPLIED') throw new Error('Expected actual committed receipt')
    expect(result.board).toEqual({id:command.intent.id,name:'STUVIN Board',slotInterval:30,color:'#ABC123',serviceIds:[f.offering.id],version:1,deletedAt:null})
    expect(await boards.list(f.ctx)).toEqual([result.board]); expect(await boards.lookup(f.ctx,command.commandKey)).toEqual(result)
    expect(await counts(f)).toEqual({boards:1,commands:1,audit:1})
    expect(await owner.appointmentBoardCommand.findFirst({where:{organizationId:f.org},select:{actorUserId:true,actorSessionId:true,state:true}})).toEqual({actorUserId:f.userId,actorSessionId:f.sessionId,state:'APPLIED'})
    expect((await owner.organization.findUniqueOrThrow({where:{id:f.org}})).settings).toEqual({retained:'STUVIN unrelated configuration'})
  })
  it('serializes concurrent retries of one intent without another board, command or audit', async () => {
    const f = await fixture(), command = create(f)
    const results = await Promise.all([boards.execute(f.ctx,command,'CREATE'),boards.execute(f.ctx,command,'CREATE'),boards.execute(f.ctx,command,'CREATE')])
    expect(results[0]).toEqual(results[1]); expect(results[1]).toEqual(results[2]); expect(await counts(f)).toEqual({boards:1,commands:1,audit:1})
  })
  it('rejects reuse of a key for a different intent without overwriting the first result', async () => {
    const f = await fixture(), command = create(f), first = await boards.execute(f.ctx,command,'CREATE')
    const other = create(f); other.commandKey = command.commandKey
    await expect(boards.execute(f.ctx,other,'CREATE')).rejects.toMatchObject({code:'APPOINTMENT_BOARD_COMMAND_CONFLICT',statusCode:409})
    expect(await boards.lookup(f.ctx,command.commandKey)).toEqual(first); expect(await counts(f)).toEqual({boards:1,commands:1,audit:1})
  })
  it('uses optimistic versions so simultaneous edits cannot overwrite one another', async () => {
    const f = await fixture(), command = create(f), initial = await boards.execute(f.ctx,command,'CREATE')
    if (initial.state !== 'APPLIED' || command.intent.operation !== 'CREATE') throw new Error('Expected board')
    const value = command.intent.value
    const update = (name: string) => parseAppointmentBoardCommand({commandKey:randomUUID(),intent:{operation:'UPDATE',id:initial.board.id,expectedVersion:1,value:{...value,name}}})
    const results = await Promise.allSettled([boards.execute(f.ctx,update('STUVIN edit A'),'UPDATE'),boards.execute(f.ctx,update('STUVIN edit B'),'UPDATE')])
    expect(results.filter(row=>row.status==='fulfilled')).toHaveLength(1)
    const failed = results.find(row=>row.status==='rejected'); expect(failed?.status==='rejected'&&failed.reason).toMatchObject({code:'APPOINTMENT_BOARD_VERSION_CONFLICT',statusCode:409})
    expect((await boards.list(f.ctx))[0]!.version).toBe(2); expect(await counts(f)).toEqual({boards:1,commands:2,audit:2})
  })
  it('closes an unknown intent so a later request with that same key cannot create a board', async () => {
    const f = await fixture(), command = create(f)
    expect(await boards.lookup(f.ctx,command.commandKey)).toEqual({state:'UNKNOWN',commandKey:command.commandKey})
    const closed = await boards.close(f.ctx,command); expect(closed.state).toBe('CLOSED')
    expect(await boards.execute(f.ctx,command,'CREATE')).toEqual(closed); expect(await counts(f)).toEqual({boards:0,commands:1,audit:1})
  })
  it('resolves close versus late execution as one immutable outcome', async () => {
    const f = await fixture(), command = create(f)
    const [closed, executed] = await Promise.all([boards.close(f.ctx,command),boards.execute(f.ctx,command,'CREATE')])
    expect(closed).toEqual(executed); expect(await boards.lookup(f.ctx,command.commandKey)).toEqual(closed)
    expect(await counts(f)).toEqual({boards:closed.state==='APPLIED'?1:0,commands:1,audit:1})
  })
  it('keeps a removed board and receipt while the visible list stays empty, including retry', async () => {
    const f = await fixture(), command = create(f); await boards.execute(f.ctx,command,'CREATE')
    const remove = parseAppointmentBoardCommand({commandKey:randomUUID(),intent:{operation:'DELETE',id:command.intent.id,expectedVersion:1}})
    const result = await boards.execute(f.ctx,remove,'DELETE'); expect(result.state).toBe('APPLIED')
    if (result.state !== 'APPLIED') throw new Error('Expected removal receipt')
    expect(result.board.deletedAt).not.toBeNull(); expect(result.board.version).toBe(2)
    expect(await boards.execute(f.ctx,remove,'DELETE')).toEqual(result); expect(await boards.list(f.ctx)).toEqual([])
    expect((await owner.appointmentBoard.findUniqueOrThrow({where:{organizationId_id:{organizationId:f.org,id:command.intent.id}}})).deletedBy).toBe(f.userId)
    expect(await counts(f)).toEqual({boards:1,commands:2,audit:2})
  })
  it('never accepts a foreign, archived or non-service assignment', async () => {
    const f = await fixture(), foreign = await fixture(), command = create(f)
    if (command.intent.operation !== 'CREATE') throw new Error('Expected create')
    const base = command.intent.value
    const classOffering = await owner.offering.create({data:{organizationId:f.org,name:'STUVIN class offering',type:'CLASS',status:'ACTIVE'}})
    for (const id of [foreign.offering.id,classOffering.id]) await expect(boards.execute(f.ctx,{...command,intent:{...command.intent,value:{...base,serviceIds:[id]}}},'CREATE')).rejects.toMatchObject({code:'APPOINTMENT_BOARD_SERVICE_UNAVAILABLE',statusCode:422})
    await owner.offering.update({where:{id:f.offering.id},data:{status:'ARCHIVED'}})
    await expect(boards.execute(f.ctx,command,'CREATE')).rejects.toMatchObject({code:'APPOINTMENT_BOARD_SERVICE_UNAVAILABLE',statusCode:422})
    expect(await counts(f)).toEqual({boards:0,commands:0,audit:0})
  })
  it('requires live write permission but permits read-only staff to read actual boards', async () => {
    const f = await fixture('FRONT_DESK'), command = create(f)
    expect(await boards.list(f.ctx)).toEqual([])
    await expect(boards.execute(f.ctx,command,'CREATE')).rejects.toThrow(/APPOINTMENT_CATALOG_PERMISSION_REQUIRED/)
    await owner.organization.update({where:{id:f.org},data:{settings:{roleOverrides:{FRONT_DESK:['appointment.read','appointment.manage']}}}})
    expect((await boards.execute(f.ctx,command,'CREATE')).state).toBe('APPLIED')
    await owner.organization.update({where:{id:f.org},data:{settings:{roleOverrides:{FRONT_DESK:['appointment.read']}}}})
    await expect(boards.execute(f.ctx,create(f),'CREATE')).rejects.toThrow(/APPOINTMENT_CATALOG_PERMISSION_REQUIRED/)
    expect(await counts(f)).toEqual({boards:1,commands:1,audit:1})
  })
  it('rejects expired, disabled and revoked actors and retains history closure when the feature is disabled', async () => {
    const f = await fixture(), command = create(f)
    await owner.session.update({where:{id:f.sessionId},data:{expiresAt:new Date(Date.now()-1000)}})
    await expect(boards.execute(f.ctx,command,'CREATE')).rejects.toThrow(/APPOINTMENT_CATALOG_SESSION_UNAVAILABLE/)
    await owner.session.update({where:{id:f.sessionId},data:{expiresAt:new Date(Date.now()+3600000)}})
    await owner.user.update({where:{id:f.userId},data:{disabledAt:new Date()}})
    await expect(boards.execute(f.ctx,command,'CREATE')).rejects.toThrow(/APPOINTMENT_CATALOG_SESSION_UNAVAILABLE/)
    await owner.user.update({where:{id:f.userId},data:{disabledAt:null}})
    await owner.membership.updateMany({where:{organizationId:f.org,userId:f.userId},data:{deletedAt:new Date()}})
    await expect(boards.execute(f.ctx,command,'CREATE')).rejects.toThrow(/APPOINTMENT_CATALOG_MEMBERSHIP_UNAVAILABLE/)
    await owner.membership.updateMany({where:{organizationId:f.org,userId:f.userId},data:{deletedAt:null}})
    await owner.featureFlag.updateMany({where:{organizationId:f.org,key:'feature_appointments_enabled'},data:{enabled:false}})
    await expect(boards.execute(f.ctx,command,'CREATE')).rejects.toThrow(/APPOINTMENT_CATALOG_FEATURE_DISABLED/)
    expect((await boards.close(f.ctx,command)).state).toBe('CLOSED'); expect(await counts(f)).toEqual({boards:0,commands:1,audit:1})
  })
  it('uses tenant RLS and does not disclose another actor command', async () => {
    const f = await fixture(), foreign = await fixture(), command = create(f); await boards.execute(f.ctx,command,'CREATE')
    expect(await boards.lookup(foreign.ctx,command.commandKey)).toEqual({state:'UNKNOWN',commandKey:command.commandKey})
    expect(await withTenantContext(foreign.org,tx=>tx.appointmentBoard.findMany({where:{organizationId:f.org}}))).toEqual([])
    expect(await prisma.appointmentBoard.findMany()).toEqual([])
    const other = f.org + '_other', sessionId = other + '_session'; users.push(other)
    await owner.user.create({data:{id:other,email:other+'@example.invalid',name:'STUVIN other board operator'}})
    await owner.session.create({data:{id:sessionId,userId:other,token:randomUUID(),expiresAt:new Date(Date.now()+3600000)}})
    await owner.membership.create({data:{organizationId:f.org,userId:other,role:'ADMIN'}})
    const otherActor = {...f.ctx,userId:other,sessionId}
    expect(await boards.lookup(otherActor,command.commandKey)).toEqual({state:'UNKNOWN',commandKey:command.commandKey})
    expect(await boards.list(otherActor)).toHaveLength(1)
    await expect(new AppointmentBoardService(owner).list(f.ctx)).rejects.toThrow(/APPOINTMENT_BOARD_CONTEXT_REQUIRED/)
  })
  it('requires deferred command evidence and forbids command updates/deletes through the app role', async () => {
    const f = await fixture(), command = create(f)
    await expect(withTenantContext(f.org,async tx=>{
      await tx.$executeRaw`SELECT set_config('app.current_user_id',${f.userId},true),set_config('app.current_session_id',${f.sessionId},true),set_config('app.appointment_board_command_key',${command.commandKey},true),set_config('app.appointment_board_intent',${JSON.stringify(command.intent)},true)`
      await tx.$queryRaw`SELECT public.stuvin_appointment_board_actor('appointment.manage')`
      await tx.appointmentBoard.create({data:{organizationId:f.org,id:command.intent.id,name:'STUVIN Board',slotInterval:30,color:'#ABC123',lastCommandKey:command.commandKey,lastActorUserId:f.userId}})
      await tx.$executeRawUnsafe('SET CONSTRAINTS appointment_board_has_command IMMEDIATE')
    })).rejects.toThrow(/APPOINTMENT_BOARD_EVIDENCE_REQUIRED/)
    expect(await counts(f)).toEqual({boards:0,commands:0,audit:0})
    await boards.execute(f.ctx,command,'CREATE')
    for (const sql of ['UPDATE appointment_board_commands SET state=state','DELETE FROM appointment_board_commands'])
      await expect(withTenantContext(f.org,tx=>tx.$executeRawUnsafe(sql))).rejects.toThrow(/permission denied/)
    expect(await counts(f)).toEqual({boards:1,commands:1,audit:1})
  })
  it('serializes catalog configuration and board changes without losing either result', async () => {
    const f = await fixture(), command = create(f)
    const results = await Promise.all([
      boards.execute(f.ctx,command,'CREATE'),
      new AppointmentCatalogService().saveEntity(f.ctx,'categories',{expectedVersion:0,name:'STUVIN actual concurrent category',color:'#123ABC'}),
    ])
    expect(results[0].state).toBe('APPLIED'); expect(await owner.appointmentCatalogCategory.count({where:{organizationId:f.org}})).toBe(1)
    expect((await boards.list(f.ctx))[0]!.id).toBe(command.intent.id)
  })
  it('rechecks actual session expiry after waiting on the organization configuration lock', async () => {
    const f = await fixture(), command = create(f), blocker = new PrismaClient({datasourceUrl:process.env.DATABASE_URL!})
    await owner.session.update({where:{id:f.sessionId},data:{expiresAt:new Date(Date.now()+1500)}})
    let held!: () => void, release!: () => void
    const acquired = new Promise<void>(resolve=>{held=resolve}), hold = new Promise<void>(resolve=>{release=resolve})
    const lock = blocker.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM organizations WHERE id=${f.org} FOR UPDATE`;held();await hold},{timeout:20000})
    await acquired
    const pending = boards.execute(f.ctx,command,'CREATE'), observed = pending.then(()=>null,error=>error as Error)
    try {
      const deadline = Date.now()+1000
      while (true) {
        const [waiting] = await owner.$queryRaw<Array<{count:number}>>`SELECT count(*)::int count FROM pg_stat_activity WHERE datname=current_database() AND usename='stuvin_app' AND wait_event_type='Lock' AND query LIKE '%stuvin_appointment_board_actor%'`
        if (waiting!.count>0) break
        expect(Date.now()).toBeLessThan(deadline); await new Promise(resolve=>setTimeout(resolve,10))
      }
      while (!(await owner.$queryRaw<Array<{expired:boolean}>>`SELECT "expiresAt"<=clock_timestamp() expired FROM sessions WHERE id=${f.sessionId}`)[0]!.expired)
        await new Promise(resolve=>setTimeout(resolve,25))
      release();await lock
      expect((await observed)?.message).toMatch(/APPOINTMENT_CATALOG_SESSION_UNAVAILABLE/)
      expect(await counts(f)).toEqual({boards:0,commands:0,audit:0})
    } finally {release();await Promise.allSettled([lock,pending]);await blocker.$disconnect()}
  })
  it('round-trips names of up to one hundred Unicode characters without counting surrogate pairs twice', async () => {
    const f = await fixture(), command = create(f), name = '💪'.repeat(60)
    if (command.intent.operation !== 'CREATE') throw new Error('Expected create')
    command.intent.value.name = name
    const result = await boards.execute(f.ctx,command,'CREATE')
    expect(result.state==='APPLIED'&&result.board.name).toBe(name)
    expect((await boards.list(f.ctx))[0]!.name).toBe(name)
  })
  it('rejects a Unicode-blank name through SQL even when a caller bypasses the browser parser', async () => {
    const f = await fixture(), command = create(f)
    if (command.intent.operation !== 'CREATE') throw new Error('Expected create')
    command.intent.value.name = '\u00A0'
    await expect(withTenantContext(f.org,async tx=>{
      await tx.$executeRaw`SELECT set_config('app.current_user_id',${f.userId},true),set_config('app.current_session_id',${f.sessionId},true),set_config('app.appointment_board_command_key',${command.commandKey},true),set_config('app.appointment_board_intent',${JSON.stringify(command.intent)},true)`
      await tx.$queryRaw`SELECT public.stuvin_appointment_board_actor('appointment.manage')`
      await tx.appointmentBoard.create({data:{organizationId:f.org,id:command.intent.id,name:'\u00A0',slotInterval:30,color:'#ABC123',lastCommandKey:command.commandKey,lastActorUserId:f.userId}})
    })).rejects.toThrow(/APPOINTMENT_BOARD_INPUT_INVALID/)
    expect(await counts(f)).toEqual({boards:0,commands:0,audit:0})
  })
})
