import { Prisma } from '@stuvin/db'
import { AppointmentCatalogError } from './appointment-catalog.contract'

/** Read the configuration revision bound to the quote, including after edits or tombstones.
 * The immutable configuration command is historical evidence; today's Board timezone is not.
 * Legacy appointments without a Board keep the caller's explicit studio timezone fallback.
 */
export async function readAppointmentBoardTimezones(tx: Prisma.TransactionClient, organizationId: string, appointmentIds: readonly string[]) {
  if (!appointmentIds.length) return new Map<string, string>()
  const rows = await tx.$queryRaw<Array<{ id: string; bound: boolean; boardId: string | null; zones: string[] }>>`
    WITH targets AS MATERIALIZED (
      SELECT a.id,q."boardId",q."boardConfigurationVersion" AS revision,
        COALESCE(q."boundAppointmentId"=a.id
          AND a."serviceSnapshot"->'catalogQuote'->>'id'=q.id
          AND a."serviceSnapshot"->'catalogQuote'->>'hash'=q."snapshotHash",false) AS bound
      FROM public.appointments a
      LEFT JOIN public.appointment_catalog_quotes q ON q."organizationId"=a."organizationId" AND q.id=a."catalogQuoteId"
      WHERE a."organizationId"=${organizationId} AND a.id IN (${Prisma.join([...new Set(appointmentIds)])}) AND a."catalogQuoteId" IS NOT NULL
    ), revisions AS (
      SELECT DISTINCT "boardId",revision FROM targets WHERE bound AND "boardId" IS NOT NULL
    ), candidates AS (
      SELECT r."boardId",r.revision,c.timezone AS zone FROM revisions r
      JOIN public.appointment_board_configurations c ON c."organizationId"=${organizationId} AND c."boardId"=r."boardId" AND c.version=r.revision
      UNION ALL
      SELECT r."boardId",r.revision,j.result->'value'->>'timezone' AS zone FROM revisions r
      JOIN public.appointment_board_configuration_commands j ON j."organizationId"=${organizationId} AND j."boardId"=r."boardId" AND j.state='APPLIED'
        AND j.result->>'boardId'=r."boardId" AND j.result->>'version'=r.revision::text
        AND j.intent->>'boardId'=r."boardId" AND j.intent->>'expectedVersion'=(r.revision-1)::text
        AND jsonb_typeof(j.result->'value'->'timezone')='string'
        AND j.intent->'value'->>'timezone'=j.result->'value'->>'timezone'
    ), proof AS (
      SELECT "boardId",revision,array_agg(DISTINCT zone ORDER BY zone) AS zones FROM candidates GROUP BY "boardId",revision
    ) SELECT t.id,t.bound,t."boardId",COALESCE(p.zones,ARRAY[]::text[]) AS zones FROM targets t
      LEFT JOIN proof p ON p."boardId"=t."boardId" AND p.revision=t.revision`
  const result = new Map<string, string>()
  for (const row of rows) {
    if (!row.bound) throw new AppointmentCatalogError('APPOINTMENT_QUOTE_CONTEXT_CONFLICT', 409, 'Chứng từ lịch hẹn cần được đối chiếu.')
    if (row.boardId === null) continue
    const zone = row.zones[0]
    if (row.zones.length !== 1 || !zone) throw new AppointmentCatalogError('APPOINTMENT_BOARD_TIMEZONE_UNAVAILABLE', 503, 'Chưa đối chiếu được múi giờ của bảng lịch đã đặt.')
    try { new Intl.DateTimeFormat('en', { timeZone: zone }).format(0) }
    catch { throw new AppointmentCatalogError('APPOINTMENT_BOARD_TIMEZONE_UNAVAILABLE', 503, 'Chưa đối chiếu được múi giờ của bảng lịch đã đặt.') }
    result.set(row.id, zone)
  }
  return result
}
