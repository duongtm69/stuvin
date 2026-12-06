import { readAppointmentBoardTimezones } from '../../../packages/location/src/appointment-board-timezone'
import { customerBookings } from '../lib/customer-bookings'
import { cancelPortalAppointment } from '../../../packages/portal/src/portal-appointment-cancellation'
/** Actual app-role Board/catalog/Portal booking and owned PostgreSQL; no HTTP or business service mocks. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { PrismaClient, prisma, platformPrisma, withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import { getUserPermissions } from '@stuvin/auth'
import { PortalBookingService } from '../../../packages/portal/src/portal-booking.service.ts'
import { drainedTest } from '../../../packages/portal/tests/helpers/drained-test'
import { AppointmentBoardService } from '../../../packages/location/src/appointment-board.service'
import { AppointmentBoardConfigurationService } from '../../../packages/location/src/appointment-board-configuration.service'
import { AppointmentCatalogService } from '../../../packages/location/src/appointment-catalog.service'
import { AppointmentQuoteService } from '../../../packages/location/src/appointment-quote'
import type { AppointmentSlotsRequest } from '../../../packages/location/src/appointment-availability.contract'
import type { AppointmentQuoteView } from '../../../packages/location/src/appointment-catalog.contract'

describe('STUVIN bound Board timezone through actual Portal notifications and customer read model',()=>{
  const {it,drain}=drainedTest(),prefix='appointment_board_zone_'+randomUUID().replaceAll('-',''),orgs:string[]=[],users:string[]=[]
  const catalog=new AppointmentCatalogService(),boards=new AppointmentBoardService(),configurations=new AppointmentBoardConfigurationService(),quotes=new AppointmentQuoteService()
  let owner:PrismaClient,allowed=false,sequence=0
  beforeAll(async()=>{
    const database='stuvin_web_gate_teacher_create_20261117_26',ownership='STUVIN isolated Teacher CREATE 2026-11-17; clone26 from owned tuition_reversal_20261117_24; integrated schema145'
    expect(process.env.STUVIN_BOARD_TIMEZONE_NATIVE).toBe('true');expect(process.env.TEST_USE_APP_ROLE).toBe('true')
    for(const[key,role]of Object.entries({DATABASE_URL:'stuvin',APP_DATABASE_URL:'stuvin_app',PLATFORM_DATABASE_URL:'stuvin_platform_admin'})){
      const url=new URL(process.env[key]!);expect(url.username).toBe(role);expect(url.port).toBe('5434');expect(url.pathname).toBe('/'+database);expect(['localhost','127.0.0.1']).toContain(url.hostname)
    }
    owner=new PrismaClient({datasourceUrl:process.env.DATABASE_URL!})
    expect(await owner.$queryRaw`SELECT current_database() database,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`).toEqual([{database,ownership}])
    expect(await prisma.$queryRaw`SELECT current_user role,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user`).toEqual([{role:'stuvin_app',rolsuper:false,rolbypassrls:false}])
    expect((await owner.$queryRaw<Array<{count:number}>>`SELECT count(*)::int count FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`)[0]!.count).toBe(145);allowed=true
  })
  afterAll(async()=>{
    await drain()
    try{if(allowed)await owner.$transaction(async tx=>{
      expect(orgs.every(id=>id.startsWith(prefix+'_'))).toBe(true);await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      const tables=await tx.$queryRaw<Array<{name:string}>>`SELECT c.relname name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped)`
      for(const{name}of tables){expect(name).toMatch(/^[a-z0-9_]+$/);await tx.$executeRawUnsafe(`DELETE FROM public."${name}" WHERE "organizationId"=ANY($1::text[])`,orgs)}
      await tx.session.deleteMany({where:{userId:{in:users}}});await tx.account.deleteMany({where:{userId:{in:users}}});await tx.user.deleteMany({where:{id:{in:users}}});await tx.organization.deleteMany({where:{id:{in:orgs}}})
    },{timeout:20000})}finally{await Promise.all([owner?.$disconnect(),prisma.$disconnect(),platformPrisma.$disconnect()])}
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
  async function booked(){const f=await fixture('America/New_York',60,0,1440),q=await quote(f,'2030-11-03T06:30:00.000Z'),a=await book(f,q);return{f,q,a}}
  const zones=(f:Fixture,ids:string[])=>withTenantContext(f.org,tx=>readAppointmentBoardTimezones(tx,f.org,ids))
  const page=(f:Fixture)=>customerBookings(f.customer,{organizationId:f.org,limit:50,kind:null,cursor:undefined,anchor:new Date()})
  async function assertFrozen(f:Fixture,id:string){expect((await zones(f,[id])).get(id)).toBe('America/New_York');expect((await page(f)).bookings.find(a=>a.id===id)).toMatchObject({timezone:'America/New_York',startAt:'2030-11-03T06:30:00.000Z',priceAmount:'25.0000',currency:'USD'})}
  it('uses the bound NY fold for the customer read model and actual persisted creation notifications',async()=>{
    const {f,q,a}=await booked();await assertFrozen(f,a.id)
    const rows=await owner.notification.findMany({where:{organizationId:f.org,sourceEventId:a.id}});expect(rows.length).toBeGreaterThan(0)
    for(const row of rows){expect(row.body).toContain('(America/New_York)');expect(row.body).toContain('01:30');expect(row.body).not.toContain('13:30')}
    expect((await owner.appointmentCatalogQuote.findUniqueOrThrow({where:{id:q.id}})).boundAppointmentId).toBe(a.id)
  })
  it('keeps the old timezone after a real versioned edit and uses it for cancellation notifications',async()=>{
    const {f,q,a}=await booked(),before=await owner.appointmentCatalogQuote.findUniqueOrThrow({where:{id:q.id}})
    await configurations.save(f.authority,{commandKey:randomUUID(),intent:{boardId:f.boardId,expectedBoardVersion:1,expectedVersion:1,value:{...f.value,timezone:'UTC'}}})
    await assertFrozen(f,a.id)
    const ctx={organizationId:f.org,userId:f.customer,sessionId:f.customerSessionId,permissions:await withTenantContext(f.org,tx=>getUserPermissions(f.customer,f.org,tx))}
    await cancelPortalAppointment(ctx,{appointmentId:a.id,idempotencyKey:randomUUID()})
    const notifications=await owner.notification.findMany({where:{organizationId:f.org,sourceEventId:a.id,sourceEventType:'appointment.cancelled'}});expect(notifications.length).toBeGreaterThan(0)
    expect(notifications.every(n=>n.body.includes('(America/New_York)')&&n.body.includes('01:30'))).toBe(true)
    expect(await owner.appointmentCatalogQuote.findUniqueOrThrow({where:{id:q.id}})).toEqual(before)
  })
  it('reads a bound historical timezone after the actual Board tombstone without changing commercial rows',async()=>{
    const {f,q,a}=await booked(),before=await owner.appointment.findUniqueOrThrow({where:{id:a.id}})
    await boards.execute(f.authority,{commandKey:randomUUID(),intent:{operation:'DELETE',id:f.boardId,expectedVersion:1}},'DELETE')
    expect((await owner.appointmentBoard.findFirstOrThrow({where:{organizationId:f.org,id:f.boardId}})).deletedAt).not.toBeNull()
    await assertFrozen(f,a.id);expect(await owner.appointment.findUniqueOrThrow({where:{id:a.id}})).toEqual(before)
    expect((await owner.appointmentCatalogQuote.findUniqueOrThrow({where:{id:q.id}})).snapshotHash).toBe(q.hash)
  })
  it('does not disclose another tenant through supplied appointment IDs or an organization/context mismatch',async()=>{
    const {f,a}=await booked(),other=await fixture('UTC')
    expect((await zones(other,[a.id])).size).toBe(0)
    expect((await withTenantContext(f.org,tx=>readAppointmentBoardTimezones(tx,other.org,[a.id]))).size).toBe(0)
    expect((await page(other)).bookings).toEqual([])
    await assertFrozen(f,a.id)
  })
  it('retains explicit studio time for declared historical appointments that never had a Board quote',async()=>{
    const f=await fixture(),id=f.org+'_legacy'
    // Historical fixture only: new business admission still requires a real quote.
    await owner.$transaction(async tx=>{await tx.$executeRaw`SET LOCAL session_replication_role=replica`;await tx.appointment.create({data:{id,organizationId:f.org,customerId:f.buyer.id,customerProfileId:f.buyer.id,offeringId:f.service.offeringId,instructorProfileId:f.instructor.id,locationId:f.location.id,startAt:new Date('2030-11-03T06:30:00.000Z'),endAt:new Date('2030-11-03T07:30:00.000Z'),durationMinutes:60,status:'REQUESTED',priceAmount:'25',currency:'USD'}})})
    expect((await zones(f,[id])).size).toBe(0)
    expect((await page(f)).bookings.find(a=>a.id===id)).toMatchObject({timezone:'Asia/Ho_Chi_Minh',startAt:'2030-11-03T06:30:00.000Z',priceAmount:'25.0000'})
  })
  it('fails closed on conflicting declared historical revision evidence rather than selecting a timezone',async()=>{
    const {f,q,a}=await booked(),before=await businessCounts(f)
    // A malformed legacy receipt is inserted only by the declared owner fixture;
    // real immutable command guards remain enabled for every app-role operation.
    await owner.$transaction(async tx=>{await tx.$executeRaw`SET LOCAL session_replication_role=replica`;await tx.appointmentBoardConfigurationCommand.create({data:{organizationId:f.org,actorUserId:f.staff,actorSessionId:f.authority.sessionId,commandKey:randomUUID(),boardId:f.boardId,state:'APPLIED',intent:{boardId:f.boardId,expectedBoardVersion:1,expectedVersion:0,value:{...f.value,timezone:'UTC'}},intentHash:'f'.repeat(64),result:{boardId:f.boardId,boardVersion:1,version:1,value:{...f.value,timezone:'UTC'}}}})})
    await expect(zones(f,[a.id])).rejects.toMatchObject({code:'APPOINTMENT_BOARD_TIMEZONE_UNAVAILABLE',statusCode:503})
    await expect(page(f)).rejects.toMatchObject({code:'APPOINTMENT_BOARD_TIMEZONE_UNAVAILABLE'})
    expect(await businessCounts(f)).toEqual(before)
    expect((await owner.appointmentCatalogQuote.findUniqueOrThrow({where:{id:q.id}})).snapshotHash).toBe(q.hash)
  })
  it('keeps simultaneous old and new configuration revisions distinct in one real customer page',async()=>{
    const {f,q,a}=await booked()
    await configurations.save(f.authority,{commandKey:randomUUID(),intent:{boardId:f.boardId,expectedBoardVersion:1,expectedVersion:1,value:{...f.value,timezone:'UTC'}}})
    const nextQuote=await quote(f,'2030-11-04T09:00:00.000Z'),next=await book(f,nextQuote),rows=(await page(f)).bookings
    expect(rows.find(r=>r.id===a.id)).toMatchObject({timezone:'America/New_York',startAt:'2030-11-03T06:30:00.000Z'})
    expect(rows.find(r=>r.id===next.id)).toMatchObject({timezone:'UTC',startAt:'2030-11-04T09:00:00.000Z'})
    expect((await owner.appointmentCatalogQuote.findUniqueOrThrow({where:{id:q.id}})).snapshotHash).toBe(q.hash)
    expect((await owner.appointmentCatalogQuote.findUniqueOrThrow({where:{id:nextQuote.id}})).boardConfigurationVersion).toBe(2)
  })
  it('refuses missing historical evidence instead of falling back to the current different timezone',async()=>{
    const {f,a}=await booked()
    await configurations.save(f.authority,{commandKey:randomUUID(),intent:{boardId:f.boardId,expectedBoardVersion:1,expectedVersion:1,value:{...f.value,timezone:'UTC'}}})
    await owner.$transaction(async tx=>{await tx.$executeRaw`SET LOCAL session_replication_role=replica`;const commands=await tx.appointmentBoardConfigurationCommand.findMany({where:{organizationId:f.org,boardId:f.boardId,state:'APPLIED'}});const old=commands.filter(c=>(c.result as {version?:number}).version===1);expect(old.length).toBe(1);expect((await tx.appointmentBoardConfigurationCommand.deleteMany({where:{organizationId:f.org,actorUserId:old[0]!.actorUserId,commandKey:old[0]!.commandKey}})).count).toBe(1)})
    await expect(zones(f,[a.id])).rejects.toMatchObject({code:'APPOINTMENT_BOARD_TIMEZONE_UNAVAILABLE'})
    expect((await owner.appointmentBoardConfiguration.findFirstOrThrow({where:{organizationId:f.org,boardId:f.boardId}})).timezone).toBe('UTC')
  })
})
