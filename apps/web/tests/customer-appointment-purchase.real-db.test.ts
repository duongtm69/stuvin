/** Actual HTTP/SDK, signed sessions and PostgreSQL; only Next's request-header context is adapted. */
import assert from 'node:assert/strict'
import {randomUUID,createHmac} from 'node:crypto'
import {createServer,type Server} from 'node:http'
import {spawn} from 'node:child_process'
import {createRequire} from 'node:module'
import {openSync,closeSync,readFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {beforeAll,afterAll,describe,expect,vi} from 'vitest'
import {NextRequest} from 'next/server'
import {PrismaClient,prisma,platformPrisma,claimOutboxEvents,markEventProcessed,type Prisma} from '@stuvin/db'
import {requirePermission} from '@stuvin/auth'
import {InvoiceCollectionService} from '@stuvin/finance'
import {createApiClient} from '@stuvin/api-client'
import {drainedTest} from '../../../packages/portal/tests/helpers/drained-test'
const {context}=await vi.hoisted(async()=>{const {AsyncLocalStorage}=await import('node:async_hooks');return{context:new AsyncLocalStorage<Headers>()}})
vi.mock('next/headers',()=>({headers:async()=>context.getStore()??new Headers()}))
import {GET,POST} from '../app/api/customer/appointment-purchases/route'
import {GET as nativeSession} from '../app/api/mobile/session/route'
import {GET as collectionQuote,POST as collectInvoice} from '../app/api/finance/invoices/[id]/confirm-payment/route'
import {processAppointmentPaymentFulfillment} from '../../../services/worker/src/appointment-payment-fulfillment'

describe('Customer Appointment purchase HTTP and actual Finance receipts',()=>{
  const {it,track,drain}=drainedTest(),prefix='customer_appointment_purchase_'+randomUUID().replaceAll('-',''),orgs:string[]=[],users:string[]=[]
  let owner:PrismaClient,server:Server,base='',sequence=0,allowed=false
  let liveUiFixture:Awaited<ReturnType<typeof fixture>>|null=null
  const controlKey=randomUUID()
  // This private loopback fixture control invokes the actual Worker, never a runtime route or payment stub.
  async function fulfillLiveFixture(request:NextRequest){
    assert.ok(liveUiFixture&&request.headers.get('x-stuvin-fixture-control')===controlKey)
    const f=liveUiFixture,checkout=await owner.onlineCheckoutSession.findFirstOrThrow({where:{organizationId:f.org,appointmentId:f.appointment.id,sessionType:'APPOINTMENT'}})
    const invoice=await owner.invoice.findUniqueOrThrow({where:{id:checkout.invoiceId!}});assert.equal(invoice.status,'PAID')
    const before=await owner.appointment.findUniqueOrThrow({where:{id:f.appointment.id}})
    const excluded=await platformPrisma.outboxEvent.findMany({where:{organizationId:f.org,eventType:{not:'appointment.payment_fulfillment'}},distinct:['eventType'],select:{eventType:true}})
    const events=await claimOutboxEvents({db:platformPrisma,organizationId:f.org,workerId:f.org+'_worker',batchSize:1,excludedEventTypes:excluded.map(row=>row.eventType)})
    assert.equal(events.length,1);assert.equal(events[0]!.aggregateId,invoice.id)
    assert.equal((await processAppointmentPaymentFulfillment(events[0]!)).outcome,'ALREADY_CONFIRMED')
    assert.equal((await processAppointmentPaymentFulfillment(events[0]!)).outcome,'ALREADY_CONFIRMED')
    await markEventProcessed(events[0]!.id,platformPrisma)
    const after=await owner.appointment.findUniqueOrThrow({where:{id:before.id}})
    assert.equal(after.version,before.version);assert.equal(after.status,'CONFIRMED')
    return Response.json({actualWorkerClaimRetryAck:true,appointmentVersionUnchanged:true})
  }
  beforeAll(()=>track((async()=>{
    const names=['DATABASE_URL','APP_DATABASE_URL','PLATFORM_DATABASE_URL'],roles=['stuvin','stuvin_app','stuvin_platform_admin']
    const database='stuvin_web_gate_appointment_catalog_20261102_21',ownership='STUVIN isolated appointment catalog 2026-11-02; clone21 from owned network_c1_20261028_19; schema135'
    assert.equal(process.env.TEST_USE_APP_ROLE,'true')
    for(const [i,key]of names.entries()){const url=new URL(process.env[key]!);assert.equal(url.username,roles[i]);assert.equal(url.port,'5434');assert.equal(url.pathname,'/'+database);assert.ok(['localhost','127.0.0.1'].includes(url.hostname))}
    owner=new PrismaClient({datasourceUrl:process.env.DATABASE_URL!})
    expect(await owner.$queryRaw`SELECT current_database() database,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`).toEqual([{database,ownership}]);allowed=true
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{current_user:'stuvin_app'}])
    server=createServer(async(req,res)=>{
      const headers=new Headers();for(const [name,value]of Object.entries(req.headers))if(value)headers.set(name,Array.isArray(value)?value.join(', '):value)
      try{await context.run(headers,async()=>{const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));const request=new NextRequest(base+req.url,{method:req.method??'GET',headers,...(req.method==='POST'?{body:Buffer.concat(chunks).toString()}:{})});const path=new URL(request.url).pathname,invoice=/^\/api\/finance\/invoices\/([^/]+)\/confirm-payment$/.exec(path)
        const response=path==='/api/mobile/session'?await nativeSession(request)
          :path==='/_fixture/appointment-fulfill'&&req.method==='POST'?await fulfillLiveFixture(request)
          :invoice?await(req.method==='POST'?collectInvoice:collectionQuote)(request,{params:Promise.resolve({id:invoice[1]!})})
          :req.method==='POST'?await POST(request):await GET(request)
        res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()))})}
      catch(error){res.writeHead(500);res.end(JSON.stringify({error:error instanceof Error?error.name:'HTTP fixture failure'}))}
    })
    await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});const address=server.address();assert.ok(address&&typeof address!=='string');base='http://127.0.0.1:'+address.port
  })()))
  afterAll(async()=>{
    await drain();if(server)await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()))
    try{if(allowed)await owner.$transaction(async tx=>{
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      const tables=await tx.$queryRaw<Array<{name:string}>>`SELECT c.relname name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped)`
      for(const{name}of tables){assert.match(name,/^[a-z0-9_]+$/);await tx.$executeRawUnsafe(`DELETE FROM public."${name}" WHERE "organizationId"=ANY($1::text[])`,orgs)}
      await tx.session.deleteMany({where:{userId:{in:users}}});await tx.user.deleteMany({where:{id:{in:users}}});await tx.organization.deleteMany({where:{id:{in:orgs}}})
    },{timeout:20000})}finally{await Promise.all([owner?.$disconnect(),prisma.$disconnect(),platformPrisma.$disconnect()])}
  })
  async function fixture(amount='25.00',currency='USD'){
    const org=prefix+'_'+sequence++,user=org+'_buyer',other=org+'_other',staff=org+'_staff',sessionId=user+'_session',token=randomUUID()
    orgs.push(org);users.push(user,other,staff)
    const row=await owner.$transaction(async tx=>{
      await tx.organization.create({data:{id:org,slug:org.replaceAll('_','-'),name:'STUVIN Appointment payment fixture',planTier:'SCALE',currency}})
      await tx.user.createMany({data:[user,other,staff].map(id=>({id,email:id+'@example.invalid',name:'STUVIN actual purchase actor'}))})
      await tx.membership.create({data:{organizationId:org,userId:staff,role:'ADMIN'}})
      await tx.session.create({data:{id:sessionId,userId:user,token,expiresAt:new Date(Date.now()+3600000)}})
      const customer=await tx.customerProfile.create({data:{organizationId:org,userId:user,fullName:'STUVIN Appointment buyer'}})
      await tx.customerPortalAccess.create({data:{organizationId:org,userId:user,customerProfileId:customer.id,accessRole:'SELF'}})
      await tx.featureFlag.createMany({data:['feature_appointments_enabled','feature_customer_portal_enabled'].map(key=>({organizationId:org,key,enabled:true}))})
      const offering=await tx.offering.create({data:{organizationId:org,name:'STUVIN Appointment legacy fixture',type:'SERVICE',status:'ACTIVE'}})
      const location=await tx.location.create({data:{organizationId:org,name:'STUVIN Actual location'}})
      // Declared stored legacy appointment; no fake runtime booking or payment implementation.
      const appointment=await tx.appointment.create({data:{organizationId:org,customerId:customer.id,customerProfileId:customer.id,offeringId:offering.id,locationId:location.id,status:'CONFIRMED',confirmedAt:new Date(),
        startAt:new Date(Date.now()+86400000),endAt:new Date(Date.now()+90000000),durationMinutes:60,priceAmount:amount,currency}})
      return{customer,appointment}
    })
    const cookie=`better-auth.session_token=${token}.${encodeURIComponent(createHmac('sha256',process.env.BETTER_AUTH_SECRET!).update(token).digest('base64'))}`
    const input={organizationId:org,appointmentId:row.appointment.id,viewerUserId:user}
    const client=createApiClient({baseUrl:base,getHeaders:()=>({Cookie:cookie,Origin:base,'x-tenant-id':org})})
    async function request(method='GET',body:unknown=undefined,headers:Record<string,string>={},query='?organizationId='+org+'&appointmentId='+row.appointment.id){
      return fetch(base+'/api/customer/appointment-purchases'+(method==='GET'?query:''),{method,headers:{cookie,origin:base,'content-type':'application/json','x-tenant-id':org,'x-stuvin-expected-organization-id':org,'x-stuvin-expected-user-id':user,...headers},...(method==='POST'?{body:typeof body==='string'?body:JSON.stringify(body??{organizationId:org,appointmentId:row.appointment.id})}:{})})
    }
    return{org,user,staff,sessionId,cookie,...row,input,client,request}
  }
  it('reads without side effects and creates one exact obligation through concurrent actual SDK calls',async()=>{
    const f=await fixture('999999999999999.99'),initial=await f.client.portal.appointmentPurchase(f.input)
    expect(initial.data).toMatchObject({state:'UNPAID',canStart:true,receipt:null,totalAmount:'999999999999999.9900',viewerSessionId:f.sessionId})
    expect(await owner.invoice.count({where:{organizationId:f.org}})).toBe(0)
    const results=await Promise.all([f.client.portal.createAppointmentPurchase(f.input),f.client.portal.createAppointmentPurchase(f.input),f.client.portal.createAppointmentPurchase(f.input)])
    expect(new Set(results.map(row=>row.data.receipt!.invoiceId)).size).toBe(1)
    expect(results[0]!.data).toMatchObject({state:'PENDING',qrUrl:null,bankInfo:null,receipt:{totalAmount:'999999999999999.9900',currency:'USD',canPay:true}})
    expect(await owner.invoice.count({where:{organizationId:f.org}})).toBe(1);expect(await owner.payment.count({where:{organizationId:f.org}})).toBe(0)
    const response=await f.request();expect(response.headers.get('cache-control')).toBe('private, no-store')
  })
  it('validates scope, origin and strict input before creating any financial rows',async()=>{
    const f=await fixture(),foreign=await fixture()
    expect((await f.request('POST','{')).status).toBe(400)
    expect((await f.request('POST',{organizationId:f.org,appointmentId:f.appointment.id,padding:'x'.repeat(8192)})).status).toBe(413)
    expect((await f.request('POST',{organizationId:f.org,appointmentId:f.appointment.id,amount:'1'})).status).toBe(400)
    expect((await f.request('POST',undefined,{origin:'https://attacker.invalid'})).status).toBe(403)
    expect((await f.request('POST',undefined,{'x-stuvin-expected-user-id':'other-user'})).status).toBe(409)
    expect((await f.request('GET',undefined,{'x-stuvin-expected-session-id':'another-session'})).status).toBe(409)
    expect((await f.request('POST',undefined,{'x-stuvin-expected-session-id':'another-session'})).status).toBe(409)
    expect((await f.request('GET',undefined,{'x-stuvin-expected-session-id':f.sessionId})).status).toBe(200)
    expect((await f.request('POST',undefined,{'x-org-id':foreign.org})).status).toBe(409)
    expect((await f.request('GET',undefined,{},'?organizationId='+f.org+'&organizationId='+foreign.org+'&appointmentId='+f.appointment.id)).status).toBe(400)
    expect((await f.request('GET',undefined,{},'?organizationId='+f.org+'&appointmentId='+foreign.appointment.id)).status).toBe(404)
    expect(await owner.invoice.count({where:{organizationId:f.org}})).toBe(0)
  })
  it('supports the authenticated native origin with the same exact scope contract',async()=>{
    const f=await fixture(),client=createApiClient({baseUrl:base,getHeaders:()=>({Cookie:f.cookie,Origin:'stuvin://','x-tenant-id':f.org,'X-STUVIN-EXPECTED-SESSION-ID':'stale-session'})})
    await expect(client.portal.createAppointmentPurchase({...f.input,viewerSessionId:'another-session'})).rejects.toMatchObject({status:409})
    expect(await owner.invoice.count({where:{organizationId:f.org}})).toBe(0)
    expect((await client.portal.createAppointmentPurchase({...f.input,viewerSessionId:f.sessionId})).data).toMatchObject({state:'PENDING',viewerUserId:f.user,viewerSessionId:f.sessionId,receipt:{canPay:true}})
  })
  it('renders the actual Native screen through live signed-session HTTP, cash collection and real Worker retry/ACK',async()=>{
    const f=await fixture('125.25','AUD');liveUiFixture=f
    const staffToken=randomUUID();await owner.session.create({data:{userId:f.staff,token:staffToken,expiresAt:new Date(Date.now()+3600000)}})
    const staffCookie=`better-auth.session_token=${staffToken}.${encodeURIComponent(createHmac('sha256',process.env.BETTER_AUTH_SECRET!).update(staffToken).digest('base64'))}`
    const logPath=new URL(`../../../scratch/tuition-finance-20261020/appointment-mobile-live-${f.org}-20261102.log`,import.meta.url)
    const log=openSync(logPath,'wx',0o600)
    try{
      const vitest=join(dirname(createRequire(new URL('../../mobile/package.json',import.meta.url)).resolve('vitest/package.json')),'vitest.mjs')
      const child=spawn(process.execPath,[vitest,'run','tests/appointment-purchase-live-http.test.ts'],{cwd:new URL('../../mobile/',import.meta.url),env:{...process.env,EXPO_PUBLIC_API_URL:base,EXPO_PUBLIC_AUTH_DOMAIN:new URL(base).host,
        STUVIN_NATIVE_PURCHASE_FIXTURE:JSON.stringify({base,organizationId:f.org,viewerUserId:f.user,viewerSessionId:f.sessionId,appointmentId:f.appointment.id,cookie:f.cookie,staffCookie,controlKey})},stdio:['ignore',log,log]})
      const code=await new Promise<number|null>((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve)})
      expect(code,readFileSync(logPath,'utf8')).toBe(0)
      expect(await owner.invoice.count({where:{organizationId:f.org,pricingSourceId:f.appointment.id}})).toBe(1)
      expect(await owner.payment.count({where:{organizationId:f.org}})).toBe(1)
      expect(await owner.onlineCheckoutSession.findFirst({where:{organizationId:f.org,appointmentId:f.appointment.id},select:{status:true}})).toEqual({status:'COMPLETED'})
      expect(await owner.auditLogBusiness.count({where:{organizationId:f.org,entityId:f.appointment.id,action:'APPOINTMENT_PAYMENT_FULFILLED'}})).toBe(1)
      console.log(JSON.stringify({nativeLiveHttpRenderer:true,childExitCode:0,paymentCount:1,invoiceCount:1,logPath:logPath.pathname,businessApiMocked:false,deviceHostAdapters:true,sourceDatabaseConnected:false}))
    }finally{closeSync(log);liveUiFixture=null}
  },30_000)
  it('uses the actual outstanding VND balance in the bank instructions and removes them after verified settlement',async()=>{
    const f=await fixture('1000','VND')
    await owner.paymentProviderAccount.create({data:{organizationId:f.org,provider:'SEPAY',bankCode:'MB',bankAccount:'123456789'}})
    const initial=(await f.client.portal.createAppointmentPurchase(f.input)).data
    expect(initial.bankInfo).toEqual({bankCode:'MB',bankAccount:'123456789'});expect(new URL(initial.qrUrl!).searchParams.get('amount')).toBe('1000')
    const collection=new InvoiceCollectionService(),authorize=(tx:Prisma.TransactionClient)=>requirePermission(f.staff,f.org,'finance.write',tx),invoiceId=initial.receipt!.invoiceId
    const collect=async(amount:string)=>{const quote=await collection.quote(f.org,f.staff,invoiceId,authorize);return collection.collect(f.org,f.staff,invoiceId,{amount,currency:'VND',paymentMethod:'CASH',commandKey:randomUUID(),quoteHash:quote.quoteHash,confirmed:true},authorize)}
    await collect('400')
    const partial=(await f.client.portal.appointmentPurchase(f.input)).data
    expect(partial).toMatchObject({state:'PENDING',receipt:{capturedAmount:'400.0000',outstandingAmount:'600.0000'}})
    expect(new URL(partial.qrUrl!).searchParams.get('amount')).toBe('600')
    await collect('600')
    expect((await f.client.portal.appointmentPurchase(f.input)).data).toMatchObject({state:'PAID',qrUrl:null,bankInfo:null,receipt:{outstandingAmount:'0.0000',canPay:false}})
    // Declared legacy inconsistency: recorded money on a cancelled service needs review, never another charge.
    await owner.appointment.update({where:{id:f.appointment.id},data:{status:'CANCELLED',cancelledAt:new Date()}})
    expect((await f.client.portal.appointmentPurchase(f.input)).data).toMatchObject({state:'REVIEW',qrUrl:null,receipt:{capturedAmount:'1000.0000',canPay:false,requiresReview:true}})
  })
  it('keeps a request pending approval and does not manufacture an invoice or payment',async()=>{
    const f=await fixture();await owner.appointment.update({where:{id:f.appointment.id},data:{status:'REQUESTED',confirmedAt:null}})
    expect((await f.client.portal.appointmentPurchase(f.input)).data).toMatchObject({state:'AWAITING_APPROVAL',canStart:false,receipt:null})
    expect((await f.request('POST')).status).toBe(409)
    expect(await owner.invoice.count({where:{organizationId:f.org}})).toBe(0)
  })
  it('rechecks live customer access and session before returning an existing receipt',async()=>{
    const f=await fixture();await f.client.portal.createAppointmentPurchase(f.input)
    await owner.customerPortalAccess.updateMany({where:{organizationId:f.org,userId:f.user},data:{status:'REVOKED'}})
    expect((await f.request()).status).toBe(403)
    await owner.session.update({where:{id:f.sessionId},data:{expiresAt:new Date(Date.now()-1000)}})
    expect((await f.request()).status).toBe(401)
    expect(await owner.invoice.count({where:{organizationId:f.org}})).toBe(1)
  })
})
