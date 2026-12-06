/** HTTP DTOs copied from the reviewed browser-safe contract; keep parity tests with Location. */
export type CatalogStatus = 'ACTIVE' | 'ARCHIVED'
export type CatalogActorKind = 'STAFF' | 'PORTAL'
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
export interface AppointmentBookingBoard {id:string;organizationId:string;name:string;version:number;configurationVersion:number;timezone:string;slotInterval:number;serviceIds:string[];instructorIds:string[];locationIds:string[]}
