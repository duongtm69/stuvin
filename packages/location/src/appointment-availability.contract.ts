import { AppointmentCatalogError, type AddonSelection } from './appointment-catalog.contract.ts'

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
export function parseAppointmentSlotsRequest(raw: unknown): AppointmentSlotsRequest {
  const invalid = (): never => { throw new AppointmentCatalogError('APPOINTMENT_SLOTS_INPUT_INVALID',400,'Lựa chọn ngày hoặc khung giờ chưa hợp lệ.') }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid()
  const value = raw as Record<string,unknown>
  if (Object.keys(value).some(key=>!['boardId','expectedBoardVersion','expectedConfigurationVersion','serviceId','instructorId','locationId','roomId','resourceIds','addons','date'].includes(key))) return invalid()
  const id = (input: unknown): string => typeof input === 'string' && input.length > 0 && input.length <= 200 ? input : invalid()
  const version = (input: unknown): number => typeof input === 'number' && Number.isInteger(input) && input > 0 && input < 2147483647 ? input : invalid()
  if (typeof value.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.date) || Number(value.date.slice(0,4)) < 1000) return invalid()
  const day = new Date(value.date+'T00:00:00.000Z')
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0,10) !== value.date) return invalid()
  const resources=value.resourceIds??[], choices=value.addons??[]
  if (!Array.isArray(resources) || resources.length > 50 || !Array.isArray(choices) || choices.length > 20) return invalid()
  const resourceIds=resources.map(id).sort()
  if (new Set(resourceIds).size !== resourceIds.length) return invalid()
  const addons=choices.map(raw=>{
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid()
    const item=raw as Record<string,unknown>
    if (Object.keys(item).some(key=>!['addonId','quantity'].includes(key)) || typeof item.quantity !== 'number' || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) return invalid()
    return {addonId:id(item.addonId),quantity:item.quantity}
  }).sort((left,right)=>left.addonId.localeCompare(right.addonId))
  if (new Set(addons.map(addon=>addon.addonId)).size !== addons.length) return invalid()
  return {boardId:id(value.boardId),expectedBoardVersion:version(value.expectedBoardVersion),expectedConfigurationVersion:version(value.expectedConfigurationVersion),serviceId:id(value.serviceId),instructorId:id(value.instructorId),locationId:id(value.locationId),roomId:value.roomId==null?null:id(value.roomId),resourceIds,addons,date:value.date}
}
