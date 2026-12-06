/** Actual current sessions, app-role RLS, Board/catalog/quote/booking services and owned PostgreSQL. */
import {randomUUID} from 'node:crypto'
import {afterAll,beforeAll,describe,expect} from 'vitest'
import {PrismaClient,prisma,withTenantContext,createTenantDb} from '@stuvin/db'
import {getUserPermissions} from '@stuvin/auth'
import {drainedTest} from '../../portal/tests/helpers/drained-test'
import {AppointmentBoardService} from '../src/appointment-board.service'
import {AppointmentBoardConfigurationService} from '../src/appointment-board-configuration.service'
import {parseBoardConfigurationCommand,type BoardConfigurationCommand} from '../src/appointment-board-configuration.contract'
import {AppointmentCatalogService} from '../src/appointment-catalog.service'
import {AppointmentQuoteService,setAppointmentCatalogActor} from '../src/appointment-quote'
import {AppointmentService} from '../src/appointment.service'

describe('Board configuration, availability and quote binding on owned PostgreSQL',()=>{
 const {it,drain}=drainedTest(),prefix='board_config_'+randomUUID().replaceAll('-',''),orgs:string[]=[],users:string[]=[]
 const boards=new AppointmentBoardService(),configurations=new AppointmentBoardConfigurationService(),quotes=new AppointmentQuoteService()
 let owner:PrismaClient,allowed=false,sequence=0
 beforeAll(async()=>{
  const database='stuvin_web_gate_appointment_catalog_boards_20261102_22',ownership='STUVIN isolated appointment catalog boards 2026-11-02; clone22 from owned appointment_catalog_20261102_21; baseline schema137'
  expect(process.env.TEST_USE_APP_ROLE).toBe('true')
  for(const[key,role]of Object.entries({DATABASE_URL:'stuvin',APP_DATABASE_URL:'stuvin_app',PLATFORM_DATABASE_URL:'stuvin_platform_admin'})){
   const url=new URL(process.env[key]!);expect(url.username).toBe(role);expect(url.port).toBe('5434');expect(url.pathname).toBe('/'+database);expect(['localhost','127.0.0.1']).toContain(url.hostname)
  }
  owner=new PrismaClient({datasourceUrl:process.env.DATABASE_URL!})
  expect(await owner.$queryRaw`SELECT current_database() database,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`).toEqual([{database,ownership}])
  expect(await prisma.$queryRaw`SELECT current_user role,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user`).toEqual([{role:'stuvin_app',rolsuper:false,rolbypassrls:false}])
  expect((await owner.$queryRaw<Array<{count:number}>>`SELECT count(*)::int count FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`)[0]!.count).toBe(142);allowed=true
 })
 afterAll(async()=>{
  await drain()
  try{if(allowed)await owner.$transaction(async tx=>{
   expect(orgs.every(id=>id.startsWith(prefix+'_'))).toBe(true);await tx.$executeRaw`SET LOCAL session_replication_role=replica`
   const tables=await tx.$queryRaw<Array<{name:string}>>`SELECT c.relname name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped)`
   for(const{name}of tables){expect(name).toMatch(/^[a-z0-9_]+$/);await tx.$executeRawUnsafe(`DELETE FROM public."${name}" WHERE "organizationId"=ANY($1::text[])`,orgs)}
   await tx.session.deleteMany({where:{userId:{in:users}}});await tx.account.deleteMany({where:{userId:{in:users}}});await tx.user.deleteMany({where:{id:{in:users}}});await tx.organization.deleteMany({where:{id:{in:orgs}}})
  },{timeout:20000})}finally{await Promise.all([owner?.$disconnect(),prisma.$disconnect()])}
 })
 const windows=()=>Array.from({length:7},(_,index)=>({day:index+1,startMinute:0,endMinute:1440}))
 async function fixture(){
  const org=prefix+'_'+sequence++,user=org+'_actor',sessionId=user+'_session';orgs.push(org);users.push(user)
  const entities=await owner.$transaction(async tx=>{
   await tx.organization.create({data:{id:org,slug:org.replaceAll('_','-'),name:'STUVIN actual Board configuration',timezone:'Asia/Ho_Chi_Minh'}})
   await tx.user.create({data:{id:user,email:user+'@example.invalid',name:'STUVIN Board operator'}})
   await tx.session.create({data:{id:sessionId,userId:user,token:randomUUID(),expiresAt:new Date(Date.now()+3600000)}})
   await tx.membership.create({data:{organizationId:org,userId:user,role:'ADMIN'}})
   await tx.featureFlag.createMany({data:['feature_appointments_enabled','feature_customer_portal_enabled'].map(key=>({organizationId:org,key,enabled:true}))})
   const profile=await tx.customerProfile.create({data:{organizationId:org,userId:user,fullName:'STUVIN actual Board customer'}})
   await tx.customerPortalAccess.create({data:{organizationId:org,userId:user,customerProfileId:profile.id,accessRole:'SELF'}})
   const staff=await tx.staffProfile.create({data:{organizationId:org,fullName:'STUVIN assigned teacher'}})
   const instructor=await tx.instructorProfile.create({data:{organizationId:org,staffProfileId:staff.id,fullName:'STUVIN assigned teacher'}})
   const location=await tx.location.create({data:{organizationId:org,name:'STUVIN assigned venue'}})
   return{staff,instructor,location,profile}
  })
  const ctx={organizationId:org,userId:user,sessionId,actorKind:'STAFF' as const}
  const service=await new AppointmentCatalogService().saveService(ctx,{expectedVersion:0,name:'STUVIN real scheduled service',durationMinutes:60,price:'25.00',currency:'USD',status:'ACTIVE',isAllLocations:true,addons:[]})
  const offering=await owner.offering.findUniqueOrThrow({where:{id:service.offeringId}})
  const boardId='board_'+randomUUID().replaceAll('-','')
  await boards.execute(ctx,{commandKey:randomUUID(),intent:{operation:'CREATE',id:boardId,expectedVersion:0,value:{name:'STUVIN actual configured Board',slotInterval:30,color:'#123ABC',serviceIds:[offering.id]}}},'CREATE')
  const value={timezone:'Asia/Ho_Chi_Minh',isPublic:true,instructors:[{id:entities.instructor.id,windows:windows()}],locations:[{id:entities.location.id,windows:windows()}],services:[{id:offering.id,windows:windows()}]}
  const command=(expectedVersion=0):BoardConfigurationCommand=>parseBoardConfigurationCommand({commandKey:randomUUID(),intent:{boardId,expectedBoardVersion:1,expectedVersion,value}})
  const start=new Date(Date.now()+3*86400000);start.setUTCMinutes(0,0,0)
  const selection={boardId,serviceId:service.id,instructorId:entities.instructor.id,locationId:entities.location.id,roomId:null,resourceIds:[],addons:[],startAt:start.toISOString()}
  const permissions=await withTenantContext(org,tx=>getUserPermissions(user,org,tx))
  const staffContext={organizationId:org,userId:user,sessionId,role:'ADMIN',permissions}
  return{org,user,ctx,...entities,offering,service,boardId,value,command,selection,staffContext,bookings:new AppointmentService(createTenantDb(org,prisma))}
 }
 type Fixture=Awaited<ReturnType<typeof fixture>>
 const counts=async(f:Fixture)=>({configs:await owner.appointmentBoardConfiguration.count({where:{organizationId:f.org}}),commands:await owner.appointmentBoardConfigurationCommand.count({where:{organizationId:f.org}}),appointments:await owner.appointment.count({where:{organizationId:f.org}}),outbox:await owner.outboxEvent.count({where:{organizationId:f.org}})})
 const eligible=(f:Fixture,board=f.boardId,instructor=f.instructor.id,location=f.location.id,kind:'STAFF'|'PORTAL'='STAFF')=>withTenantContext(f.org,async tx=>{
  await setAppointmentCatalogActor(tx,{...f.ctx,actorKind:kind})
  const [row]=await tx.$queryRaw<Array<{value:unknown}>>`SELECT public.stuvin_board_eligibility(${board},${f.offering.id},${instructor},${location},${f.selection.startAt}::timestamptz AT TIME ZONE 'UTC',${new Date(Date.parse(f.selection.startAt)+3600000).toISOString()}::timestamptz AT TIME ZONE 'UTC',${kind}) value`
  return row?.value
 })
 it('represents absent configuration explicitly and commits exact JSONB assignments/receipt/audit together',async()=>{
  const f=await fixture();expect(await configurations.get(f.ctx,f.boardId)).toEqual({boardId:f.boardId,boardVersion:1,configuration:null})
  const command=f.command(),result=await configurations.save(f.ctx,command);expect(result).toMatchObject({state:'APPLIED',...command,configuration:{boardId:f.boardId,version:1,value:f.value}})
  expect(await configurations.lookup(f.ctx,command.commandKey)).toEqual(result)
  expect(await owner.appointmentBoardInstructor.count({where:{organizationId:f.org}})).toBe(1);expect(await owner.appointmentBoardLocation.count({where:{organizationId:f.org}})).toBe(1)
  expect(await owner.auditLogBusiness.count({where:{organizationId:f.org,action:'APPOINTMENT_BOARD_CONFIGURATION_APPLIED'}})).toBe(1)
 })
 it('serializes concurrent exact retries and closes unknown intent without a late mutation',async()=>{
  const f=await fixture(),command=f.command(),results=await Promise.all([configurations.save(f.ctx,command),configurations.save(f.ctx,command)])
  expect(results[1]).toEqual(results[0]);expect((await counts(f)).commands).toBe(1)
  const next=f.command(1);expect((await configurations.close(f.ctx,next)).state).toBe('CLOSED');expect((await configurations.save(f.ctx,next)).state).toBe('CLOSED')
  expect((await configurations.get(f.ctx,f.boardId)).configuration?.version).toBe(1)
 })
 it('rejects conflicting key/versions and Board changes without partial replacement',async()=>{
  const f=await fixture(),command=f.command();await configurations.save(f.ctx,command)
  await expect(configurations.save(f.ctx,{...command,intent:{...command.intent,value:{...f.value,isPublic:false}}})).rejects.toMatchObject({code:'APPOINTMENT_BOARD_COMMAND_CONFLICT'})
  await expect(configurations.save(f.ctx,f.command())).rejects.toMatchObject({code:'APPOINTMENT_BOARD_CONFIGURATION_CONFLICT'})
  await boards.execute(f.ctx,{commandKey:randomUUID(),intent:{operation:'UPDATE',id:f.boardId,expectedVersion:1,value:{name:'STUVIN renamed Board',slotInterval:30,color:'#123ABC',serviceIds:[f.offering.id]}}},'UPDATE')
  await expect(configurations.save(f.ctx,f.command(1))).rejects.toMatchObject({code:'APPOINTMENT_BOARD_CONFIGURATION_CONFLICT'});expect((await counts(f)).commands).toBe(1)
 })
 it('rejects foreign instructor/venue/service assignments and retains no config/command',async()=>{
  const f=await fixture(),foreign=await fixture()
  for(const value of [{...f.value,instructors:[{id:foreign.instructor.id,windows:windows()}]},{...f.value,locations:[{id:foreign.location.id,windows:windows()}]},{...f.value,services:[{id:foreign.offering.id,windows:windows()}]}]){
   const command=f.command();await expect(configurations.save(f.ctx,{...command,intent:{...command.intent,value}})).rejects.toThrow(/APPOINTMENT_BOARD_(INSTRUCTOR|LOCATION|SERVICE)_UNAVAILABLE/)
  }
  expect(await counts(f)).toEqual({configs:0,commands:0,appointments:0,outbox:0})
 })
 it('keeps assignment UPDATE and immutable-command writes unavailable to the app role',async()=>{
  const f=await fixture();await configurations.save(f.ctx,f.command())
  for(const query of ['UPDATE public.appointment_board_services SET "offeringId"="offeringId"','UPDATE public.appointment_board_instructors SET windows=windows','UPDATE public.appointment_board_configuration_commands SET result=result','DELETE FROM public.appointment_board_configuration_commands'])await expect(withTenantContext(f.org,tx=>tx.$executeRawUnsafe(query))).rejects.toThrow(/permission denied/)
 })
 it('rejects a direct raw configuration that has no corresponding immutable journal record',async()=>{
  const f=await fixture(),command=f.command()
  await expect(withTenantContext(f.org,async tx=>{
   await setAppointmentCatalogActor(tx,f.ctx,'appointment.manage')
   await tx.$executeRaw`SELECT set_config('app.board_configuration_key',${command.commandKey},true),set_config('app.board_configuration_intent',${JSON.stringify(command.intent)},true)`
   await tx.appointmentBoardConfiguration.create({data:{organizationId:f.org,boardId:f.boardId,boardVersion:1,version:1,timezone:f.value.timezone,isPublic:true,services:f.value.services,lastCommandKey:command.commandKey,lastActorUserId:f.user}})
  })).rejects.toThrow('Foreign key constraint violated on the constraint: `appointment_board_configuration_command_fk`')
  expect((await counts(f)).configs).toBe(0)
 })
 it('requires one same Board for service, instructor and venue, with current public visibility and actual opening hours',async()=>{
  const f=await fixture(),other=await owner.location.create({data:{organizationId:f.org,name:'STUVIN second venue'}})
  await configurations.save(f.ctx,f.command());expect(await eligible(f)).toMatchObject({boardId:f.boardId,boardVersion:1,configurationVersion:1})
  expect(await eligible(f,f.boardId,f.instructor.id,other.id)).toBeNull()
  const teacherB=await owner.instructorProfile.create({data:{organizationId:f.org,fullName:'STUVIN second assigned teacher'}}),boardB='board_'+randomUUID().replaceAll('-','')
  await boards.execute(f.ctx,{commandKey:randomUUID(),intent:{operation:'CREATE',id:boardB,expectedVersion:0,value:{name:'STUVIN second actual Board',slotInterval:30,color:'#123ABC',serviceIds:[f.offering.id]}}},'CREATE')
  await configurations.save(f.ctx,{commandKey:randomUUID(),intent:{boardId:boardB,expectedBoardVersion:1,expectedVersion:0,value:{...f.value,instructors:[{id:teacherB.id,windows:windows()}],locations:[{id:other.id,windows:windows()}]}}})
  expect(await eligible(f,boardB,teacherB.id,other.id)).toMatchObject({boardId:boardB})
  expect(await eligible(f,f.boardId,f.instructor.id,other.id)).toBeNull();expect(await eligible(f,boardB,f.instructor.id,other.id)).toBeNull()
  const update=f.command(1);await configurations.save(f.ctx,{...update,intent:{...update.intent,value:{...f.value,isPublic:false}}})
  expect(await eligible(f,f.boardId,f.instructor.id,f.location.id,'PORTAL')).toBeNull();expect(await eligible(f)).not.toBeNull()
  const empty=f.command(2);await configurations.save(f.ctx,{...empty,intent:{...empty.intent,value:{...f.value,services:[{id:f.offering.id,windows:[]}]}}})
  expect(await eligible(f)).toBeNull()
 })
 it('exposes actual configured Board candidates and hides empty, private and inactive assignments from portal selections',async()=>{
  const f=await fixture(),catalog=new AppointmentCatalogService()
  expect((await catalog.bookingOptions(f.ctx)).boards).toEqual([])
  await configurations.save(f.ctx,f.command())
  expect((await catalog.bookingOptions(f.ctx)).boards).toEqual([{id:f.boardId,organizationId:f.org,name:'STUVIN actual configured Board',version:1,configurationVersion:1,timezone:f.value.timezone,slotInterval:30,serviceIds:[f.offering.id],instructorIds:[f.instructor.id],locationIds:[f.location.id]}])
  expect((await catalog.bookingOptions({...f.ctx,actorKind:'PORTAL'})).boards.map(row=>row.id)).toEqual([f.boardId])
  await configurations.save(f.ctx,{commandKey:randomUUID(),intent:{...f.command(1).intent,value:{...f.value,isPublic:false}}})
  expect((await catalog.bookingOptions({...f.ctx,actorKind:'PORTAL'})).boards).toEqual([])
  expect((await catalog.bookingOptions(f.ctx)).boards.map(row=>row.id)).toEqual([f.boardId])
  await owner.staffProfile.update({where:{id:f.staff.id},data:{status:'INACTIVE'}})
  expect((await catalog.bookingOptions(f.ctx)).boards).toEqual([])
 })
 it('pins Board/config versions on a real quote and rejects board omission or configuration changes before bind',async()=>{
  const f=await fixture();await configurations.save(f.ctx,f.command())
  const quote=await quotes.create(f.ctx,f.selection);expect(quote.board).toEqual({boardId:f.boardId,boardVersion:1,configurationVersion:1})
  const {boardId:omitted,...without}=f.selection;expect(omitted).toBe(f.boardId);await expect(quotes.create(f.ctx,without)).rejects.toThrow(/APPOINTMENT_BOARD_SELECTION_REQUIRED/)
  await configurations.save(f.ctx,f.command(1));expect(await quotes.get(f.ctx,quote.id)).toMatchObject({available:false,conflictReason:'APPOINTMENT_BOARD_SELECTION_STALE'})
  await expect(f.bookings.requestAppointment(f.staffContext,{offeringId:f.offering.id,instructorProfileId:f.instructor.id,locationId:f.location.id,startAt:new Date(f.selection.startAt),durationMinutes:60,catalogQuoteId:quote.id,catalogQuoteHash:quote.hash})).rejects.toThrow(/APPOINTMENT_BOARD_SELECTION_STALE/)
  expect((await counts(f)).appointments).toBe(0);expect((await counts(f)).outbox).toBe(0)
 })
 it('does not exempt an unassigned service from Board selection, or accept off-grid local start times',async()=>{
  const f=await fixture();await configurations.save(f.ctx,f.command())
  for(const offset of [7*60000,30000])await expect(quotes.create(f.ctx,{...f.selection,startAt:new Date(Date.parse(f.selection.startAt)+offset).toISOString()})).rejects.toThrow(/APPOINTMENT_BOARD_SELECTION_UNAVAILABLE/)
  await boards.execute(f.ctx,{commandKey:randomUUID(),intent:{operation:'DELETE',id:f.boardId,expectedVersion:1}},'DELETE')
  const {boardId:removed,...without}=f.selection;expect(removed).toBe(f.boardId)
  await expect(quotes.create(f.ctx,without)).rejects.toThrow(/APPOINTMENT_BOARD_SELECTION_REQUIRED/)
  expect(await owner.appointmentCatalogQuote.count({where:{organizationId:f.org}})).toBe(0)
 })
 it('retains the bound commercial/Board snapshot when assignments change before staff confirmation',async()=>{
  const f=await fixture();await configurations.save(f.ctx,f.command());const quote=await quotes.create(f.ctx,f.selection)
  const appointment=await f.bookings.requestAppointment(f.staffContext,{offeringId:f.offering.id,instructorProfileId:f.instructor.id,locationId:f.location.id,startAt:new Date(f.selection.startAt),durationMinutes:60,catalogQuoteId:quote.id,catalogQuoteHash:quote.hash})
  const update=f.command(1);await configurations.save(f.ctx,{...update,intent:{...update.intent,value:{...f.value,instructors:[]}}})
  const confirmed=await f.bookings.confirmAppointment(f.staffContext,appointment.id,{expectedVersion:appointment.version})
  expect(confirmed.status).toBe('CONFIRMED');expect(confirmed.priceAmount?.toString()).toBe('25')
  const stored=await owner.appointmentCatalogQuote.findUniqueOrThrow({where:{id:quote.id}});expect(stored.snapshotHash).toBe(quote.hash);expect(stored.boardConfigurationVersion).toBe(1);expect(stored.boundAppointmentId).toBe(appointment.id)
 })
 it('keeps HISTORY recovery truthful for unbound stale, feature-disabled and legacy no-Board quotes',async()=>{
  const f=await fixture();await configurations.save(f.ctx,f.command());const portal={...f.ctx,actorKind:'PORTAL' as const},quote=await quotes.create(portal,f.selection)
  expect(await quotes.recoverBinding(portal,quote.id,quote.hash,null,null)).toMatchObject({state:'UNBOUND_ACTIVE',bookingEnabled:true})
  await configurations.save(f.ctx,f.command(1));expect(await quotes.recoverBinding(portal,quote.id,quote.hash,null,null)).toMatchObject({state:'UNBOUND_ACTIVE',bookingEnabled:false})
  await owner.featureFlag.updateMany({where:{organizationId:f.org,key:'feature_appointments_enabled'},data:{enabled:false}})
  expect(await quotes.recoverBinding(portal,quote.id,quote.hash,null,null)).toMatchObject({state:'UNBOUND_ACTIVE',bookingEnabled:false})
  await owner.featureFlag.updateMany({where:{organizationId:f.org,key:'feature_appointments_enabled'},data:{enabled:true}})
  // Declared legacy-row shape fixture, not a proof of a pre-upgrade payment or booking writer.
  await owner.$transaction(async tx=>{await tx.$executeRaw`SET LOCAL session_replication_role=replica`;await tx.appointmentCatalogQuote.update({where:{id:quote.id},data:{boardId:null,boardVersion:null,boardConfigurationVersion:null}})})
  expect(await quotes.get(portal,quote.id)).toMatchObject({available:false,conflictReason:'APPOINTMENT_BOARD_SELECTION_STALE'})
  expect(await quotes.recoverBinding(portal,quote.id,quote.hash,null,null)).toMatchObject({state:'UNBOUND_ACTIVE',bookingEnabled:false})
  expect(await quotes.recoverBinding(portal,quote.id,quote.hash,null,null,true)).toMatchObject({state:'UNBOUND_REVOKED'})
 })
 // Cached HTTP permissions must never authorize a later lifecycle mutation on their own.
 const lifecycleActions=['hold','confirm','reschedule','complete','cancel','decline','noShow'] as const
 for(const action of lifecycleActions)for(const revoked of ['session','membership'] as const){
  it(`rejects ${action} after current ${revoked} authority is revoked and rolls back the whole mutation`,async()=>{
   const f=await fixture();await configurations.save(f.ctx,f.command());const quote=await quotes.create(f.ctx,f.selection)
   let appointment=await f.bookings.requestAppointment(f.staffContext,{offeringId:f.offering.id,instructorProfileId:f.instructor.id,locationId:f.location.id,startAt:new Date(f.selection.startAt),durationMinutes:60,catalogQuoteId:quote.id,catalogQuoteHash:quote.hash})
   if(action==='complete'||action==='noShow')appointment=await f.bookings.confirmAppointment(f.staffContext,appointment.id,{expectedVersion:appointment.version})
   const state=async()=>({appointment:await owner.appointment.findUniqueOrThrow({where:{id:appointment.id},include:{resources:true}}),events:await owner.outboxEvent.count({where:{organizationId:f.org}}),quote:await owner.appointmentCatalogQuote.findUniqueOrThrow({where:{id:quote.id}})})
   const before=await state()
   if(revoked==='session')await owner.session.update({where:{id:f.ctx.sessionId},data:{expiresAt:new Date(Date.now()-1000)}})
   else await owner.membership.updateMany({where:{organizationId:f.org,userId:f.user},data:{deletedAt:new Date()}})
   const run=()=>{
    const version={expectedVersion:appointment.version}
    switch(action){
     case 'hold':return f.bookings.holdAppointment(f.staffContext,appointment.id,version)
     case 'confirm':return f.bookings.confirmAppointment(f.staffContext,appointment.id,version)
     case 'reschedule':return f.bookings.rescheduleAppointment(f.staffContext,appointment.id,{...version,startAt:new Date(appointment.startAt.getTime()+1800000)})
     case 'complete':return f.bookings.completeAppointment(f.staffContext,appointment.id,appointment.version)
     case 'cancel':return f.bookings.cancelAppointment(f.staffContext,appointment.id,version)
     case 'decline':return f.bookings.declineAppointment(f.staffContext,appointment.id,'STUVIN declared denial test',appointment.version)
     case 'noShow':return f.bookings.markNoShow(f.staffContext,appointment.id,appointment.version)
    }
   }
   if(revoked==='session')await expect(run()).rejects.toMatchObject({code:'APPOINTMENT_CATALOG_SESSION_UNAVAILABLE'})
   else await expect(run()).rejects.toThrow(/APPOINTMENT_CATALOG_MEMBERSHIP_UNAVAILABLE/)
   expect(await state()).toEqual(before)
  })
 }
 it('covers real DST folds/gaps, midnight and partial final minutes rather than checking only local endpoints',async()=>{
  const cover=(w:unknown,zone:string,start:string,end:string)=>withTenantContext(orgs[0]!,async tx=>{const[row]=await tx.$queryRaw<Array<{value:boolean}>>`SELECT public.stuvin_board_windows_cover(${JSON.stringify(w)}::jsonb,${zone},${start}::timestamp,${end}::timestamp) value`;return row!.value})
  expect(await cover([{day:7,startMinute:90,endMinute:120}],'America/New_York','2026-11-01 05:45','2026-11-01 06:45')).toBe(false)
  expect(await cover([{day:7,startMinute:60,endMinute:120}],'America/New_York','2026-11-01 05:45','2026-11-01 06:45')).toBe(true)
  expect(await cover([{day:7,startMinute:60,endMinute:240}],'America/New_York','2026-03-08 06:30','2026-03-08 07:30')).toBe(true)
  expect(await cover([{day:1,startMinute:0,endMinute:1440},{day:2,startMinute:0,endMinute:60}],'UTC','2026-11-02 23:30','2026-11-03 00:30')).toBe(true)
  expect(await cover([{day:1,startMinute:480,endMinute:540}],'UTC','2026-11-02 08:59:30','2026-11-02 09:00:30')).toBe(false)
 })
})
