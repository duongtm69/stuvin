import { randomUUID,createHash } from 'node:crypto'
import { Prisma, prisma, withTenantContext, type PrismaClient, type Appointment, type Invoice, type TenantPrismaClient } from '@stuvin/db'
import { requirePermission } from '@stuvin/auth'
import { Money } from '@stuvin/finance/money'
import { OverlapValidator } from './overlap.validator.ts'
import { AppointmentCatalogError, parseQuoteRequest, type CatalogAuthority, type AppointmentQuoteTerms, type AppointmentQuoteView, type AppointmentBindingRecovery,type CustomerAppointmentRecoveryIntent,appointmentBookingIntent,appointmentBookingFeaturesEnabled } from './appointment-catalog.contract.ts'

/** Match global credential revocation: lock the user before the session, then recheck expiry after waits. */
export async function lockAppointmentSession(tx: Prisma.TransactionClient, authority: CatalogAuthority) {
  const [identity] = await tx.$queryRaw<Array<{ role: string; safe: boolean; organizationId: string | null }>>`
    SELECT current_user AS role,NOT rolsuper AND NOT rolbypassrls AS safe,current_setting('app.current_organization_id',true) AS "organizationId"
    FROM pg_catalog.pg_roles WHERE rolname=current_user`
  if (!identity || identity.role !== 'stuvin_app' || !identity.safe || identity.organizationId !== authority.organizationId
    || !authority.userId || !authority.sessionId) throw new AppointmentCatalogError('APPOINTMENT_CATALOG_CONTEXT_REQUIRED',403,'Phiên làm việc lịch hẹn chưa hợp lệ.')
  const unavailable = () => new AppointmentCatalogError('APPOINTMENT_CATALOG_SESSION_UNAVAILABLE',401,'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
  const users = await tx.$queryRaw<Array<{id:string;disabledAt:Date|null}>>`SELECT id,"disabledAt" FROM public.users WHERE id=${authority.userId} FOR SHARE`
  if (users.length !== 1 || users[0]!.disabledAt) throw unavailable()
  const sessions = await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM public.sessions WHERE id=${authority.sessionId} AND "userId"=${authority.userId} FOR SHARE`
  if (sessions.length !== 1) throw unavailable()
  const current = await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM public.sessions WHERE id=${authority.sessionId} AND "userId"=${authority.userId} AND "expiresAt">clock_timestamp()`
  if (current.length !== 1) throw unavailable()
}
export async function setAppointmentCatalogActor(tx: Prisma.TransactionClient, authority: CatalogAuthority, staffPermission = 'appointment.read',operation:'NEW'|'HISTORY'='NEW') {
  await lockAppointmentSession(tx,authority)
  await tx.$executeRaw`SELECT set_config('app.current_user_id',${authority.userId},true),set_config('app.current_session_id',${authority.sessionId},true)`
  if(authority.actorKind==='STAFF') await tx.$queryRaw`SELECT public.stuvin_appointment_staff_context(${staffPermission})`
  else if(operation==='HISTORY')await tx.$queryRaw`SELECT public.stuvin_appointment_history_actor(${authority.actorKind})`
  else await tx.$queryRaw`SELECT public.stuvin_appointment_actor(${authority.actorKind})`
}
function terms(raw: unknown): AppointmentQuoteTerms {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new AppointmentCatalogError('APPOINTMENT_QUOTE_CORRUPT',409,'Báo giá cần được kiểm tra lại.')
  const value = raw as AppointmentQuoteTerms
  if (value.schemaVersion !== 1 || !Array.isArray(value.addons) || !Array.isArray(value.resourceIds)
    || typeof value.amount !== 'string' || typeof value.currency !== 'string' || !Number.isInteger(value.durationMinutes)
    || value.durationMinutes < 1 || value.durationMinutes > 1440) throw new AppointmentCatalogError('APPOINTMENT_QUOTE_CORRUPT',409,'Báo giá cần được kiểm tra lại.')
  new Money(value.amount,value.currency)
  return value
}
interface QuoteRow { id: string; snapshot: Prisma.JsonValue; snapshotHash: string; expiresAt: Date; boundAppointmentId: string | null; revokedAt:Date|null; amount: Prisma.Decimal; currency: string; durationMinutes: number; boardId:string|null;boardVersion:number|null;boardConfigurationVersion:number|null }
const quoteBoard=(row:Pick<QuoteRow,'boardId'|'boardVersion'|'boardConfigurationVersion'>)=>row.boardId&&row.boardVersion&&row.boardConfigurationVersion?{boardId:row.boardId,boardVersion:row.boardVersion,configurationVersion:row.boardConfigurationVersion}:null
export class AppointmentQuoteService {
  constructor(private readonly db: PrismaClient = prisma) {}
  async create(authority: CatalogAuthority, raw: unknown): Promise<AppointmentQuoteView> {
    return withTenantContext(authority.organizationId, tx => this.createWithinTransaction(tx,authority,raw),this.db,{ isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted })
  }
  /** Caller must use the same tenant transaction for studio wall-time normalization. */
  async createWithinTransaction(tx:Prisma.TransactionClient,authority:CatalogAuthority,raw:unknown):Promise<AppointmentQuoteView> {
      const input=parseQuoteRequest(raw)
      await setAppointmentCatalogActor(tx,authority)
      if (authority.actorKind === 'STAFF') await requirePermission(authority.userId,authority.organizationId,'appointment.read',tx)
      const id = `aq_${randomUUID().replaceAll('-','')}`
      const rows = await tx.$queryRaw<QuoteRow[]>`WITH terms AS MATERIALIZED (
        SELECT public.stuvin_appointment_quote_terms(${input.serviceId},${input.instructorId},${input.locationId},${input.roomId},
          ${JSON.stringify(input.resourceIds)}::jsonb,${JSON.stringify(input.addons)}::jsonb,${input.startAt}::timestamptz AT TIME ZONE 'UTC',${authority.actorKind}) AS value
      ) INSERT INTO public.appointment_catalog_quotes
        (id,"organizationId","actorUserId","actorSessionId","actorKind","serviceId","offeringId","instructorId","locationId","roomId","boardId","startAt","endAt","durationMinutes",amount,currency,snapshot,"snapshotHash","issuedAt","expiresAt")
        SELECT ${id},${authority.organizationId},${authority.userId},${authority.sessionId},${authority.actorKind},${input.serviceId},value->>'offeringId',${input.instructorId},${input.locationId},${input.roomId},${input.boardId??null},
          ${input.startAt}::timestamptz AT TIME ZONE 'UTC',(value->>'endAt')::timestamptz AT TIME ZONE 'UTC',(value->>'durationMinutes')::int,(value->>'amount')::numeric,value->>'currency',value,public.stuvin_appointment_quote_hash(value),
          (statement_timestamp() AT TIME ZONE 'UTC')::timestamp(3),LEAST((statement_timestamp() AT TIME ZONE 'UTC')::timestamp(3)+interval '10 minutes',${input.startAt}::timestamptz AT TIME ZONE 'UTC') FROM terms
        RETURNING id,snapshot,"snapshotHash","expiresAt","boundAppointmentId",amount,currency,"durationMinutes","boardId","boardVersion","boardConfigurationVersion"`
      const row=rows[0]
      if (!row) throw new AppointmentCatalogError('APPOINTMENT_QUOTE_UNAVAILABLE',409,'Chưa tạo được báo giá.')
      const snapshot=terms(row.snapshot)
      if (input.expectedPriceLevelId !== undefined && input.expectedPriceLevelId !== snapshot.priceSource.levelId) throw new AppointmentCatalogError('APPOINTMENT_PRICE_LEVEL_CHANGED',409,'Mức giá của huấn luyện viên đã thay đổi. Vui lòng xem báo giá mới.')
      const overlap=await new OverlapValidator(tx as unknown as TenantPrismaClient).checkOverlaps({ organizationId:authority.organizationId,
        instructorProfileId:snapshot.instructorId,locationId:snapshot.locationId,roomId:snapshot.roomId,resourceIds:snapshot.resourceIds,
        startAt:new Date(snapshot.startAt),endAt:new Date(snapshot.endAt) })
      return { id:row.id,hash:row.snapshotHash,expiresAt:row.expiresAt.toISOString(),terms:snapshot,available:!overlap.hasOverlap,conflictReason:overlap.reason ?? null,board:quoteBoard(row) }
  }
  /** Read-only disposition across reload/session renewal. The quote row lock serializes with every binding writer. */
  async recoverBinding(authority:CatalogAuthority,id:string,hash:string,commandKey:string|null,intent:CustomerAppointmentRecoveryIntent|null,closeUnbound=false):Promise<AppointmentBindingRecovery>{
    if(authority.actorKind!=='PORTAL')throw new AppointmentCatalogError('APPOINTMENT_RECOVERY_CONTEXT_REQUIRED',403,'Chỉ chủ yêu cầu được đối chiếu lịch hẹn.')
    return withTenantContext(authority.organizationId,async tx=>{
      await setAppointmentCatalogActor(tx,authority,'appointment.read','HISTORY')
      // Keep actor → subscription → feature rows → quote ordering consistent with new bookings.
      const [subscription]=await tx.$queryRaw<Array<{status:string}>>`SELECT status::text status FROM public.platform_subscriptions WHERE "organizationId"=${authority.organizationId} FOR SHARE`
      await tx.$queryRaw`SELECT id FROM public.feature_flags WHERE "organizationId"=${authority.organizationId} AND key IN ('feature_appointments_enabled','feature_customer_portal_enabled') ORDER BY id FOR SHARE`
      const base={organizationId:authority.organizationId,quoteId:id,quoteHash:hash}
      const [row]=await tx.$queryRaw<Array<QuoteRow&{actorUserId:string;actorSessionId:string}>>`SELECT * FROM public.appointment_catalog_quotes WHERE id=${id} AND "organizationId"=${authority.organizationId} AND "actorUserId"=${authority.userId} AND "actorKind"=${authority.actorKind} FOR UPDATE`
      if(!row)return{state:'UNKNOWN',...base}
      if(row.snapshotHash!==hash)throw new AppointmentCatalogError('APPOINTMENT_QUOTE_CONTEXT_CONFLICT',409,'Mã báo giá không khớp yêu cầu đã lưu.')
      const [proof]=await tx.$queryRaw<Array<{valid:boolean;expired:boolean}>>`SELECT "snapshotHash"=public.stuvin_appointment_quote_hash(snapshot) AS valid,"expiresAt"<=clock_timestamp() AT TIME ZONE 'UTC' AS expired FROM public.appointment_catalog_quotes WHERE id=${id} AND "organizationId"=${authority.organizationId}`
      if(!proof?.valid)throw new AppointmentCatalogError('APPOINTMENT_QUOTE_CORRUPT',409,'Hồ sơ báo giá cần đối chiếu.')
      if(row.boundAppointmentId){
        const appointment=await tx.appointment.findFirst({where:{id:row.boundAppointmentId,organizationId:authority.organizationId,catalogQuoteId:id}})
        const snapshot=appointment?.serviceSnapshot,binding=snapshot&&typeof snapshot==='object'&&!Array.isArray(snapshot)?snapshot.catalogQuote:null
        if(!appointment||!binding||typeof binding!=='object'||Array.isArray(binding)||binding.id!==id||binding.hash!==hash||!appointment.priceAmount?.eq(row.amount)||appointment.currency!==row.currency||appointment.durationMinutes!==row.durationMinutes)throw new AppointmentCatalogError('APPOINTMENT_QUOTE_COMMERCIAL_CONFLICT',409,'Lịch hẹn cần kiểm tra đối chiếu trước khi tạo yêu cầu khác.')
        // Receipt visibility follows current buyer/participant grants, not merely any access in the studio.
        await tx.$queryRaw`SELECT id FROM public.customer_portal_accesses WHERE "organizationId"=${authority.organizationId} AND "userId"=${authority.userId} AND "customerProfileId"=${appointment.customerId} FOR SHARE`
        await tx.$queryRaw`SELECT id FROM public.customer_profiles WHERE "organizationId"=${authority.organizationId} AND id IN (${appointment.customerId},${appointment.customerProfileId}) ORDER BY id FOR SHARE`
        const access=await tx.customerPortalAccess.findFirst({where:{organizationId:authority.organizationId,userId:authority.userId,customerProfileId:appointment.customerId??'',status:'ACTIVE',deletedAt:null,customerProfile:{status:'ACTIVE',deletedAt:null,archivedAt:null}}})
        const participant=await tx.customerProfile.findFirst({where:{id:appointment.customerProfileId??'',organizationId:authority.organizationId,status:'ACTIVE',deletedAt:null,archivedAt:null}})
        if(!access||!participant)throw new AppointmentCatalogError('APPOINTMENT_BUYER_ACCESS_REQUIRED',403,'Quyền xem kết quả yêu cầu cũ không còn hợp lệ. Vui lòng đối chiếu với studio.')
        if(appointment.customerId!==appointment.customerProfileId){
          await tx.$queryRaw`SELECT id FROM public.customer_relationships WHERE "organizationId"=${authority.organizationId} AND "customerId"=${appointment.customerId} AND "relatedCustomerId"=${appointment.customerProfileId} FOR SHARE`
          const now=new Date(),relationship=await tx.customerRelationship.findFirst({where:{organizationId:authority.organizationId,customerId:appointment.customerId??'',relatedCustomerId:appointment.customerProfileId??'',relationshipType:{in:['PARENT','GUARDIAN']},status:'ACTIVE',deletedAt:null,effectiveDate:{lte:now},OR:[{endDate:null},{endDate:{gt:now}}]}})
          if(!relationship)throw new AppointmentCatalogError('APPOINTMENT_DEPENDENT_ACCESS_REQUIRED',403,'Quyền xem kết quả lịch hẹn của người học không còn hợp lệ.')
        }
        const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
        const matchesCommand=!!commandKey&&appointment.idempotencyKey===`portal-appointment:${digest([authority.organizationId,authority.userId,appointment.customerId,commandKey])}`
        const expected=intent?digest(appointmentBookingIntent({actorUserId:authority.userId,buyerId:appointment.customerId,participantId:appointment.customerId,offeringId:intent.offeringId,instructorId:intent.instructorId,locationId:intent.locationId,roomId:intent.roomId,resourceIds:intent.resourceIds,startAt:intent.startAt,endAt:new Date(Date.parse(intent.startAt)+intent.durationMinutes*60000).toISOString(),notes:intent.notes,mode:'REQUESTED',holdDurationSeconds:900,catalogQuoteId:id,catalogQuoteHash:hash})):null
        const matchesIntent=!!expected&&snapshot&&typeof snapshot==='object'&&!Array.isArray(snapshot)&&snapshot.intentHash===expected&&snapshot.actorUserId===authority.userId&&snapshot.bookingMode==='REQUESTED'
        return{state:'RECORDED',...base,appointmentId:appointment.id,status:appointment.status,removed:appointment.deletedAt!==null,matchesCommand,matchesIntent:!!matchesIntent}
      }
      // Under this lock an expired unbound quote can never later commit a valid booking.
      // Missing/corrupt rows and active quotes from another session never grant replacement authority.
      if(row.revokedAt)return{state:'UNBOUND_REVOKED',...base}
      if(proof.expired)return{state:'UNBOUND_EXPIRED',...base}
      if(closeUnbound){
        const count=await tx.$executeRaw`UPDATE public.appointment_catalog_quotes SET "revokedAt"=(statement_timestamp() AT TIME ZONE 'UTC')::timestamp(3),"revokedBySessionId"=${authority.sessionId} WHERE id=${id} AND "organizationId"=${authority.organizationId} AND "boundAppointmentId" IS NULL AND "revokedAt" IS NULL`
        if(count!==1)throw new AppointmentCatalogError('APPOINTMENT_QUOTE_BINDING_CONFLICT',409,'Yêu cầu đã thay đổi. Vui lòng đối chiếu lại.')
        return{state:'UNBOUND_REVOKED',...base}
      }
      const flags=await tx.featureFlag.findMany({where:{organizationId:authority.organizationId,key:{in:['feature_appointments_enabled','feature_customer_portal_enabled']}},select:{key:true,enabled:true}})
      let bookingEnabled=appointmentBookingFeaturesEnabled(flags,authority.actorKind,subscription?.status)&&!!row.boardId
      if(bookingEnabled){
        const frozen=terms(row.snapshot)
        await tx.$executeRawUnsafe('SAVEPOINT appointment_recovery_eligibility')
        try{
          const [selection]=await tx.$queryRaw<Array<{value:Prisma.JsonValue|null}>>`SELECT public.stuvin_board_eligibility(${row.boardId},${frozen.offeringId},${frozen.instructorId},${frozen.locationId},${frozen.startAt}::timestamptz AT TIME ZONE 'UTC',${frozen.endAt}::timestamptz AT TIME ZONE 'UTC',${authority.actorKind}) value`
          const [catalog]=await tx.$queryRaw<Array<{valid:boolean}>>`SELECT ${frozen.catalogRevision}::integer=COALESCE((SELECT version FROM public.appointment_catalog_revisions WHERE "organizationId"=${authority.organizationId}),0)
            AND EXISTS(SELECT 1 FROM public.offerings WHERE "organizationId"=${authority.organizationId} AND id=${frozen.offeringId} AND version=${frozen.offeringVersion} AND status='ACTIVE' AND "deletedAt" IS NULL)
            AND EXISTS(SELECT 1 FROM public.appointment_service_profiles WHERE "organizationId"=${authority.organizationId} AND id=${frozen.serviceId} AND version=${frozen.serviceVersion} AND status='ACTIVE') AS valid`
          bookingEnabled=!!catalog?.valid&&!!selection?.value&&typeof selection.value==='object'&&!Array.isArray(selection.value)&&selection.value.boardVersion===row.boardVersion&&selection.value.configurationVersion===row.boardConfigurationVersion
          await tx.$executeRawUnsafe('RELEASE SAVEPOINT appointment_recovery_eligibility')
        }catch(error){
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT appointment_recovery_eligibility')
          await tx.$executeRawUnsafe('RELEASE SAVEPOINT appointment_recovery_eligibility')
          const failure=error as {code?:unknown;meta?:{message?:unknown}}
          if(failure?.code!=='P2010'||!/(?:APPOINTMENT_CATALOG_(?:FEATURE_DISABLED|STUDIO_RESTRICTED|PERMISSION_REQUIRED|PORTAL_ACCESS_REQUIRED|ORGANIZATION_UNAVAILABLE|MEMBERSHIP_UNAVAILABLE))\b/.test(String(failure.meta?.message??'')))throw error
          bookingEnabled=false
        }
      }
      return{state:'UNBOUND_ACTIVE',...base,sameSession:row.actorSessionId===authority.sessionId,bookingEnabled,expiresAt:row.expiresAt.toISOString()}
    },this.db,{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted})
  }
  async get(authority: CatalogAuthority,id:string):Promise<AppointmentQuoteView> {
    return withTenantContext(authority.organizationId,async tx=>{
      await setAppointmentCatalogActor(tx,authority)
      const row=await tx.appointmentCatalogQuote.findFirst({where:{id,organizationId:authority.organizationId,actorUserId:authority.userId,actorSessionId:authority.sessionId,actorKind:authority.actorKind}})
      if (!row) throw new AppointmentCatalogError('APPOINTMENT_QUOTE_NOT_FOUND',404,'Không tìm thấy báo giá.')
      const snapshot=terms(row.snapshot)
      const overlap=await new OverlapValidator(tx as unknown as TenantPrismaClient).checkOverlaps({ organizationId:authority.organizationId,
        instructorProfileId:snapshot.instructorId,locationId:snapshot.locationId,roomId:snapshot.roomId,resourceIds:snapshot.resourceIds,startAt:new Date(snapshot.startAt),endAt:new Date(snapshot.endAt) })
      const [fresh]=await tx.$queryRaw<Array<{valid:boolean}>>`SELECT (
        ${snapshot.catalogRevision}::integer=COALESCE((SELECT version FROM public.appointment_catalog_revisions WHERE "organizationId"=${authority.organizationId}),0)
        AND EXISTS(SELECT 1 FROM public.offerings WHERE id=${snapshot.offeringId} AND "organizationId"=${authority.organizationId} AND version=${snapshot.offeringVersion} AND status='ACTIVE' AND "deletedAt" IS NULL)
        AND EXISTS(SELECT 1 FROM public.appointment_service_profiles WHERE id=${snapshot.serviceId} AND "organizationId"=${authority.organizationId} AND version=${snapshot.serviceVersion} AND status='ACTIVE')
      ) AS valid`
      const [selection]=row.boardId?await tx.$queryRaw<Array<{value:Prisma.JsonValue|null}>>`SELECT public.stuvin_board_eligibility(${row.boardId},${snapshot.offeringId},${snapshot.instructorId},${snapshot.locationId},${snapshot.startAt}::timestamptz AT TIME ZONE 'UTC',${snapshot.endAt}::timestamptz AT TIME ZONE 'UTC',${authority.actorKind}) value`:[]
      const boardCurrent=!!row.boardId&&selection?.value&&typeof selection.value==='object'&&!Array.isArray(selection.value)&&selection.value.boardVersion===row.boardVersion&&selection.value.configurationVersion===row.boardConfigurationVersion
      const reason=row.boundAppointmentId?'APPOINTMENT_QUOTE_ALREADY_USED':row.revokedAt?'APPOINTMENT_QUOTE_REVOKED':row.expiresAt<=new Date()?'APPOINTMENT_QUOTE_EXPIRED':!fresh?.valid?'APPOINTMENT_QUOTE_STALE':!boardCurrent?'APPOINTMENT_BOARD_SELECTION_STALE':overlap.reason??null
      return {id:row.id,hash:row.snapshotHash,expiresAt:row.expiresAt.toISOString(),terms:snapshot,available:!row.boundAppointmentId&&!row.revokedAt&&row.expiresAt>new Date()&&!!fresh?.valid&&!!boardCurrent&&!overlap.hasOverlap,conflictReason:reason,board:quoteBoard(row)}
    },this.db,{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted})
  }
}

/** Called only after durable request replay lookup, in the existing booking transaction. */
export async function readAppointmentQuoteForBooking(tx:Prisma.TransactionClient,authority:CatalogAuthority,id:string,hash:string,
  selection:{offeringId:string;instructorId:string;locationId:string;roomId:string|null;resourceIds:string[];startAt:Date}) {
  await setAppointmentCatalogActor(tx,authority, 'appointment.manage')
  const [row]=await tx.$queryRaw<Array<QuoteRow&{actorUserId:string;actorSessionId:string;actorKind:string}>>`SELECT * FROM public.appointment_catalog_quotes WHERE id=${id} AND "organizationId"=${authority.organizationId} FOR UPDATE`
  if (!row||row.actorKind!==authority.actorKind||row.actorUserId!==authority.userId||row.actorSessionId!==authority.sessionId||row.snapshotHash!==hash) throw new AppointmentCatalogError('APPOINTMENT_QUOTE_CONTEXT_CONFLICT',409,'Báo giá không thuộc phiên làm việc hiện tại.')
  if(row.revokedAt)throw new AppointmentCatalogError('APPOINTMENT_QUOTE_REVOKED',409,'Yêu cầu cũ đã kết thúc. Vui lòng chọn báo giá mới.')
  if(row.boundAppointmentId)throw new AppointmentCatalogError('APPOINTMENT_QUOTE_ALREADY_USED',409,'Báo giá đã gắn với lịch hẹn khác. Hãy kiểm tra yêu cầu trước đó.')
  const snapshot=terms(row.snapshot)
  const [live]=await tx.$queryRaw<Array<{valid:boolean}>>`SELECT "expiresAt">clock_timestamp() AT TIME ZONE 'UTC' AS valid FROM public.appointment_catalog_quotes WHERE id=${id}`
  if(!live?.valid)throw new AppointmentCatalogError('APPOINTMENT_QUOTE_EXPIRED',409,'Báo giá đã hết hạn. Vui lòng lấy báo giá mới.')
  if(snapshot.offeringId!==selection.offeringId||snapshot.instructorId!==selection.instructorId||snapshot.locationId!==selection.locationId
    ||snapshot.roomId!==selection.roomId||Date.parse(snapshot.startAt)!==selection.startAt.getTime()||JSON.stringify(snapshot.resourceIds)!==JSON.stringify([...selection.resourceIds].sort()))
    throw new AppointmentCatalogError('APPOINTMENT_QUOTE_SELECTION_CONFLICT',409,'Lựa chọn lịch hẹn đã thay đổi. Vui lòng xem lại báo giá.')
  return {id:row.id,hash:row.snapshotHash,terms:snapshot,amount:row.amount,currency:row.currency,startAt:new Date(snapshot.startAt),endAt:new Date(snapshot.endAt),durationMinutes:snapshot.durationMinutes}
}
export async function bindAppointmentQuote(tx:Prisma.TransactionClient,organizationId:string,quoteId:string,appointmentId:string) {
  const updated=await tx.$executeRaw`UPDATE public.appointment_catalog_quotes SET "boundAppointmentId"=${appointmentId} WHERE id=${quoteId} AND "organizationId"=${organizationId} AND "boundAppointmentId" IS NULL AND "revokedAt" IS NULL`
  if(updated!==1)throw new AppointmentCatalogError('APPOINTMENT_QUOTE_BINDING_CONFLICT',409,'Báo giá đã thay đổi hoặc đã được sử dụng.')
}

/** A paid booking uses its frozen quote, not today's mutable catalog or quote TTL. */
export async function verifyAppointmentQuoteForPayment(tx:Prisma.TransactionClient,appointment:Appointment,invoice:Invoice,expected?:{id:string;hash:string}) {
  if(!appointment.catalogQuoteId)return expected?'CATALOG_QUOTE_MISSING':null
  if(!expected||expected.id!==appointment.catalogQuoteId)return 'CATALOG_QUOTE_ENVELOPE_MISSING'
  const quote=await tx.appointmentCatalogQuote.findFirst({where:{id:appointment.catalogQuoteId,organizationId:appointment.organizationId,boundAppointmentId:appointment.id}})
  if(!quote||quote.revokedAt||quote.snapshotHash!==expected.hash||!quote.amount.eq(invoice.amount)||quote.currency!==invoice.currency
    ||appointment.durationMinutes!==quote.durationMinutes||!appointment.priceAmount?.eq(quote.amount)||appointment.currency!==quote.currency)return 'CATALOG_QUOTE_COMMERCIAL_CONFLICT'
  const snapshot=appointment.serviceSnapshot
  const binding=snapshot&&typeof snapshot==='object'&&!Array.isArray(snapshot)?snapshot.catalogQuote:null
  if(!binding||typeof binding!=='object'||Array.isArray(binding)||binding.id!==quote.id||binding.hash!==quote.snapshotHash)return 'CATALOG_QUOTE_SNAPSHOT_MISSING'
  const [proof]=await tx.$queryRaw<Array<{valid:boolean}>>`SELECT "snapshotHash"=public.stuvin_appointment_quote_hash(snapshot) AS valid FROM public.appointment_catalog_quotes WHERE id=${quote.id} AND "organizationId"=${appointment.organizationId}`
  return proof?.valid?null:'CATALOG_QUOTE_HASH_CONFLICT'
}

/** Current staff may confirm a previously bound commercial agreement without repricing it. */
export async function readBoundAppointmentQuote(tx:Prisma.TransactionClient,authority:CatalogAuthority,appointment:Appointment){
  await setAppointmentCatalogActor(tx,authority,'appointment.manage')
  const row=await tx.appointmentCatalogQuote.findFirst({where:{id:appointment.catalogQuoteId??'',organizationId:authority.organizationId,boundAppointmentId:appointment.id}})
  if(!row||!appointment.priceAmount?.eq(row.amount)||appointment.currency!==row.currency||appointment.durationMinutes!==row.durationMinutes)throw new AppointmentCatalogError('APPOINTMENT_QUOTE_COMMERCIAL_CONFLICT',409,'Hồ sơ báo giá của lịch hẹn cần đối chiếu.')
  return row
}
