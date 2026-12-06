/** Browser-safe DTO parity with Location availability; no Node or database imports. */
interface AddonSelection {addonId:string;quantity:number}
/** One Board-local calendar day. Duration and available times are always calculated by the server. */
export interface AppointmentSlotsRequest {
  boardId: string
  expectedBoardVersion: number
  expectedConfigurationVersion: number
  serviceId: string
  instructorId: string
  locationId: string
  roomId: string | null
  resourceIds: string[]
  addons: AddonSelection[]
  date: string
}
export interface AppointmentSlotsView {
  organizationId: string
  date: string
  board: { id: string; version: number; configurationVersion: number; timezone: string; slotInterval: number }
  selection: { serviceId: string; instructorId: string; locationId: string; roomId: string | null; resourceIds: string[]; addons: AddonSelection[] }
  catalogRevision: number
  durationMinutes: number
  generatedAt: string
  slots: Array<{ startAt: string; endAt: string; localStart: string; utcOffsetMinutes: number }>
}
