import { randomUUID } from 'node:crypto'
import { getUserPermissions } from '@stuvin/auth'
import { PrismaClient, type Prisma } from '@stuvin/db'
import { AppointmentCatalogService } from '../../src/appointment-catalog.service.ts'
import { AppointmentQuoteService } from '../../src/appointment-quote.ts'
import { AppointmentService } from '../../src/appointment.service.ts'
import { AppointmentBoardService } from '../../src/appointment-board.service.ts'
import { AppointmentBoardConfigurationService } from '../../src/appointment-board-configuration.service.ts'
import type { RequestAppointmentInput, TenantContext } from '../../src/appointment.types.ts'

const allocations: Record<string, string> = {
  stuvin_web_gate_appointment_boundary_20261027_13: 'STUVIN isolated parallel appointment boundary run 2026-10-27-13; cloned only from owned bank_application_bootstrap_20261026_09',
  stuvin_web_gate_appointment_catalog_20261102_20: 'STUVIN isolated appointment catalog 2026-11-02; clone20 from owned network_c1_20261028_19; schema135',
  stuvin_web_gate_appointment_catalog_20261102_21: 'STUVIN isolated appointment catalog 2026-11-02; clone21 from owned network_c1_20261028_19; schema135',
  stuvin_web_gate_appointment_catalog_boards_20261102_22: 'STUVIN isolated appointment catalog boards 2026-11-02; clone22 from owned appointment_catalog_20261102_21; baseline schema137',
}
const keys = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'] as const
const allocated = (database: string) => Object.prototype.hasOwnProperty.call(allocations, database)

export function appointmentAllocationSelected() {
  return keys.some(key => { try { return allocated(new URL(process.env[key] ?? '').pathname.slice(1)) } catch { return false } })
}

export function appointmentAllocation() {
  const urls = keys.map(key => new URL(process.env[key] ?? ''))
  const database = decodeURIComponent(urls[0]!.pathname.slice(1)), ownership = allocations[database]
  const roles = ['stuvin', 'stuvin_app', 'stuvin_platform_admin']
  if (!allocated(database) || typeof ownership !== 'string' || process.env.TEST_USE_APP_ROLE !== 'true' || !urls.every((url, index) =>
    ['postgres:', 'postgresql:'].includes(url.protocol) && decodeURIComponent(url.username) === roles[index]
    && ['localhost', '127.0.0.1'].includes(url.hostname) && url.port === '5434' && url.host === urls[0]!.host
    && url.pathname === urls[0]!.pathname && !url.hash
    && [...url.searchParams.keys()].every(key => ['schema', 'connection_limit', 'pool_timeout', 'connect_timeout'].includes(key))
    && url.searchParams.getAll('schema').every(value => value === 'public'))) {
    throw new Error('STUVIN appointment fixtures require an exact approved clone and all three actual PostgreSQL roles')
  }
  return { database, ownership, urls: urls.map(url => url.toString()) }
}

/** A real session and membership supply the context; no global role catalog is changed. */
export async function appointmentStaffContext(owner: PrismaClient, app: PrismaClient, organizationId: string, userId: string): Promise<TenantContext> {
  const session = await owner.session.create({ data: { userId, token: randomUUID(), expiresAt: new Date(Date.now() + 3600000) } })
  return app.$transaction(async tx => {
    await tx.$executeRaw`SELECT set_config('app.current_organization_id',${organizationId},true)`
    const membership = await tx.membership.findFirstOrThrow({ where: { organizationId, userId, deletedAt: null } })
    return { organizationId, userId, sessionId: session.id, role: membership.role, permissions: await getUserPermissions(userId, organizationId, tx) }
  })
}

/** Real price previews precede the actual service call. Invalid entities are still
 * rejected by the service under test, before its quote requirement. */
export function appointmentQuoteFixture(owner: PrismaClient, app: PrismaClient, context: TenantContext) {
  const catalog = new AppointmentCatalogService(app), quotes = new AppointmentQuoteService(app)
  const profiles = new Map<string, Promise<{ id: string }>>()
  const boards = new Map<string, Promise<string>>()
  const attempts = new WeakMap<RequestAppointmentInput, Promise<RequestAppointmentInput>>()
  const authority = () => ({ ...context, sessionId: context.sessionId!, actorKind: 'STAFF' as const })
  function configure(offeringId: string, durationMinutes = 60) {
    const key = JSON.stringify([offeringId, durationMinutes])
    let pending = profiles.get(key)
    if (!pending) {
      pending = (async () => {
        const offering = await owner.offering.findFirstOrThrow({ where: { id: offeringId, organizationId: context.organizationId }, include: { prices: true } })
        const profile = await owner.appointmentServiceProfile.findFirst({ where: { offeringId, organizationId: context.organizationId } })
        if (profile?.durationMinutes === durationMinutes) return profile
        return catalog.saveService(authority(), { ...(profile ? { id: profile.id } : {}), offeringId,
          expectedVersion: profile?.version ?? 0, offeringExpectedVersion: offering.version, name: offering.name,
          durationMinutes, status: 'ACTIVE', isAllLocations: true, addons: [],
          ...(offering.prices.length ? {} : { price: '100000', currency: 'VND' }) })
      })()
      profiles.set(key, pending)
      void pending.catch(() => profiles.delete(key))
    }
    return pending
  }
  function boardFor(offeringId:string,instructorId:string,locationId:string){
    const key=JSON.stringify([offeringId,instructorId,locationId])
    let pending=boards.get(key)
    if(!pending){
      pending=(async()=>{
        const organizationId=context.organizationId,boardId='board_native_'+randomUUID().replaceAll('-','')
        const organization=await owner.organization.findUniqueOrThrow({where:{id:organizationId},select:{timezone:true}})
        const windows=Array.from({length:7},(_,index)=>({day:index+1,startMinute:0,endMinute:1440}))
        await new AppointmentBoardService(app).execute(authority(),{commandKey:randomUUID(),intent:{operation:'CREATE',id:boardId,expectedVersion:0,value:{name:'STUVIN declared native appointment Board',slotInterval:15,color:'#123ABC',serviceIds:[offeringId]}}},'CREATE')
        await new AppointmentBoardConfigurationService(app).save(authority(),{commandKey:randomUUID(),intent:{boardId,expectedBoardVersion:1,expectedVersion:0,value:{timezone:organization.timezone,isPublic:false,instructors:[{id:instructorId,windows}],locations:[{id:locationId,windows}],services:[{id:offeringId,windows}]}}})
        return boardId
      })()
      boards.set(key,pending);void pending.catch(()=>boards.delete(key))
    }
    return pending
  }
  function prepare(input: RequestAppointmentInput) {
    if (input.catalogQuoteId && input.catalogQuoteHash) return Promise.resolve(input)
    let pending = attempts.get(input)
    if (!pending) {
      pending = (async () => {
        const organizationId = context.organizationId, instructorId = input.instructorProfileId ?? input.teacherId
        if (!instructorId || !input.locationId) return input
        const [instructor, location, room, resources] = await Promise.all([
          owner.instructorProfile.findFirst({ where: { id: instructorId, organizationId }, include: { staffProfile: true } }),
          owner.location.findFirst({ where: { id: input.locationId, organizationId } }),
          input.roomId ? owner.room.findFirst({ where: { id: input.roomId, organizationId, locationId: input.locationId } }) : null,
          owner.resource.findMany({ where: { id: { in: input.resourceIds ?? [] }, organizationId, locationId: input.locationId } }),
        ])
        if (!instructor || instructor.status !== 'ACTIVE' || instructor.deletedAt
          || (instructor.staffProfileId && (!instructor.staffProfile || instructor.staffProfile.status !== 'ACTIVE' || instructor.staffProfile.deletedAt))
          || !location || location.status !== 'ACTIVE' || location.deletedAt
          || (input.roomId && (!room || room.status !== 'ACTIVE' || room.deletedAt))
          || resources.length !== (input.resourceIds ?? []).length || resources.some(row => row.status !== 'ACTIVE' || row.deletedAt || (row.roomId && row.roomId !== input.roomId))) return input
        const profile = await configure(input.offeringId, input.durationMinutes ?? 60)
        const boardId=await boardFor(input.offeringId,instructorId,input.locationId)
        const quote = await quotes.create(authority(), { boardId,serviceId: profile.id, instructorId, locationId: input.locationId,
          roomId: input.roomId ?? null, resourceIds: input.resourceIds ?? [], addons: [], startAt: new Date(input.startAt).toISOString() })
        return { ...input, catalogQuoteId: quote.id, catalogQuoteHash: quote.hash }
      })()
      attempts.set(input, pending)
      void pending.catch(() => attempts.delete(input))
    }
    return pending
  }
  function service(actual: AppointmentService): AppointmentService {
    return new Proxy(actual, { get(target, property) {
      if (property === 'requestAppointment') return async (ctx: TenantContext, input: RequestAppointmentInput) => target.requestAppointment(ctx, await prepare(input))
      const value: unknown = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    } })
  }
  return { configure, prepare, service }
}

/** Bounded forensic cleanup for these explicitly owned native fixture namespaces. */
export async function clearAppointmentCatalog(tx: Prisma.TransactionClient, organizationIds: string[]) {
  if (!organizationIds.length || organizationIds.some(id => !/^appt_(?:participant|concurrency|entity)_/.test(id))) throw new Error('STUVIN appointment cleanup namespace mismatch')
  await tx.$executeRaw`SET LOCAL session_replication_role=replica`
  const where = { organizationId: { in: organizationIds } }
  await tx.appointmentCatalogQuote.deleteMany({ where })
  await tx.appointmentBoardInstructor.deleteMany({where});await tx.appointmentBoardLocation.deleteMany({where})
  await tx.appointmentBoardConfiguration.deleteMany({where});await tx.appointmentBoardConfigurationCommand.deleteMany({where})
  await tx.appointmentBoardService.deleteMany({where});await tx.appointmentBoardCommand.deleteMany({where});await tx.appointmentBoard.deleteMany({where})
  await tx.appointmentServiceAddon.deleteMany({ where }); await tx.appointmentServiceLevelRate.deleteMany({ where }); await tx.appointmentInstructorServiceRate.deleteMany({ where })
  await tx.appointmentInstructorLevel.deleteMany({ where }); await tx.appointmentPriceLevel.deleteMany({ where }); await tx.appointmentCatalogAddon.deleteMany({ where })
  await tx.appointmentServiceProfile.deleteMany({ where }); await tx.appointmentCatalogCategory.deleteMany({ where }); await tx.appointmentCatalogRevision.deleteMany({ where })
  await tx.auditLogBusiness.deleteMany({ where }); await tx.featureFlag.deleteMany({ where })
}
