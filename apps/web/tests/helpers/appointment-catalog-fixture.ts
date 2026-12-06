/** Explicit local PostgreSQL fixtures for the modern appointment quote contract. */
import assert from 'node:assert/strict'
import { randomUUID, createHmac } from 'node:crypto'
import { PrismaClient, type PrismaClient as Client } from '@stuvin/db'
import { isolatedCustomerFixtureEnabled } from './customer-fixture'

export async function configureAppointmentCatalogFixture(db: Client, organizationId: string, staffId: string, offeringId: string, selection: {instructorId:string;locationId:string;additionalInstructorIds?:string[]}) {
  assert.equal(isolatedCustomerFixtureEnabled, true)
  assert.match(organizationId, /^customer_fixture_[a-f0-9]{32}$/)
  assert.equal(staffId, organizationId.replace('customer_fixture_', 'customer_staff_'))
  const [identity] = await db.$queryRaw<Array<{ ownership: string }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`
  assert.match(identity?.ownership ?? '', /^STUVIN isolated /)
  const session = await db.session.create({ data: { userId: staffId, token: randomUUID(), expiresAt: new Date(Date.now() + 3600000) } })
  const offering = await db.offering.findFirstOrThrow({ where: { id: offeringId, organizationId } })
  const boardId='board_fixture_'+randomUUID().replaceAll('-','')
  const timezone=(await db.organization.findUniqueOrThrow({where:{id:organizationId},select:{timezone:true}})).timezone
  const board={commandKey:randomUUID(),intent:{operation:'CREATE' as const,id:boardId,expectedVersion:0,value:{name:'STUVIN Fixture Appointment Board',slotInterval:30,color:'#123ABC',serviceIds:[offeringId]}}}
  const windows=Array.from({length:7},(_,index)=>({day:index+1,startMinute:0,endMinute:1440}))
  const configuration={commandKey:randomUUID(),intent:{boardId,expectedBoardVersion:1,expectedVersion:0,value:{timezone,isPublic:true,instructors:[...new Set([selection.instructorId,...(selection.additionalInstructorIds??[])])].map(id=>({id,windows})),locations:[{id:selection.locationId,windows}],services:[{id:offeringId,windows}]}}}
  const input = {
    expectedVersion: 0, offeringId, offeringExpectedVersion: offering.version, name: offering.name,
    description: offering.description, durationMinutes: 60, status: 'ACTIVE', isAllLocations: true, addons: [],
  }
  if (process.env.STUVIN_TEST_SERVER_ENV === 'production') {
    const port = process.env.STUVIN_TEST_SERVER_PORT
    assert.match(port ?? '', /^\d{4,5}$/)
    const origin = `http://localhost:${port}`
    assert.ok(process.env.BETTER_AUTH_SECRET)
    const signature = createHmac('sha256', process.env.BETTER_AUTH_SECRET).update(session.token).digest('base64')
    const response = await fetch(origin + '/api/appointments/catalog', { method: 'POST', headers: {
      origin, 'content-type': 'application/json', 'x-tenant-slug': organizationId,
      'x-stuvin-expected-organization-id': organizationId, 'x-stuvin-expected-user-id': staffId,
      cookie: `better-auth.session_token=${session.token}.${encodeURIComponent(signature)}`,
    }, body: JSON.stringify({ kind: 'services', value: input }) })
    assert.equal(response.status, 200, 'Configure the E2E catalog through authenticated staff HTTP')
    const result = await response.json() as { data?: { id?: unknown } }
    const profile = await db.appointmentServiceProfile.findFirstOrThrow({ where: { organizationId, offeringId } })
    assert.equal(result.data?.id, profile.id)
    for(const [path,command] of [['/api/appointments/boards',board],['/api/appointments/boards/'+boardId+'/configuration',configuration]] as const){
      const saved=await fetch(origin+path,{method:'POST',headers:{origin,'content-type':'application/json','x-tenant-slug':organizationId,
        'x-stuvin-expected-organization-id':organizationId,'x-stuvin-expected-user-id':staffId,'x-stuvin-expected-session-id':session.id,
        cookie:`better-auth.session_token=${session.token}.${encodeURIComponent(signature)}`},body:JSON.stringify(command)})
      assert.equal(saved.status,200,'Configure the actual E2E Board through authenticated staff HTTP')
      const receipt=await saved.json() as {data?:{state?:string;commandKey?:string}}
      assert.equal(receipt.data?.state,'APPLIED');assert.equal(receipt.data?.commandKey,command.commandKey)
    }
    return { id: profile.id, staffSessionId: session.id, boardId }
  }
  const { AppointmentCatalogService } = await import('@stuvin/location/appointment-catalog')
  const profile = await new AppointmentCatalogService().saveService({ organizationId, userId: staffId, sessionId: session.id, actorKind: 'STAFF' }, input)
  const {AppointmentBoardService}=await import('@stuvin/location/appointment-board')
  const {AppointmentBoardConfigurationService}=await import('@stuvin/location/appointment-board-configuration')
  const authority={organizationId,userId:staffId,sessionId:session.id,actorKind:'STAFF' as const}
  await new AppointmentBoardService().execute(authority,board,'CREATE')
  await new AppointmentBoardConfigurationService().save(authority,configuration)
  return { id: profile.id, staffSessionId: session.id, boardId }
}

/** Only fixture-owned rows on an explicitly owned catalog clone may bypass immutable-history triggers. */
async function clearAppointmentFixture(organizationId: string, includeCatalog: boolean) {
  assert.equal(isolatedCustomerFixtureEnabled, true)
  assert.match(organizationId, /^customer_fixture_[a-f0-9]{32}$/)
  const url = new URL(process.env.DATABASE_URL!)
  assert.equal(url.username, 'stuvin'); assert.equal(url.port, '5434')
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
  const integratedClone = url.pathname === '/stuvin_web_gate_teacher_create_20261117_26'
  const boardClone = url.pathname === '/stuvin_web_gate_appointment_catalog_boards_20261102_22'
  const clone = integratedClone ? '26' : boardClone ? '22' : /^\/stuvin_web_gate_appointment_catalog_20261102_(20|21)$/.exec(url.pathname)?.[1]
  assert.ok(clone, 'Appointment fixture cleanup requires an approved catalog clone')
  const owner = new PrismaClient({ datasourceUrl: url.toString() })
  try {
    const [identity] = await owner.$queryRaw<Array<{ ownership: string; role: string }>>`SELECT shobj_description(oid,'pg_database') ownership, current_user::text role FROM pg_database WHERE datname=current_database()`
    assert.equal(identity?.role, 'stuvin')
    assert.equal(identity?.ownership, integratedClone ? 'STUVIN isolated Teacher CREATE 2026-11-17; clone26 from owned tuition_reversal_20261117_24; integrated schema145' : boardClone ? 'STUVIN isolated appointment catalog boards 2026-11-02; clone22 from owned appointment_catalog_20261102_21; baseline schema137' : `STUVIN isolated appointment catalog 2026-11-02; clone${clone} from owned network_c1_20261028_19; schema135`)
    await owner.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      const where = { organizationId }
      if (includeCatalog) {
        // Final teardown owns the entire declared customer fixture, including its financial documents.
        const tables=await tx.$queryRaw<Array<{name:string}>>`SELECT c.relname name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped)`
        for(const{name}of tables){assert.match(name,/^[a-z0-9_]+$/);await tx.$executeRawUnsafe(`DELETE FROM public."${name}" WHERE "organizationId"=$1`,organizationId)}
        await tx.session.deleteMany({where:{userId:organizationId.replace('customer_fixture_','customer_staff_')}})
        return
      }
      await tx.notificationDelivery.deleteMany({ where })
      await tx.notification.deleteMany({ where })
      await tx.outboxEvent.deleteMany({ where })
      await tx.auditLogBusiness.deleteMany({ where })
      await tx.appointmentCatalogQuote.deleteMany({ where })
      await tx.appointmentResource.deleteMany({ where })
      await tx.appointment.deleteMany({ where })
    })
  } finally { await owner.$disconnect() }
}

export async function resetAppointmentBookingFixture(organizationId: string) {
  await clearAppointmentFixture(organizationId, false)
}

export async function cleanupAppointmentCatalogFixture(organizationId: string) {
  await clearAppointmentFixture(organizationId, true)
}
