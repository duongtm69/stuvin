import { Prisma, prisma, withTenantContext, type PrismaClient } from '@stuvin/db'
import { AppointmentCatalogError, type CatalogAuthority } from './appointment-catalog.contract.ts'
import { parseAppointmentSlotsRequest, type AppointmentSlotsView } from './appointment-availability.contract.ts'
import { lockAppointmentSession, setAppointmentCatalogActor } from './appointment-quote.ts'
import { OverlapValidator } from './overlap.validator.ts'

type Board = {id:string;version:number;configurationVersion:number;timezone:string;slotInterval:number}
type Candidate = {startAt:Date;endAt:Date;localStart:string;utcOffsetMinutes:number}
type Busy = {startAt:Date;endAt:Date}

/** Suggestions, not reservations. Quote/bind continue to arbitrate the actual booking under calendar locks. */
export class AppointmentAvailabilityService {
  constructor(private readonly db: PrismaClient = prisma) {}
  async listDay(authority: CatalogAuthority,raw: unknown): Promise<AppointmentSlotsView> {
    const input=parseAppointmentSlotsRequest(raw)
    if (authority.actorKind !== 'PORTAL') throw new AppointmentCatalogError('APPOINTMENT_SLOTS_PORTAL_REQUIRED',403,'Khung giờ công khai chỉ dành cho khách có quyền truy cập hiện hành.')
    return withTenantContext(authority.organizationId,async tx=>{
      await setAppointmentCatalogActor(tx,authority)
      const [board]=await tx.$queryRaw<Board[]>`SELECT b.id,b.version,c.version "configurationVersion",c.timezone,b."slotInterval"
        FROM public.appointment_boards b JOIN public.appointment_board_configurations c ON c."organizationId"=b."organizationId" AND c."boardId"=b.id
        WHERE b."organizationId"=${authority.organizationId} AND b.id=${input.boardId} AND b."deletedAt" IS NULL AND c."isPublic" FOR SHARE OF b,c`
      if (!board) throw new AppointmentCatalogError('APPOINTMENT_BOARD_SELECTION_UNAVAILABLE',409,'Bảng lịch công khai chưa khả dụng. Vui lòng tải lại lựa chọn.')
      if (board.version !== input.expectedBoardVersion || board.configurationVersion !== input.expectedConfigurationVersion) throw new AppointmentCatalogError('APPOINTMENT_BOARD_SELECTION_STALE',409,'Cấu hình bảng lịch đã thay đổi. Vui lòng tải lại và chọn khung giờ.')
      // A local midnight can itself repeat. Casting midnight AT TIME ZONE chooses one fold,
      // so find all UTC minutes belonging to this local date within a bounded three-UTC-day envelope.
      const [bounds]=await tx.$queryRaw<Array<{startAt:Date;endAt:Date}>>`WITH minutes AS (
        SELECT point FROM generate_series(${input.date}::date::timestamp-interval '1 day',${input.date}::date::timestamp+interval '2 days'-interval '1 minute',interval '1 minute') point
        WHERE (point AT TIME ZONE 'UTC' AT TIME ZONE ${board.timezone})::date=${input.date}::date
      ) SELECT COALESCE(min(point),${input.date}::date::timestamp) "startAt",COALESCE(max(point)+interval '1 minute',${input.date}::date::timestamp) "endAt" FROM minutes`
      if (!bounds || bounds.endAt.getTime() < bounds.startAt.getTime() || bounds.endAt.getTime()-bounds.startAt.getTime() > 48*3600000) throw new AppointmentCatalogError('APPOINTMENT_SLOTS_DAY_INVALID',409,'Ngày trong múi giờ bảng lịch cần kiểm tra lại.')
      // Reuse actual quote rules once, without INSERTing a quote. All candidates share this service/add-on selection.
      const [commercial]=await tx.$queryRaw<Array<{offeringId:string;durationMinutes:number;catalogRevision:number}>>`WITH terms AS MATERIALIZED (
        SELECT public.stuvin_appointment_quote_terms(${input.serviceId},${input.instructorId},${input.locationId},${input.roomId},
          ${JSON.stringify(input.resourceIds)}::jsonb,${JSON.stringify(input.addons)}::jsonb,
          GREATEST(${bounds.startAt}::timestamptz AT TIME ZONE 'UTC',(clock_timestamp() AT TIME ZONE 'UTC')+interval '1 minute'),'PORTAL') value
      ) SELECT value->>'offeringId' "offeringId",(value->>'durationMinutes')::int "durationMinutes",(value->>'catalogRevision')::int "catalogRevision" FROM terms`
      if (!commercial || !Number.isInteger(commercial.durationMinutes) || commercial.durationMinutes < 1 || commercial.durationMinutes > 1440) throw new AppointmentCatalogError('APPOINTMENT_SLOTS_CONFIGURATION_INVALID',409,'Thời lượng dịch vụ chưa hợp lệ.')
      // Enumerate UTC minutes, then filter by local grid. UTC stepping by slotInterval would lose valid slots at DST changes.
      const candidates=await tx.$queryRaw<Candidate[]>`WITH candidates AS MATERIALIZED (
        SELECT point,point AT TIME ZONE 'UTC' AT TIME ZONE ${board.timezone} wall
        FROM generate_series(${bounds.startAt}::timestamptz AT TIME ZONE 'UTC',(${bounds.endAt}::timestamptz AT TIME ZONE 'UTC')-interval '1 microsecond',interval '1 minute') point
        WHERE point>clock_timestamp() AT TIME ZONE 'UTC'
      ), grid AS MATERIALIZED (
        SELECT point,wall FROM candidates WHERE wall::date=${input.date}::date AND extract(second FROM wall)=0
          AND mod(extract(hour FROM wall)::int*60+extract(minute FROM wall)::int,${board.slotInterval})=0
      ), eligible AS MATERIALIZED (
        SELECT point,wall,public.stuvin_board_eligibility(${board.id},${commercial.offeringId},${input.instructorId},${input.locationId},point,point+make_interval(mins=>${commercial.durationMinutes}::int),'PORTAL') value FROM grid
      ) SELECT point "startAt",point+make_interval(mins=>${commercial.durationMinutes}::int) "endAt",to_char(wall,'HH24:MI') "localStart",
        (extract(epoch FROM (wall-point))/60)::int "utcOffsetMinutes" FROM eligible WHERE value IS NOT NULL ORDER BY point`
      const rangeEnd=new Date(bounds.endAt.getTime()+commercial.durationMinutes*60000)
      // One bounded conflict read for the entire day, with the same statuses, overrides and half-open intervals as OverlapValidator.
      const busy=await tx.$queryRaw<Busy[]>`SELECT a."startAt",a."endAt" FROM public.appointments a
        WHERE a."organizationId"=${authority.organizationId} AND a."deletedAt" IS NULL AND a.status IN ('REQUESTED','HELD','CONFIRMED')
          AND NOT(a.status='HELD' AND a."holdExpiresAt" IS NOT NULL AND a."holdExpiresAt"<=clock_timestamp() AT TIME ZONE 'UTC')
          AND a."startAt"<(${rangeEnd}::timestamptz AT TIME ZONE 'UTC') AND a."endAt">(${bounds.startAt}::timestamptz AT TIME ZONE 'UTC')
          AND (a."instructorProfileId"=${input.instructorId} OR (${input.roomId}::text IS NOT NULL AND a."roomId"=${input.roomId})
            OR EXISTS(SELECT 1 FROM public.appointment_resources r WHERE r."organizationId"=${authority.organizationId} AND r."appointmentId"=a.id AND r."resourceId"=ANY(${input.resourceIds}::text[])))
        UNION ALL
        SELECT cs."startsAt" "startAt",cs."endsAt" "endAt" FROM public.class_sessions cs JOIN public.class_schedules s ON s."organizationId"=cs."organizationId" AND s.id=cs."classScheduleId"
        WHERE cs."organizationId"=${authority.organizationId} AND cs."deletedAt" IS NULL AND cs.status<>'CANCELLED' AND s."deletedAt" IS NULL AND s.status IN ('SCHEDULED','ONGOING')
          AND cs."startsAt"<(${rangeEnd}::timestamptz AT TIME ZONE 'UTC') AND cs."endsAt">(${bounds.startAt}::timestamptz AT TIME ZONE 'UTC')
          AND (COALESCE(cs."overrideInstructorProfileId",s."instructorProfileId")=${input.instructorId}
            OR (${input.roomId}::text IS NOT NULL AND COALESCE(cs."overrideRoomId",s."roomId")=${input.roomId}))`
      await setAppointmentCatalogActor(tx,authority)
      await lockAppointmentSession(tx,authority)
      const [clock]=await tx.$queryRaw<Array<{now:Date}>>`SELECT clock_timestamp() AT TIME ZONE 'UTC' now`
      if (!clock) throw new AppointmentCatalogError('APPOINTMENT_SLOTS_UNAVAILABLE',503,'Chưa tải được khung giờ. Vui lòng thử lại.')
      return {organizationId:authority.organizationId,date:input.date,board,selection:{serviceId:input.serviceId,instructorId:input.instructorId,locationId:input.locationId,roomId:input.roomId,resourceIds:input.resourceIds,addons:input.addons},catalogRevision:commercial.catalogRevision,durationMinutes:commercial.durationMinutes,generatedAt:clock.now.toISOString(),
        slots:candidates.filter(candidate=>candidate.startAt>clock.now&&!busy.some(interval=>OverlapValidator.intervalsOverlap(candidate.startAt,candidate.endAt,interval.startAt,interval.endAt)))
          .map(candidate=>({...candidate,startAt:candidate.startAt.toISOString(),endAt:candidate.endAt.toISOString()}))}
    },this.db,{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted})
  }
}
