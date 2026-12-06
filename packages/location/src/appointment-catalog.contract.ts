/** Browser-safe Appointments catalog contract. No amount is a floating point number. */
export type CatalogStatus = 'ACTIVE' | 'ARCHIVED'
export type CatalogActorKind = 'STAFF' | 'PORTAL'
/** Mirrors Web feature defaults: Appointments is core-enabled; Customer Portal requires an explicit enabled row. */
export function appointmentBookingFeaturesEnabled(flags:readonly {key:string;enabled:boolean}[],actorKind:CatalogActorKind,subscriptionStatus:string|null='ACTIVE'):boolean {
  if(['SUSPENDED','CANCELLED','TRIAL_EXPIRED','ARCHIVED'].includes((subscriptionStatus??'ACTIVE').toUpperCase()))return false
  const appointments=flags.find(flag=>flag.key==='feature_appointments_enabled')
  if(appointments?.enabled===false)return false
  return actorKind==='STAFF'||flags.find(flag=>flag.key==='feature_customer_portal_enabled')?.enabled===true
}
export interface CatalogAuthority { organizationId: string; userId: string; sessionId: string; actorKind: CatalogActorKind }
export interface AddonSelection { addonId: string; quantity: number }
export interface AppointmentQuoteRequest {
  serviceId: string; instructorId: string; locationId: string; roomId: string | null;
  resourceIds: string[]; startAt: string; addons: AddonSelection[]; expectedPriceLevelId?: string | null
  boardId?: string
}
export interface AppointmentQuoteTerms {
  schemaVersion: 1; organizationId: string; actorUserId: string; actorKind: CatalogActorKind;
  catalogRevision: number; offeringId: string; offeringVersion: number; serviceId: string; serviceVersion: number;
  name: string; description: string | null; basePriceId: string; categoryId: string | null; categoryName: string | null;
  instructorId: string; instructorName: string | null; locationId: string; roomId: string | null; resourceIds: string[];
  startAt: string; endAt: string; baseDurationMinutes: number; durationMinutes: number;
  baseAmount: string; amount: string; currency: string;
  priceSource: { kind: 'BASE' | 'LEVEL' | 'INSTRUCTOR'; id: string; version: number | null; levelId: string | null; levelName: string | null };
  addons: Array<{ addonId: string; version: number; name: string; quantity: number; unitAmount: string; durationMinutes: number }>
}
export interface AppointmentQuoteView { id: string; hash: string; expiresAt: string; terms: AppointmentQuoteTerms; available: boolean; conflictReason: string | null; board?: {boardId:string;boardVersion:number;configurationVersion:number}|null }
export class AppointmentCatalogError extends Error {
  constructor(readonly code: string, readonly statusCode: number, message: string) { super(message); this.name = 'AppointmentCatalogError' }
}
export function parseQuoteRequest(raw: unknown): AppointmentQuoteRequest {
  const fail = (): never => { throw new AppointmentCatalogError('APPOINTMENT_QUOTE_INPUT_INVALID', 400, 'Thông tin báo giá lịch hẹn chưa hợp lệ.') }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail()
  const value = raw as Record<string, unknown>
  if (Object.keys(value).some(key => !['serviceId','instructorId','locationId','roomId','resourceIds','startAt','addons','expectedPriceLevelId','boardId'].includes(key))) return fail()
  const id = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : fail()
  if(typeof value.startAt!=='string')return fail()
  const match=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(value.startAt)
  if(!match||!Number.isFinite(Date.parse(value.startAt)))return fail()
  const [year,month,day,hour,minute,second]=match.slice(1,7).map(Number),wall=new Date(Date.UTC(year!,month!-1,day,hour,minute,second))
  if(year!<1000||wall.getUTCFullYear()!==year||wall.getUTCMonth()!==month!-1||wall.getUTCDate()!==day||wall.getUTCHours()!==hour||wall.getUTCMinutes()!==minute||wall.getUTCSeconds()!==second)return fail()
  const resources = value.resourceIds ?? [], addons = value.addons ?? []
  if (!Array.isArray(resources) || resources.length > 50 || !Array.isArray(addons) || addons.length > 20) return fail()
  const resourceIds = resources.map(id).sort()
  if (new Set(resourceIds).size !== resourceIds.length) return fail()
  const selected = addons.map(raw => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail()
    const item = raw as Record<string, unknown>
    if (Object.keys(item).some(key => !['addonId','quantity'].includes(key)) || typeof item.quantity !== 'number' || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) return fail()
    return { addonId: id(item.addonId), quantity: item.quantity }
  }).sort((a,b) => a.addonId.localeCompare(b.addonId))
  if (new Set(selected.map(row => row.addonId)).size !== selected.length) return fail()
  return { serviceId: id(value.serviceId), instructorId: id(value.instructorId), locationId: id(value.locationId), roomId: value.roomId == null ? null : id(value.roomId),
    resourceIds, startAt: new Date(value.startAt).toISOString(), addons: selected,
    ...(value.expectedPriceLevelId !== undefined ? { expectedPriceLevelId: value.expectedPriceLevelId === null ? null : id(value.expectedPriceLevelId) } : {}),
    ...(value.boardId !== undefined ? {boardId:id(value.boardId)} : {}) }
}

export interface CatalogNamedRow {id:string;name:string;description:string|null;status:CatalogStatus;version:number}
export interface CatalogCategoryRow extends CatalogNamedRow {color:string}
export interface CatalogAddonRow extends CatalogNamedRow {amount:string;currency:string;durationMinutes:number}
export interface CatalogServiceRow {id:string|null;offeringId:string;name:string;description:string|null;status:'DRAFT'|CatalogStatus;offeringVersion:number;version:number;categoryId:string|null;durationMinutes:number|null;configurationRequired:boolean;amount:string|null;currency:string|null;priceUnavailable:boolean}
export interface CatalogRateRow {id:string;serviceId:string;levelId?:string;instructorId?:string;amount:string;currency:string;status:CatalogStatus;version:number}
export interface CatalogAssignmentRow {id:string;instructorId:string;levelId:string|null;version:number}
export interface AppointmentCatalogView {revision:number;categories:CatalogCategoryRow[];addons:CatalogAddonRow[];levels:CatalogNamedRow[];services:CatalogServiceRow[];instructorLevels:CatalogAssignmentRow[];levelRates:CatalogRateRow[];instructorRates:CatalogRateRow[];links:Array<{id:string;serviceId:string;addonId:string;maxQuantity:number;enabled:boolean;version:number}>;instructors:Array<{id:string;name:string|null}>}
export interface AppointmentBookingService {id:string;profileId:string|null;name:string;description:string|null;categoryId:string|null;category:string|null;durationMinutes:number|null;amount:string|null;currency:string|null;configurationRequired:boolean;isActive:boolean;addons:Array<{id:string;name:string;amount:string;currency:string;durationMinutes:number;maxQuantity:number}>}
export interface AppointmentBookingBoard {id:string;organizationId:string;name:string;version:number;configurationVersion:number;timezone:string;slotInterval:number;serviceIds:string[];instructorIds:string[];locationIds:string[]}
export interface AppointmentBookingOptions {boards:AppointmentBookingBoard[];locations:Array<{id:string;name:string}>;rooms:Array<{id:string;name:string;locationId:string;capacity:number}>;services:AppointmentBookingService[];instructors:Array<{id:string;name:string|null;levelId:string|null}>}

export type AppointmentBindingRecovery=
  |{state:'RECORDED';appointmentId:string;status:string;removed:boolean;matchesCommand:boolean;matchesIntent:boolean;organizationId:string;quoteId:string;quoteHash:string}
  |{state:'UNBOUND_ACTIVE';sameSession:boolean;bookingEnabled:boolean;expiresAt:string;organizationId:string;quoteId:string;quoteHash:string}
  |{state:'UNBOUND_EXPIRED';organizationId:string;quoteId:string;quoteHash:string}
  |{state:'UNBOUND_REVOKED';organizationId:string;quoteId:string;quoteHash:string}
  |{state:'UNKNOWN';organizationId:string;quoteId:string;quoteHash:string}

export interface AppointmentBookingIntentInput {actorUserId:string;buyerId:string|null;participantId:string|null;offeringId:string;instructorId:string;locationId:string;roomId:string|null;resourceIds:string[];startAt:string;endAt:string;notes:string|null;mode:'REQUESTED'|'HELD';holdDurationSeconds:number;catalogQuoteId?:string;catalogQuoteHash?:string}
/** Shared canonical shape keeps existing legacy intent hashes stable and makes recovery compare the exact original request. */
export function appointmentBookingIntent(value:AppointmentBookingIntentInput){return{
  actor:value.actorUserId,buyer:value.buyerId,participant:value.participantId,offering:value.offeringId,instructor:value.instructorId,location:value.locationId,room:value.roomId,
  resources:[...value.resourceIds].sort(),start:new Date(value.startAt).toISOString(),end:new Date(value.endAt).toISOString(),notes:value.notes,mode:value.mode,hold:value.mode==='HELD'?value.holdDurationSeconds:null,
  ...(value.catalogQuoteId?{catalogQuoteId:value.catalogQuoteId,catalogQuoteHash:value.catalogQuoteHash}:{})
}}
export interface CustomerAppointmentRecoveryIntent {offeringId:string;instructorId:string;locationId:string;roomId:string|null;resourceIds:string[];startAt:string;durationMinutes:number;notes:string|null}
