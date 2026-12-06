/** Actual loopback HTTP, Better Auth and app-role PostgreSQL. Next headers are the only framework adapter. */
import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, prisma, platformPrisma, withTenantContext, createTenantDb } from '@stuvin/db'
import { getUserPermissions } from '@stuvin/auth'
import { parseAppointmentBoardCommand, type AppointmentBoardCommand } from '@stuvin/location/appointment-board-contract'
import { drainedTest } from '../../../packages/portal/tests/helpers/drained-test'

const { context } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks')
  return { context: new AsyncLocalStorage<Headers>() }
})
vi.mock('next/headers', () => ({ headers: async () => context.getStore() ?? new Headers() }))
import * as boardRoutes from '../app/api/appointments/boards/route'
import * as commandRoutes from '../app/api/appointments/boards/commands/route'
import { GET as serviceOptions } from '../app/api/appointments/boards/services/route'
import * as configurationRoutes from '../app/api/appointments/boards/[id]/configuration/route'
import * as configurationCommands from '../app/api/appointments/boards/configuration-commands/route'
import {GET as configurationOptions} from '../app/api/appointments/boards/configuration-options/route'
import {GET as teacherDetail} from '../app/api/teachers/[id]/route'
import {PATCH as patchAppointment} from '../app/api/appointments/[id]/route'
import {POST as appointmentAction} from '../app/api/appointments/[id]/[action]/route'
import {parseBoardConfigurationCommand} from '@stuvin/location/appointment-board-configuration-contract'
import {createApiClient} from '@stuvin/api-client'
import {AppointmentCatalogService} from '@stuvin/location/appointment-catalog'
import {AppointmentQuoteService} from '@stuvin/location/appointment-quote'
import {AppointmentService} from '@stuvin/location'

describe('Appointment Board HTTP on the owned schema142 clone', () => {
  const { it, track, drain } = drainedTest(), prefix = 'board_http_' + randomUUID().replaceAll('-', '')
  const organizations: string[] = [], users: string[] = []
  let owner: PrismaClient, server: Server, origin = '', allowed = false, sequence = 0
  beforeAll(() => track((async () => {
    const database = 'stuvin_web_gate_appointment_catalog_boards_20261102_22'
    const ownership = 'STUVIN isolated appointment catalog boards 2026-11-02; clone22 from owned appointment_catalog_20261102_21; baseline schema137'
    assert.equal(process.env.TEST_USE_APP_ROLE, 'true')
    for (const [key, role] of Object.entries({ DATABASE_URL:'stuvin', APP_DATABASE_URL:'stuvin_app', PLATFORM_DATABASE_URL:'stuvin_platform_admin' })) {
      const url = new URL(process.env[key]!)
      assert.equal(url.username, role); assert.equal(url.port, '5434'); assert.equal(url.pathname, '/' + database)
      assert.ok(['localhost','127.0.0.1'].includes(url.hostname))
    }
    owner = new PrismaClient({datasourceUrl:process.env.DATABASE_URL!})
    expect(await owner.$queryRaw`SELECT current_database() database,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`).toEqual([{database,ownership}])
    expect(await prisma.$queryRaw`SELECT current_user role,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user`).toEqual([{role:'stuvin_app',rolsuper:false,rolbypassrls:false}])
    expect((await owner.$queryRaw<Array<{count:number}>>`SELECT count(*)::int count FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`)[0]!.count).toBe(142)
    allowed = true
    server = createServer((incoming,outgoing) => {
      void track((async () => {
        const headers = new Headers()
        for (const [name,value] of Object.entries(incoming.headers)) if(value) headers.set(name,Array.isArray(value)?value.join(', '):value)
        const chunks: Buffer[] = []; for await (const chunk of incoming) chunks.push(Buffer.from(chunk))
        await context.run(headers, async () => {
          const method = incoming.method ?? 'GET', body = Buffer.concat(chunks)
          const req = new NextRequest(origin + incoming.url,{method,headers,...(method==='GET'?{}:{body})})
          const path = req.nextUrl.pathname
          let result: Response
          const configPath=/^\/api\/appointments\/boards\/([^/]+)\/configuration$/.exec(path),teacherPath=/^\/api\/teachers\/([^/]+)$/.exec(path)
          const appointmentPath=/^\/api\/appointments\/([^/]+)$/.exec(path),actionPath=/^\/api\/appointments\/([^/]+)\/([^/]+)$/.exec(path)
          if(configPath)result=await(method==='GET'?configurationRoutes.GET(req,{params:Promise.resolve({id:configPath[1]!})}):configurationRoutes.POST(req,{params:Promise.resolve({id:configPath[1]!})}))
          else if(teacherPath)result=await teacherDetail(req,{params:Promise.resolve({id:teacherPath[1]!})})
          else if(path==='/api/appointments/boards/configuration-options')result=await configurationOptions(req)
          else if(path==='/api/appointments/boards/configuration-commands')result=await(method==='GET'?configurationCommands.GET(req):configurationCommands.POST(req))
          else if(path==='/api/appointments/boards/services') result=await serviceOptions(req)
          else if(path==='/api/appointments/boards/commands') result=await (method==='GET'?commandRoutes.GET(req):commandRoutes.POST(req))
          else if(path==='/api/appointments/boards') result=await (method==='GET'?boardRoutes.GET(req):method==='POST'?boardRoutes.POST(req):method==='PATCH'?boardRoutes.PATCH(req):boardRoutes.DELETE(req))
          else if(appointmentPath&&method==='PATCH')result=await patchAppointment(req,{params:Promise.resolve({id:appointmentPath[1]!})})
          else if(actionPath&&method==='POST')result=await appointmentAction(req,{params:Promise.resolve({id:actionPath[1]!,action:actionPath[2]!})})
          else result=Response.json({error:'Not found'},{status:404})
          outgoing.writeHead(result.status,Object.fromEntries(result.headers)); outgoing.end(Buffer.from(await result.arrayBuffer()))
        })
      })()).catch(() => { if(!outgoing.headersSent)outgoing.writeHead(500);outgoing.end('{}') })
    })
    await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
    const address=server.address();assert.ok(address&&typeof address!=='string');origin='http://127.0.0.1:'+address.port
  })()))
  afterAll(async () => {
    await drain()
    if(server)await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()))
    try { if(allowed)await owner.$transaction(async tx=>{
      expect(organizations.every(id=>id.startsWith(prefix+'_'))).toBe(true)
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      const tables=await tx.$queryRaw<Array<{name:string}>>`SELECT c.relname name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped)`
      for(const{name}of tables){assert.match(name,/^[a-z0-9_]+$/);await tx.$executeRawUnsafe(`DELETE FROM public."${name}" WHERE "organizationId"=ANY($1::text[])`,organizations)}
      await tx.session.deleteMany({where:{userId:{in:users}}});await tx.account.deleteMany({where:{userId:{in:users}}})
      await tx.user.deleteMany({where:{id:{in:users}}});await tx.organization.deleteMany({where:{id:{in:organizations}}})
    },{timeout:20000}) } finally { await Promise.all([owner?.$disconnect(),prisma.$disconnect(),platformPrisma.$disconnect()]) }
  })
  async function fixture(role:'ADMIN'|'FRONT_DESK'='ADMIN') {
    const org=prefix+'_'+sequence++,user=org+'_user',sessionId=user+'_session',token=randomUUID()
    organizations.push(org);users.push(user)
    const {offering,instructor,location}=await owner.$transaction(async tx=>{
      await tx.organization.create({data:{id:org,slug:org.replaceAll('_','-'),name:'STUVIN HTTP Board Studio'}})
      await tx.user.create({data:{id:user,email:user+'@example.invalid',name:'STUVIN Board Operator'}})
      await tx.session.create({data:{id:sessionId,userId:user,token,expiresAt:new Date(Date.now()+3600000)}})
      await tx.membership.create({data:{organizationId:org,userId:user,role}})
      await tx.featureFlag.create({data:{organizationId:org,key:'feature_appointments_enabled',enabled:true}})
      const offering=await tx.offering.create({data:{organizationId:org,name:'STUVIN Board Actual Service',type:'SERVICE',status:'ACTIVE'}})
      const staff=await tx.staffProfile.create({data:{organizationId:org,fullName:'STUVIN HTTP assigned instructor'}})
      const instructor=await tx.instructorProfile.create({data:{organizationId:org,staffProfileId:staff.id,fullName:'STUVIN HTTP assigned instructor'}})
      const location=await tx.location.create({data:{organizationId:org,name:'STUVIN HTTP actual venue'}})
      return{offering,instructor,location}
    })
    const signed=(value:string)=>value+'.'+encodeURIComponent(createHmac('sha256',process.env.BETTER_AUTH_SECRET!).update(value).digest('base64'))
    const cookie='better-auth.session_token='+signed(token)+'; better-auth.dont_remember='+signed('true')
    const request=(method='GET',body?:unknown,overrides:Record<string,string>={},path='/api/appointments/boards')=>fetch(origin+path,{
      method,headers:{cookie,origin,'content-type':'application/json','x-org-id':org,'x-org-slug':org,
        'x-stuvin-expected-organization-id':org,'x-stuvin-expected-user-id':user,'x-stuvin-expected-session-id':sessionId,...overrides},
      ...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)}),signal:AbortSignal.timeout(5000),
    })
    const command=()=>{
      const parsed:AppointmentBoardCommand=parseAppointmentBoardCommand({commandKey:randomUUID(),intent:{operation:'CREATE',id:'board_'+randomUUID().replaceAll('-',''),expectedVersion:0,value:{name:'STUVIN actual HTTP board',slotInterval:30,color:'#123ABC',serviceIds:[offering.id]}}})
      if(parsed.intent.operation!=='CREATE')throw new Error('STUVIN declared CREATE fixture returned another operation')
      return{...parsed,intent:parsed.intent}
    }
    const configuration=(boardId:string)=>parseBoardConfigurationCommand({commandKey:randomUUID(),intent:{boardId,expectedBoardVersion:1,expectedVersion:0,value:{timezone:'Asia/Ho_Chi_Minh',isPublic:true,instructors:[{id:instructor.id,windows:[{day:1,startMinute:540,endMinute:1020}]}],locations:[{id:location.id,windows:[{day:1,startMinute:540,endMinute:1020}]}],services:[{id:offering.id,windows:[{day:1,startMinute:540,endMinute:1020}]}]}}})
    const sdk=createApiClient({baseUrl:origin,getHeaders:()=>({cookie,origin,'x-org-id':org})})
    return{org,user,sessionId,offering,instructor,location,request,command,configuration,sdk}
  }
  const counts=async(org:string)=>({boards:await owner.appointmentBoard.count({where:{organizationId:org}}),commands:await owner.appointmentBoardCommand.count({where:{organizationId:org}}),audit:await owner.auditLogBusiness.count({where:{organizationId:org}})})
  async function lifecycleFixture(){
    const f=await fixture(),actor={organizationId:f.org,userId:f.user,sessionId:f.sessionId,actorKind:'STAFF' as const}
    const service=await new AppointmentCatalogService().saveService(actor,{expectedVersion:0,name:'STUVIN actual HTTP lifecycle service',durationMinutes:60,price:'25.00',currency:'USD',status:'ACTIVE',isAllLocations:true,addons:[]})
    const board=f.command(),create={...board,intent:{...board.intent,value:{...board.intent.value,serviceIds:[service.offeringId]}}}
    expect((await f.request('POST',create)).status).toBe(200)
    const configuration=f.configuration(board.intent.id),windows=Array.from({length:7},(_,index)=>({day:index+1,startMinute:0,endMinute:1440}))
    expect((await f.request('POST',{...configuration,intent:{...configuration.intent,value:{...configuration.intent.value,
      instructors:[{id:f.instructor.id,windows}],locations:[{id:f.location.id,windows}],services:[{id:service.offeringId,windows}]}}},{},'/api/appointments/boards/'+board.intent.id+'/configuration')).status).toBe(200)
    const permissions=await withTenantContext(f.org,tx=>getUserPermissions(f.user,f.org,tx))
    const ctx={organizationId:f.org,userId:f.user,sessionId:f.sessionId,role:'ADMIN',permissions},bookings=new AppointmentService(createTenantDb(f.org,prisma))
    const start=new Date(Date.now()+3*86400000);start.setUTCHours(3,0,0,0)
    const book=async(offsetMinutes=0)=>{
      const startAt=new Date(start.getTime()+offsetMinutes*60000),quote=await new AppointmentQuoteService().create(actor,{boardId:board.intent.id,serviceId:service.id,instructorId:f.instructor.id,locationId:f.location.id,roomId:null,resourceIds:[],addons:[],startAt:startAt.toISOString()})
      return bookings.requestAppointment(ctx,{offeringId:service.offeringId,instructorProfileId:f.instructor.id,locationId:f.location.id,startAt,durationMinutes:60,catalogQuoteId:quote.id,catalogQuoteHash:quote.hash})
    }
    return{...f,book}
  }
  it('returns real empty boards and actual live/inactive service options with private no-store',async()=>{
    const f=await fixture(),empty=await f.request();expect(empty.status).toBe(200);expect(empty.headers.get('cache-control')).toBe('private, no-store');expect(await empty.json()).toEqual({data:[]})
    await owner.offering.update({where:{id:f.offering.id},data:{status:'ARCHIVED',deletedAt:new Date()}})
    const options=await f.request('GET',undefined,{},'/api/appointments/boards/services')
    expect(options.status).toBe(200);expect(await options.json()).toEqual({data:[{id:f.offering.id,name:f.offering.name,active:false}]})
  })
  it('recovers a discarded response through lookup/retry without a second board or audit',async()=>{
    const f=await fixture(),input=f.command(),first=await f.request('POST',input);expect(first.status).toBe(200);await first.arrayBuffer()
    const lookup=await f.request('GET',undefined,{},'/api/appointments/boards/commands?commandKey='+input.commandKey)
    expect(lookup.status).toBe(200);const receipt=(await lookup.json()).data;expect(receipt).toMatchObject({state:'APPLIED',...input,board:{id:input.intent.id,version:1}})
    const retry=await f.request('POST',input);expect(retry.status).toBe(200);expect((await retry.json()).data).toEqual(receipt)
    expect(await counts(f.org)).toEqual({boards:1,commands:1,audit:1})
  })
  it('closes an unknown command and rejects another intent under the same key',async()=>{
    const f=await fixture(),input=f.command(),path='/api/appointments/boards/commands'
    expect((await f.request('POST',input,{},path)).status).toBe(200)
    const late=await f.request('POST',input);expect(late.status).toBe(200);expect((await late.json()).data.state).toBe('CLOSED')
    const conflict=await f.request('POST',{...input,intent:{...input.intent,id:'another_board'}})
    expect(conflict.status).toBe(409);expect(await conflict.json()).toMatchObject({code:'APPOINTMENT_BOARD_COMMAND_CONFLICT'})
    expect(await counts(f.org)).toEqual({boards:0,commands:1,audit:1})
  })
  it('updates by version, refuses stale writes, and tombstones a deleted board',async()=>{
    const f=await fixture(),input=f.command();expect((await f.request('POST',input)).status).toBe(200)
    assert.ok(input.intent.operation==='CREATE')
    const update=parseAppointmentBoardCommand({commandKey:randomUUID(),intent:{operation:'UPDATE',id:input.intent.id,expectedVersion:1,value:{...input.intent.value,name:'STUVIN renamed'}}})
    expect((await f.request('PATCH',update)).status).toBe(200)
    const stale=await f.request('PATCH',{...update,commandKey:randomUUID()});expect(stale.status).toBe(409);expect(await stale.json()).toMatchObject({code:'APPOINTMENT_BOARD_VERSION_CONFLICT'})
    const remove={commandKey:randomUUID(),intent:{operation:'DELETE',id:input.intent.id,expectedVersion:2}}
    expect((await f.request('DELETE',remove)).status).toBe(200);expect(await(await f.request()).json()).toEqual({data:[]})
    expect(await counts(f.org)).toEqual({boards:1,commands:3,audit:3})
  })
  it('rejects missing authentication, stale scope/session and cross-origin writes before mutation',async()=>{
    const f=await fixture(),input=f.command()
    for(const[headers,status]of [[{cookie:''},401],[{'x-stuvin-expected-user-id':'other'},409],[{'x-stuvin-expected-session-id':''},409],[{'x-stuvin-expected-organization-id':'other'},409],[{origin:'https://foreign.example.invalid'},403]] as Array<[Record<string,string>,number]>){
      const result=await f.request('POST',input,headers);expect(result.status).toBe(status);expect(await result.json()).not.toHaveProperty('data')
    }
    expect(await counts(f.org)).toEqual({boards:0,commands:0,audit:0})
  })
  it('uses current read/manage permission and maps actual SQL denial without exposing SQL',async()=>{
    const f=await fixture('FRONT_DESK');expect((await f.request()).status).toBe(200)
    const denied=await f.request('POST',f.command());expect(denied.status).toBe(403);expect(await denied.json()).toEqual({code:'APPOINTMENT_CATALOG_PERMISSION_REQUIRED',error:'Bạn không có quyền thực hiện thao tác bảng lịch.'})
    await owner.organization.update({where:{id:f.org},data:{settings:{roleOverrides:{FRONT_DESK:['appointment.read','appointment.manage']}}}})
    expect((await f.request('POST',f.command())).status).toBe(200)
    await owner.organization.update({where:{id:f.org},data:{settings:{roleOverrides:{FRONT_DESK:[]}}}})
    expect((await f.request()).status).toBe(403)
  })
  it('keeps command history/closure available when new appointments are feature-disabled',async()=>{
    const f=await fixture(),input=f.command()
    await owner.featureFlag.updateMany({where:{organizationId:f.org,key:'feature_appointments_enabled'},data:{enabled:false}})
    expect((await f.request('POST',input)).status).toBe(403)
    expect((await f.request('POST',input,{},'/api/appointments/boards/commands')).status).toBe(200)
    const result=await f.request('GET',undefined,{},'/api/appointments/boards/commands?commandKey='+input.commandKey)
    expect(result.status).toBe(200);expect((await result.json()).data).toMatchObject({state:'CLOSED',...input})
    expect(await counts(f.org)).toEqual({boards:0,commands:1,audit:1})
  })
  it('isolates tenant assignments and never returns another actor command receipt',async()=>{
    const a=await fixture(),b=await fixture(),input=a.command();expect((await a.request('POST',input)).status).toBe(200)
    const lookup=await b.request('GET',undefined,{},'/api/appointments/boards/commands?commandKey='+input.commandKey)
    expect(await lookup.json()).toEqual({data:{state:'UNKNOWN',commandKey:input.commandKey}})
    const foreign=b.command();assert.ok(foreign.intent.operation==='CREATE');foreign.intent.value.serviceIds=[a.offering.id]
    const result=await b.request('POST',foreign);expect(result.status).toBe(422);expect(await result.json()).toMatchObject({code:'APPOINTMENT_BOARD_SERVICE_UNAVAILABLE'})
    expect(await counts(b.org)).toEqual({boards:0,commands:0,audit:0})
  })
  it('rejects malformed, oversized, duplicate selectors and method/intent mismatches',async()=>{
    const f=await fixture(),input=f.command()
    for(const[body,status]of [['{bad',400],[' '.repeat(65537),413],[{...input,unknown:true},400]] as Array<[unknown,number]>)expect((await f.request('POST',body)).status).toBe(status)
    expect((await f.request('PATCH',input)).status).toBe(400)
    expect((await f.request('GET',undefined,{},'/api/appointments/boards?organizationId='+f.org+'&organizationId='+f.org)).status).toBe(400)
    expect(await counts(f.org)).toEqual({boards:0,commands:0,audit:0})
  })
  it('rejects expired sessions and revoked studio membership with no writes',async()=>{
    const f=await fixture(),input=f.command()
    await owner.session.update({where:{id:f.sessionId},data:{expiresAt:new Date(Date.now()-1000)}})
    expect((await f.request('POST',input)).status).toBe(401)
    const g=await fixture();await owner.membership.updateMany({where:{organizationId:g.org,userId:g.user},data:{deletedAt:new Date()}})
    expect((await g.request('POST',g.command())).status).toBe(403)
    expect(await counts(f.org)).toEqual({boards:0,commands:0,audit:0});expect(await counts(g.org)).toEqual({boards:0,commands:0,audit:0})
  })
  it('stores and recovers actual staff/venue availability without changing the existing Board v1 receipt',async()=>{
    const f=await fixture(),old=f.command();expect((await f.request('POST',old)).status).toBe(200)
    const prior=await owner.appointmentBoardCommand.findFirstOrThrow({where:{organizationId:f.org,commandKey:old.commandKey}}),path='/api/appointments/boards/'+old.intent.id+'/configuration'
    expect(await(await f.request('GET',undefined,{},path)).json()).toEqual({data:{boardId:old.intent.id,boardVersion:1,configuration:null}})
    const input=f.configuration(old.intent.id),saved=await f.request('POST',input,{},path);expect(saved.status).toBe(200);const receipt=(await saved.json()).data
    expect(receipt).toMatchObject({state:'APPLIED',...input,configuration:{version:1,value:input.intent.value}})
    expect((await(await f.request('GET',undefined,{},'/api/appointments/boards/configuration-commands?commandKey='+input.commandKey)).json()).data).toEqual(receipt)
    expect((await(await f.request('POST',input,{},path)).json()).data).toEqual(receipt)
    expect(await owner.appointmentBoardCommand.findFirstOrThrow({where:{organizationId:f.org,commandKey:old.commandKey}})).toEqual(prior)
    expect(await owner.appointmentBoardConfigurationCommand.count({where:{organizationId:f.org}})).toBe(1)
    const options=await f.request('GET',undefined,{},'/api/appointments/boards/configuration-options');expect(options.status).toBe(200)
    expect((await options.json()).data).toMatchObject({organizationTimezone:'Asia/Ho_Chi_Minh',instructors:[{id:f.instructor.id,name:f.instructor.fullName,active:true}],locations:[{id:f.location.id,name:f.location.name,active:true}]})
  })
  it('rejects mismatched Board paths, stale sessions and foreign configuration entities with coded responses',async()=>{
    const f=await fixture(),foreign=await fixture(),old=f.command();expect((await f.request('POST',old)).status).toBe(200)
    const input=f.configuration(old.intent.id),path='/api/appointments/boards/'+old.intent.id+'/configuration'
    expect((await f.request('POST',input,{},'/api/appointments/boards/another/configuration')).status).toBe(400)
    expect((await f.request('POST',input,{'x-stuvin-expected-session-id':'old'},path)).status).toBe(409)
    const invalid={...input,intent:{...input.intent,value:{...input.intent.value,locations:[{id:foreign.location.id,windows:[]}]}}}
    const denied=await f.request('POST',invalid,{},path);expect(denied.status).toBe(422);expect(await denied.json()).toEqual({code:'APPOINTMENT_BOARD_LOCATION_UNAVAILABLE',error:'Địa điểm không còn khả dụng trong studio này.'})
    expect(await owner.appointmentBoardConfiguration.count({where:{organizationId:f.org}})).toBe(0)
  })
  it('closes pending configuration while featureoff, while new changes remain disabled',async()=>{
    const f=await fixture(),old=f.command();expect((await f.request('POST',old)).status).toBe(200)
    const input=f.configuration(old.intent.id)
    await owner.featureFlag.updateMany({where:{organizationId:f.org,key:'feature_appointments_enabled'},data:{enabled:false}})
    expect((await f.request('POST',input,{},'/api/appointments/boards/'+old.intent.id+'/configuration')).status).toBe(403)
    const closed=await f.request('POST',input,{},'/api/appointments/boards/configuration-commands');expect(closed.status).toBe(200);expect((await closed.json()).data).toMatchObject({state:'CLOSED',...input})
    expect(await owner.appointmentBoardConfiguration.count({where:{organizationId:f.org}})).toBe(0)
  })
  it('passes the real staff session through both legacy PATCH and action POST lifecycle routes',async()=>{
    const f=await lifecycleFixture(),legacy=await f.book()
    const held=await f.request('PATCH',{status:'HELD',expectedVersion:legacy.version},{},'/api/appointments/'+legacy.id)
    expect(held.status).toBe(200);expect((await held.json()).data).toMatchObject({id:legacy.id,status:'HELD',version:legacy.version+1})
    const cancelled=await f.request('PATCH',{status:'CANCELLED',expectedVersion:legacy.version+1,cancellationReason:'STUVIN real HTTP staff cancellation'},{},'/api/appointments/'+legacy.id)
    expect(cancelled.status).toBe(200);expect((await cancelled.json()).data).toMatchObject({id:legacy.id,status:'CANCELLED',version:legacy.version+2})
    const action=await f.book(180)
    const actionHeld=await f.request('POST',{expectedVersion:action.version},{},'/api/appointments/'+action.id+'/hold')
    expect(actionHeld.status).toBe(200);expect((await actionHeld.json()).data).toMatchObject({id:action.id,status:'HELD',version:action.version+1})
    const actionCancelled=await f.request('POST',{expectedVersion:action.version+1,cancellationReason:'STUVIN action cancellation'},{},'/api/appointments/'+action.id+'/cancel')
    expect(actionCancelled.status).toBe(200);expect((await actionCancelled.json()).data).toMatchObject({id:action.id,status:'CANCELLED',version:action.version+2})
    const events=await owner.outboxEvent.findMany({where:{organizationId:f.org},select:{eventType:true}})
    for(const eventType of ['appointment.requested','appointment.held','appointment.cancelled'])expect(events.filter(event=>event.eventType===eventType)).toHaveLength(2)
  })
  it('rejects both lifecycle routes after the actual tenant membership loses manage permission',async()=>{
    const f=await lifecycleFixture(),appointment=await f.book()
    await owner.membership.updateMany({where:{organizationId:f.org,userId:f.user},data:{role:'FRONT_DESK'}})
    await owner.organization.update({where:{id:f.org},data:{settings:{roleOverrides:{FRONT_DESK:['appointment.read','team.read']}}}})
    const before=await owner.appointment.findUniqueOrThrow({where:{id:appointment.id}})
    const events=await owner.outboxEvent.findMany({where:{organizationId:f.org},orderBy:{id:'asc'}})
    for(const [method,path,body]of [
      ['PATCH','/api/appointments/'+appointment.id,{status:'HELD',expectedVersion:appointment.version}],
      ['POST','/api/appointments/'+appointment.id+'/cancel',{expectedVersion:appointment.version,cancellationReason:'STUVIN forbidden cancellation'}],
    ] as const){
      const denied=await f.request(method,body,{},path);expect(denied.status).toBe(403);expect(await denied.json()).not.toHaveProperty('data')
      expect(await owner.appointment.findUniqueOrThrow({where:{id:appointment.id}})).toEqual(before)
      expect(await owner.outboxEvent.findMany({where:{organizationId:f.org},orderBy:{id:'asc'}})).toEqual(events)
    }
  })
  it('returns only the actual instructor Board assignments, with private profile responses and explicit team-only restriction',async()=>{
    const f=await fixture(),a=f.command(),b=f.command();expect((await f.request('POST',a)).status).toBe(200);expect((await f.request('POST',b)).status).toBe(200)
    expect((await f.request('POST',f.configuration(a.intent.id),{},'/api/appointments/boards/'+a.intent.id+'/configuration')).status).toBe(200)
    await owner.organization.update({where:{id:f.org},data:{settings:{appointmentBoards:[{id:b.intent.id,name:'STUVIN obsolete legacy Board',color:'#123ABC'}]}}})
    const path='/api/teachers/'+f.instructor.id,profile=await f.request('GET',undefined,{},path);expect(profile.status).toBe(200);expect(profile.headers.get('cache-control')).toBe('private, no-store')
    expect((await profile.json()).data.appointmentAssignments).toEqual({access:'AVAILABLE',boards:[{id:a.intent.id,name:'STUVIN actual HTTP board',color:'#123ABC',payRate:null}],services:[],addons:[]})
    const scope={organizationId:f.org,viewerUserId:f.user,viewerSessionId:f.sessionId}
    expect(await f.sdk.teachers.get(f.instructor.id,{expectedScope:scope})).toMatchObject({id:f.instructor.id,organizationId:f.org,fullName:f.instructor.fullName})
    await expect(f.sdk.teachers.get(f.instructor.id,{expectedScope:{...scope,viewerSessionId:'stale-sdk-session'}})).rejects.toMatchObject({status:409})
    expect((await f.request('GET',undefined,{'x-stuvin-expected-session-id':'previous'},path)).status).toBe(409)
    await owner.membership.updateMany({where:{organizationId:f.org,userId:f.user},data:{role:'FRONT_DESK'}})
    await owner.organization.update({where:{id:f.org},data:{settings:{roleOverrides:{FRONT_DESK:['team.read']}}}})
    const limited=await f.request('GET',undefined,{},path);expect(limited.status).toBe(200)
    const data=(await limited.json()).data;expect(data.instructor.id).toBe(f.instructor.id);expect(data.appointmentAssignments).toEqual({access:'RESTRICTED',boards:[],services:[],addons:[]});expect(data.statistics.appointmentsCount).toBeNull()
    await owner.membership.updateMany({where:{organizationId:f.org,userId:f.user},data:{deletedAt:new Date()}})
    const revoked=await f.request('GET',undefined,{},path);expect(revoked.status).toBe(403);expect(await revoked.json()).not.toHaveProperty('data')
  })
  it('reads only configured services and their enabled add-ons through this instructor Boards, without invented prices',async()=>{
    const f=await fixture(),catalog=new AppointmentCatalogService(),actor={organizationId:f.org,userId:f.user,sessionId:f.sessionId,actorKind:'STAFF' as const}
    await catalog.saveEntity(actor,'addons',{expectedVersion:0,name:'STUVIN inherited add-on',amount:'0.3750',currency:'BHD',durationMinutes:15,status:'ACTIVE'})
    const addon=await owner.appointmentCatalogAddon.findFirstOrThrow({where:{organizationId:f.org,name:'STUVIN inherited add-on'}})
    await catalog.saveEntity(actor,'addons',{expectedVersion:0,name:'STUVIN unrelated add-on',amount:'9.0000',currency:'BHD',durationMinutes:5,status:'ACTIVE'})
    const service=await catalog.saveService(actor,{expectedVersion:0,name:'STUVIN assigned service',durationMinutes:60,price:'17.1250',currency:'BHD',status:'ACTIVE',isAllLocations:true,addons:[{addonId:addon.id,maxQuantity:2}]})
    const other=await catalog.saveService(actor,{expectedVersion:0,name:'STUVIN unassigned service',durationMinutes:45,price:'8.0000',currency:'BHD',status:'ACTIVE',isAllLocations:true,addons:[{addonId:addon.id,maxQuantity:1}]})
    const board=f.command(),unassigned=f.command(),duplicate=f.command()
    for(const [input,offeringId] of [[board,service.offeringId],[unassigned,other.offeringId],[duplicate,service.offeringId]] as const){
      expect((await f.request('POST',{...input,intent:{...input.intent,value:{...input.intent.value,serviceIds:[offeringId]}}})).status).toBe(200)
    }
    for(const input of [board,duplicate]){
      const command=f.configuration(input.intent.id)
      expect((await f.request('POST',{...command,intent:{...command.intent,value:{...command.intent.value,services:[{...command.intent.value.services[0]!,id:service.offeringId}]}}},{},'/api/appointments/boards/'+input.intent.id+'/configuration')).status).toBe(200)
    }
    const path='/api/teachers/'+f.instructor.id,response=await f.request('GET',undefined,{},path);expect(response.status).toBe(200)
    const assignments=(await response.json()).data.appointmentAssignments
    expect(assignments.services).toEqual([{id:service.id,offeringId:service.offeringId,name:'STUVIN assigned service',durationMinutes:60,boardIds:[board.intent.id,duplicate.intent.id].sort()}])
    expect(assignments.addons).toEqual([{id:addon.id,name:'STUVIN inherited add-on',durationMinutes:15,serviceIds:[service.id]}])
    expect(assignments.services[0]).not.toHaveProperty('price');expect(assignments.addons[0]).not.toHaveProperty('price')
    await catalog.saveEntity(actor,'addons',{id:addon.id,expectedVersion:1,status:'ARCHIVED'})
    const archived=await f.request('GET',undefined,{},path);expect(archived.status).toBe(200);expect((await archived.json()).data.appointmentAssignments.addons).toEqual([])
    for(const input of [board,duplicate]){
      const command=f.configuration(input.intent.id)
      expect((await f.request('POST',{...command,intent:{...command.intent,expectedVersion:1,value:{...command.intent.value,services:[]}}},{},'/api/appointments/boards/'+input.intent.id+'/configuration')).status).toBe(200)
    }
    const removed=await f.request('GET',undefined,{},path);expect(removed.status).toBe(200);expect((await removed.json()).data.appointmentAssignments.services).toEqual([])
  })
  it('does not return a teacher profile when studio membership is revoked while the request waits for its context lock',async()=>{
    const f=await fixture()
    let unlock!:()=>void,locked!:()=>void
    const release=new Promise<void>(resolve=>{unlock=resolve}),ready=new Promise<void>(resolve=>{locked=resolve})
    const blocker=track(owner.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM public.organizations WHERE id=${f.org} FOR UPDATE`;locked();await release
      await tx.membership.updateMany({where:{organizationId:f.org,userId:f.user},data:{deletedAt:new Date()}})
    }))
    await ready
    const response=track(f.request('GET',undefined,{},'/api/teachers/'+f.instructor.id))
    try{
      const started=Date.now()
      while(true){
        const [waiting]=await owner.$queryRaw<Array<{count:number}>>`SELECT count(*)::int count FROM pg_stat_activity WHERE datname=current_database() AND usename='stuvin_app' AND wait_event_type='Lock' AND query LIKE '%public.organizations%'`
        if(waiting!.count>0)break
        expect(Date.now()-started).toBeLessThan(2000);await new Promise(resolve=>setTimeout(resolve,10))
      }
    }finally{unlock();await blocker}
    const result=await response;expect(result.status).toBe(403);expect(await result.json()).not.toHaveProperty('data')
  })
})
