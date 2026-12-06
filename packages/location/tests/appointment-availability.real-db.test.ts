/** Actual app-role Board/catalog/Portal booking and owned PostgreSQL; no HTTP or business service mocks. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { PrismaClient, prisma, withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import { getUserPermissions } from '@stuvin/auth'
import { PortalBookingService } from '../../portal/src/portal-booking.service.ts'
import { drainedTest } from '../../portal/tests/helpers/drained-test'
import { AppointmentAvailabilityService } from '../src/appointment-availability.service'
import { AppointmentBoardService } from '../src/appointment-board.service'
import { AppointmentBoardConfigurationService } from '../src/appointment-board-configuration.service'
import { AppointmentCatalogService } from '../src/appointment-catalog.service'
import { AppointmentQuoteService } from '../src/appointment-quote'
import type { AppointmentSlotsRequest } from '../src/appointment-availability.contract'
import type { AppointmentQuoteView } from '../src/appointment-catalog.contract'

describe('Live public appointment slots on actual tenant PostgreSQL',()=>{
  const {it,drain,track}=drainedTest(),prefix='appointment_slots_'+randomUUID().replaceAll('-',''),orgs:string[]=[],users:string[]=[]
  const catalog=new AppointmentCatalogService(),boards=new AppointmentBoardService(),configurations=new AppointmentBoardConfigurationService(),availability=new AppointmentAvailabilityService(),quotes=new AppointmentQuoteService()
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
  const windows=(startMinute=540,endMinute=720)=>Array.from({length:7},(_,index)=>({day:index+1,startMinute,endMinute}))
  async function fixture(timezone='UTC',durationMinutes=60,startMinute=540,endMinute=720,slotInterval=30){
    const org=prefix+'_'+sequence++,staff=org+'_staff',customer=org+'_customer',sessionId=staff+'_session',customerSessionId=customer+'_session';orgs.push(org);users.push(staff,customer)
    const data=await owner.$transaction(async tx=>{
      await tx.organization.create({data:{id:org,slug:org.replaceAll('_','-'),name:'STUVIN live slots fixture',timezone:'Asia/Ho_Chi_Minh'}})
      await tx.user.createMany({data:[staff,customer].map(id=>({id,email:id+'@example.invalid',name:'STUVIN live slots actor'}))})
      await tx.session.createMany({data:[{id:sessionId,userId:staff,token:randomUUID(),expiresAt:new Date(Date.now()+3600000)},{id:customerSessionId,userId:customer,token:randomUUID(),expiresAt:new Date(Date.now()+3600000)}]})
      await tx.membership.create({data:{organizationId:org,userId:staff,role:'ADMIN'}})
      await tx.featureFlag.createMany({data:['feature_appointments_enabled','feature_customer_portal_enabled'].map(key=>({organizationId:org,key,enabled:true}))})
      const buyer=await tx.customerProfile.create({data:{organizationId:org,userId:customer,fullName:'STUVIN slots customer'}})
      await tx.customerPortalAccess.create({data:{organizationId:org,userId:customer,customerProfileId:buyer.id,accessRole:'SELF'}})
      const staffProfile=await tx.staffProfile.create({data:{organizationId:org,fullName:'STUVIN slots instructor'}})
      const instructor=await tx.instructorProfile.create({data:{organizationId:org,staffProfileId:staffProfile.id,fullName:staffProfile.fullName}})
      const otherInstructor=await tx.instructorProfile.create({data:{organizationId:org,fullName:'STUVIN other slots instructor'}})
      const location=await tx.location.create({data:{organizationId:org,name:'STUVIN actual slots venue'}})
      const room=await tx.room.create({data:{organizationId:org,locationId:location.id,name:'STUVIN slots room',capacity:1}})
      const resource=await tx.resource.create({data:{organizationId:org,locationId:location.id,name:'STUVIN slots resource'}})
      return{buyer,instructor,otherInstructor,location,room,resource}
    })
    const authority={organizationId:org,userId:staff,sessionId,actorKind:'STAFF' as const},portal={organizationId:org,userId:customer,sessionId:customerSessionId,actorKind:'PORTAL' as const}
    const service=await catalog.saveService(authority,{expectedVersion:0,name:'STUVIN available appointment service',durationMinutes,price:'25.00',currency:'USD',status:'ACTIVE',isAllLocations:true,addons:[]})
    const boardId='board_'+randomUUID().replaceAll('-','')
    await boards.execute(authority,{commandKey:randomUUID(),intent:{operation:'CREATE',id:boardId,expectedVersion:0,value:{name:'STUVIN public live slots Board',slotInterval,color:'#123ABC',serviceIds:[service.offeringId]}}},'CREATE')
    const value={timezone,isPublic:true,instructors:[data.instructor,data.otherInstructor].map(row=>({id:row.id,windows:windows(startMinute,endMinute)})),locations:[{id:data.location.id,windows:windows(startMinute,endMinute)}],services:[{id:service.offeringId,windows:windows(startMinute,endMinute)}]}
    await configurations.save(authority,{commandKey:randomUUID(),intent:{boardId,expectedBoardVersion:1,expectedVersion:0,value}})
    const date=new Date(Date.now()+7*86400000).toISOString().slice(0,10)
    const request:AppointmentSlotsRequest={boardId,expectedBoardVersion:1,expectedConfigurationVersion:1,serviceId:service.id,instructorId:data.instructor.id,locationId:data.location.id,roomId:null,resourceIds:[],addons:[],date}
    return{org,staff,customer,customerSessionId,authority,portal,service,boardId,value,request,...data}
  }
  type Fixture=Awaited<ReturnType<typeof fixture>>
  const businessCounts=(f:Fixture)=>Promise.all([owner.appointmentCatalogQuote.count({where:{organizationId:f.org}}),owner.appointment.count({where:{organizationId:f.org}}),owner.invoice.count({where:{organizationId:f.org}}),owner.payment.count({where:{organizationId:f.org}}),owner.outboxEvent.count({where:{organizationId:f.org}})])
  async function quote(f:Fixture,startAt:string,selection:Partial<AppointmentSlotsRequest>={}){
    const input={...f.request,...selection}
    return quotes.create(f.portal,{boardId:input.boardId,serviceId:input.serviceId,instructorId:input.instructorId,locationId:input.locationId,roomId:input.roomId,resourceIds:input.resourceIds,addons:input.addons,startAt})
  }
  async function book(f:Fixture,value:AppointmentQuoteView){
    const ctx={organizationId:f.org,userId:f.customer,sessionId:f.customerSessionId,permissions:await withTenantContext(f.org,tx=>getUserPermissions(f.customer,f.org,tx))}
    return new PortalBookingService(prisma as unknown as TenantPrismaClient).bookAppointment(ctx,{customerProfileId:f.buyer.id,participantCustomerProfileId:f.buyer.id,offeringId:value.terms.offeringId,instructorId:value.terms.instructorId,locationId:value.terms.locationId,roomId:value.terms.roomId??undefined,resourceIds:value.terms.resourceIds,startTime:value.terms.startAt,endTime:value.terms.endAt,holdDurationSeconds:900,idempotencyKey:randomUUID(),catalogQuoteId:value.id,catalogQuoteHash:value.hash},'HELD')
  }
  it('lists the actual full-interval half-hour slots without creating quotes, bookings, invoices or outbox events',async()=>{
    const f=await fixture(),before=await businessCounts(f),result=await availability.listDay(f.portal,f.request)
    expect(result.board).toMatchObject({id:f.boardId,timezone:'UTC',version:1,configurationVersion:1,slotInterval:30})
    expect(result.durationMinutes).toBe(60);expect(result.slots.map(slot=>slot.localStart)).toEqual(['09:00','09:30','10:00','10:30','11:00'])
    expect(result.slots[0]).toEqual({startAt:f.request.date+'T09:00:00.000Z',endAt:f.request.date+'T10:00:00.000Z',localStart:'09:00',utcOffsetMinutes:0})
    expect(JSON.stringify(result)).not.toContain(f.customer);expect(JSON.stringify(result)).not.toContain(f.buyer.id)
    expect(await businessCounts(f)).toEqual(before)
  })
  it('keeps empty hours empty and rejects changed Board/config versions and private Boards',async()=>{
    const f=await fixture()
    await expect(availability.listDay(f.portal,{...f.request,expectedBoardVersion:2})).rejects.toMatchObject({code:'APPOINTMENT_BOARD_SELECTION_STALE'})
    await configurations.save(f.authority,{commandKey:randomUUID(),intent:{boardId:f.boardId,expectedBoardVersion:1,expectedVersion:1,value:{...f.value,services:[{id:f.service.offeringId,windows:[]}]}}})
    expect((await availability.listDay(f.portal,{...f.request,expectedConfigurationVersion:2})).slots).toEqual([])
    await expect(availability.listDay(f.portal,f.request)).rejects.toMatchObject({code:'APPOINTMENT_BOARD_SELECTION_STALE'})
    await configurations.save(f.authority,{commandKey:randomUUID(),intent:{boardId:f.boardId,expectedBoardVersion:1,expectedVersion:2,value:{...f.value,isPublic:false}}})
    await expect(availability.listDay(f.portal,{...f.request,expectedConfigurationVersion:3})).rejects.toMatchObject({code:'APPOINTMENT_BOARD_SELECTION_UNAVAILABLE'})
  })
  it('calculates duration from actual add-ons and excludes starts whose full duration does not fit',async()=>{
    const f=await fixture(),extra=await catalog.saveEntity(f.authority,'addons',{expectedVersion:0,name:'STUVIN slots extra',amount:'1.25',currency:'USD',durationMinutes:15}) as {id:string}
    await catalog.saveService(f.authority,{id:f.service.id,expectedVersion:f.service.version,offeringId:f.service.offeringId,offeringExpectedVersion:f.service.offeringVersion,name:'STUVIN available appointment service',durationMinutes:60,status:'ACTIVE',isAllLocations:true,addons:[{addonId:extra.id,maxQuantity:2}]})
    const result=await availability.listDay(f.portal,{...f.request,addons:[{addonId:extra.id,quantity:2}]})
    expect(result.durationMinutes).toBe(90);expect(result.slots.map(slot=>slot.localStart)).toEqual(['09:00','09:30','10:00','10:30'])
  })
  it('removes a real active hold and restores it after expiry while preserving half-open adjacency',async()=>{
    const f=await fixture(),value=await quote(f,f.request.date+'T09:00:00.000Z'),booking=await book(f,value),before=await businessCounts(f)
    expect((await availability.listDay(f.portal,f.request)).slots.map(slot=>slot.localStart)).toEqual(['10:00','10:30','11:00'])
    expect(await businessCounts(f)).toEqual(before)
    // Declared expiry fixture; the original HELD booking above uses the actual Portal service and quote guard.
    await owner.appointment.update({where:{id:booking.id},data:{holdExpiresAt:new Date(Date.now()-1000)}})
    expect((await availability.listDay(f.portal,f.request)).slots.map(slot=>slot.localStart)).toContain('09:00')
  })
  it('uses real room/resource occupancy even when the booking belongs to a different instructor',async()=>{
    const f=await fixture()
    await book(f,await quote(f,f.request.date+'T09:00:00.000Z',{instructorId:f.otherInstructor.id,roomId:f.room.id,resourceIds:[f.resource.id]}))
    expect((await availability.listDay(f.portal,f.request)).slots).toHaveLength(5)
    expect((await availability.listDay(f.portal,{...f.request,roomId:f.room.id})).slots.map(slot=>slot.localStart)).toEqual(['10:00','10:30','11:00'])
    expect((await availability.listDay(f.portal,{...f.request,resourceIds:[f.resource.id]})).slots.map(slot=>slot.localStart)).toEqual(['10:00','10:30','11:00'])
  })
  it('includes actual class session instructor/room overrides and ignores cancelled sessions',async()=>{
    const f=await fixture(),at=(hour:number)=>new Date(f.request.date+`T${hour.toString().padStart(2,'0')}:00:00.000Z`)
    const schedule=await owner.classSchedule.create({data:{organizationId:f.org,name:'STUVIN class slots conflict',instructorProfileId:f.otherInstructor.id,locationId:f.location.id,startAt:at(9),endAt:at(10),status:'SCHEDULED'}})
    const teacher=await owner.classSession.create({data:{organizationId:f.org,classScheduleId:schedule.id,startsAt:at(9),endsAt:at(10),overrideInstructorProfileId:f.instructor.id}})
    await owner.classSession.create({data:{organizationId:f.org,classScheduleId:schedule.id,startsAt:at(10),endsAt:at(11),overrideRoomId:f.room.id}})
    expect((await availability.listDay(f.portal,{...f.request,roomId:f.room.id})).slots.map(slot=>slot.localStart)).toEqual(['11:00'])
    await owner.classSession.update({where:{id:teacher.id},data:{status:'CANCELLED'}})
    expect((await availability.listDay(f.portal,f.request)).slots.map(slot=>slot.localStart)).toContain('09:00')
  })
  it('uses Board timezone across DST gaps and keeps repeated local times as distinct UTC slots',async()=>{
    const f=await fixture('America/New_York',30,60,240)
    const spring=await availability.listDay(f.portal,{...f.request,date:'2030-03-10'})
    expect(spring.slots.map(slot=>slot.localStart)).toEqual(['01:00','01:30','03:00','03:30'])
    const fall=await availability.listDay(f.portal,{...f.request,date:'2030-11-03'})
    const repeats=fall.slots.filter(slot=>slot.localStart==='01:30')
    expect(repeats.map(slot=>slot.startAt)).toEqual(['2030-11-03T05:30:00.000Z','2030-11-03T06:30:00.000Z'])
    expect(repeats.map(slot=>slot.utcOffsetMinutes)).toEqual([-240,-300])
    expect(new Set(fall.slots.map(slot=>slot.startAt)).size).toBe(fall.slots.length)
  })
  it('preserves both folds when local midnight itself repeats',async()=>{
    const f=await fixture('America/Havana',30,0,120),result=await availability.listDay(f.portal,{...f.request,date:'2030-11-03'})
    expect(result.slots.filter(slot=>slot.localStart==='00:30').map(slot=>slot.startAt)).toEqual(['2030-11-03T04:30:00.000Z','2030-11-03T05:30:00.000Z'])
  })
  it('allows a full appointment to cross local midnight if both days are explicitly open',async()=>{
    const f=await fixture('UTC',60,0,1440),result=await availability.listDay(f.portal,f.request)
    expect(result.slots.at(-1)).toMatchObject({startAt:f.request.date+'T23:30:00.000Z',endAt:new Date(Date.parse(f.request.date+'T23:30:00.000Z')+3600000).toISOString()})
  })
  for(const boundary of ['SESSION','USER','ACCESS','FEATURE']as const)it(`rejects current ${boundary} revocation without writing business state`,async()=>{
    const f=await fixture(),before=await businessCounts(f)
    if(boundary==='SESSION')await owner.session.update({where:{id:f.customerSessionId},data:{expiresAt:new Date(Date.now()-1000)}})
    if(boundary==='USER')await owner.user.update({where:{id:f.customer},data:{disabledAt:new Date()}})
    if(boundary==='ACCESS')await owner.customerPortalAccess.updateMany({where:{organizationId:f.org,userId:f.customer},data:{status:'REVOKED'}})
    if(boundary==='FEATURE')await owner.featureFlag.updateMany({where:{organizationId:f.org,key:'feature_customer_portal_enabled'},data:{enabled:false}})
    await expect(availability.listDay(f.portal,f.request)).rejects.toThrow()
    expect(await businessCounts(f)).toEqual(before)
  })
  it('rejects foreign Board/service/instructor/location selections rather than leaking another tenant schedule',async()=>{
    const f=await fixture(),foreign=await fixture()
    for(const selection of [{...f.request,boardId:foreign.boardId},{...f.request,serviceId:foreign.service.id},{...f.request,instructorId:foreign.instructor.id},{...f.request,locationId:foreign.location.id}])await expect(availability.listDay(f.portal,selection)).rejects.toThrow()
  })
  it('rejects a session that expires during an observed actual Board configuration lock wait without writing business state',async()=>{
    const f=await fixture(),before=await businessCounts(f),url=new URL(process.env.APP_DATABASE_URL!)
    url.searchParams.set('connection_limit','1')
    const app=new PrismaClient({datasourceUrl:url.toString()}),blockerClient=new PrismaClient({datasourceUrl:process.env.DATABASE_URL!})
    let release!:()=>void,signalLocked!:()=>void,rejectLocked!:(error:unknown)=>void,blockerPid=0
    const unlock=new Promise<void>(resolve=>{release=resolve}),locked=new Promise<void>((resolve,reject)=>{signalLocked=resolve;rejectLocked=reject})
    let blocker:Promise<unknown>|undefined,outcome:Promise<{accepted:true}|{accepted:false;error:unknown}>|undefined
    try{
      const runtimePid=(await app.$queryRaw<Array<{pid:number}>>`SELECT pg_backend_pid() pid`)[0]!.pid
      blocker=track(blockerClient.$transaction(async tx=>{
        blockerPid=(await tx.$queryRaw<Array<{pid:number}>>`SELECT pg_backend_pid() pid`)[0]!.pid
        // Coordination lock only; the blocker does not change configuration or any business row.
        await tx.$queryRaw`SELECT "boardId" FROM public.appointment_board_configurations WHERE "organizationId"=${f.org} AND "boardId"=${f.boardId} FOR UPDATE`
        signalLocked();await unlock
      }))
      void blocker.catch(rejectLocked)
      try{
        await locked
        // Declared session-expiry fixture is committed before the runtime takes its session SHARE lock.
        const [deadline]=await owner.$queryRaw<Array<{expiresAt:Date}>>`UPDATE public.sessions SET "expiresAt"=(clock_timestamp() AT TIME ZONE 'UTC')+interval '1200 milliseconds' WHERE id=${f.customerSessionId} AND "userId"=${f.customer} RETURNING "expiresAt"`
        expect(deadline).toBeDefined()
        outcome=track(new AppointmentAvailabilityService(app).listDay(f.portal,f.request).then(()=>({accepted:true as const}),(error:unknown)=>({accepted:false as const,error})))
        let observed=false
        while(Date.now()<deadline!.expiresAt.getTime()){
          const [row]=await owner.$queryRaw<Array<{blockers:number[];query:string}>>`SELECT pg_blocking_pids(pid) blockers,query FROM pg_stat_activity WHERE pid=${runtimePid}`
          if(row?.blockers.includes(blockerPid)){
            expect(row.query).toContain('appointment_board_configurations');observed=true;break
          }
          await new Promise(resolve=>setTimeout(resolve,10))
        }
        expect(observed,'The exact app backend must be blocked by the owned configuration lock before the session expires').toBe(true)
        while(true){
          const [row]=await owner.$queryRaw<Array<{expired:boolean}>>`SELECT "expiresAt"<=clock_timestamp() AT TIME ZONE 'UTC' expired FROM public.sessions WHERE id=${f.customerSessionId}`
          if(row!.expired)break
          await new Promise(resolve=>setTimeout(resolve,20))
        }
      }finally{
        release();await Promise.allSettled([...(blocker?[blocker]:[]),...(outcome?[outcome]:[])])
      }
      expect(outcome).toBeDefined()
      const result=await outcome!
      expect(result.accepted).toBe(false)
      if(result.accepted)throw new Error('Live availability returned after its current session expired during the Board lock wait')
      const failure=result.error as {code?:string;meta?:{message?:string}}
      expect(failure.code==='APPOINTMENT_CATALOG_SESSION_UNAVAILABLE'||(failure.code==='P2010'&&/\bAPPOINTMENT_CATALOG_SESSION_UNAVAILABLE\b/.test(failure.meta?.message??''))).toBe(true)
      expect(await businessCounts(f)).toEqual(before)
    }finally{
      release();await Promise.allSettled([...(blocker?[blocker]:[]),...(outcome?[outcome]:[])])
      await Promise.all([app.$disconnect(),blockerClient.$disconnect()])
    }
  })
  for(const durationMinutes of [60,1440]as const)it(`returns every minimum-interval full-day UTC slot at actual service duration${durationMinutes} within unchanged default deadlines`,async()=>{
    //15minutes is the minimum accepted Board interval; all seven days are explicitly open.
    const f=await fixture('UTC',durationMinutes,0,1440,15),before=await businessCounts(f),result=await availability.listDay(f.portal,f.request)
    expect(result.board.slotInterval).toBe(15);expect(result.durationMinutes).toBe(durationMinutes)
    const dayStart=Date.parse(f.request.date+'T00:00:00.000Z')
    expect(result.slots).toHaveLength(96)
    expect(result.slots.map(slot=>slot.startAt)).toEqual(Array.from({length:96},(_,index)=>new Date(dayStart+index*15*60000).toISOString()))
    for(const slot of result.slots){
      expect(slot.utcOffsetMinutes).toBe(0)
      expect(Date.parse(slot.endAt)-Date.parse(slot.startAt)).toBe(durationMinutes*60000)
    }
    expect(await businessCounts(f)).toEqual(before)
  })
  it('treats displayed slots as suggestions and admits only one actual concurrent quote binding',async()=>{
    const f=await fixture(),view=await availability.listDay(f.portal,f.request),slot=view.slots[0]!
    const [left,right]=await Promise.all([quote(f,slot.startAt),quote(f,slot.startAt)])
    const results=await Promise.allSettled([book(f,left),book(f,right)])
    expect(results.filter(result=>result.status==='fulfilled')).toHaveLength(1)
    expect(results.filter(result=>result.status==='rejected')).toHaveLength(1)
    expect(await owner.appointment.count({where:{organizationId:f.org}})).toBe(1)
    expect(await owner.appointmentCatalogQuote.count({where:{organizationId:f.org,boundAppointmentId:{not:null}}})).toBe(1)
    expect((await availability.listDay(f.portal,f.request)).slots.map(row=>row.startAt)).not.toContain(slot.startAt)
  })
})
