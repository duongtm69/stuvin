import type { AppointmentSlotsRequest, AppointmentSlotsView, AppointmentBookingBoard } from '@stuvin/api-client'

export class MobileAppointmentSlotsError extends Error {
  constructor(readonly reason: 'INVALID' | 'STALE_BOARD') { super(reason === 'STALE_BOARD' ? 'Cấu hình bảng lịch đã thay đổi. Chọn lại bảng lịch và ngày sau khi tải lại.' : 'Phản hồi khung giờ chưa hợp lệ. Vui lòng tải lại.'); this.name = 'MobileAppointmentSlotsError' }
}
export function validBoardDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number(date.slice(0, 4)) < 1000) return false
  const time = Date.parse(date + 'T00:00:00.000Z')
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date
}
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MobileAppointmentSlotsError('INVALID')
  return value as Record<string, unknown>
}
const iso = (value: unknown): string => {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) throw new MobileAppointmentSlotsError('INVALID')
  return value
}
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)
const ids = (raw: unknown) => {
  if (!Array.isArray(raw) || raw.some(id => typeof id !== 'string') || new Set(raw).size !== raw.length) throw new MobileAppointmentSlotsError('INVALID')
  return [...raw].sort()
}
const addons = (raw: unknown) => {
  if (!Array.isArray(raw)) throw new MobileAppointmentSlotsError('INVALID')
  const rows = raw.map(item => { const row = object(item); if (typeof row.addonId !== 'string' || typeof row.quantity !== 'number' || !Number.isInteger(row.quantity) || row.quantity < 1 || row.quantity > 20) throw new MobileAppointmentSlotsError('INVALID'); return { addonId: row.addonId, quantity: row.quantity } })
  if (new Set(rows.map(row => row.addonId)).size !== rows.length) throw new MobileAppointmentSlotsError('INVALID')
  return rows.sort((a, b) => a.addonId.localeCompare(b.addonId))
}
/** Validate identity and the server's explicit UTC/offset pair; never derive a booking UTC from HH:mm. */
export function readMobileAppointmentSlots(raw: unknown, organizationId: string, input: AppointmentSlotsRequest, expected: AppointmentBookingBoard): AppointmentSlotsView {
  const view = object(raw), board = object(view.board), selection = object(view.selection)
  if (view.organizationId !== organizationId || view.date !== input.date || board.id !== input.boardId || selection.serviceId !== input.serviceId || selection.instructorId !== input.instructorId || selection.locationId !== input.locationId || selection.roomId !== input.roomId || !same(ids(selection.resourceIds), ids(input.resourceIds)) || !same(addons(selection.addons), addons(input.addons))) throw new MobileAppointmentSlotsError('INVALID')
  if (board.version !== input.expectedBoardVersion || board.configurationVersion !== input.expectedConfigurationVersion || board.timezone !== expected.timezone || board.slotInterval !== expected.slotInterval) throw new MobileAppointmentSlotsError('STALE_BOARD')
  if (typeof view.catalogRevision !== 'number' || !Number.isInteger(view.catalogRevision) || view.catalogRevision < 0 || typeof view.durationMinutes !== 'number' || !Number.isInteger(view.durationMinutes) || view.durationMinutes < 1 || view.durationMinutes > 1440 || !Array.isArray(view.slots) || view.slots.length > 3000) throw new MobileAppointmentSlotsError('INVALID')
  iso(view.generatedAt)
  let previous = -Infinity
  for (const rawSlot of view.slots) {
    const slot = object(rawSlot), startAt = iso(slot.startAt), endAt = iso(slot.endAt), time = Date.parse(startAt)
    if (typeof slot.localStart !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(slot.localStart) || typeof slot.utcOffsetMinutes !== 'number' || !Number.isInteger(slot.utcOffsetMinutes) || Math.abs(slot.utcOffsetMinutes) > 1440 || time <= previous || Date.parse(endAt) - time !== view.durationMinutes * 60000) throw new MobileAppointmentSlotsError('INVALID')
    const wall = new Date(time + slot.utcOffsetMinutes * 60000).toISOString()
    if (wall.slice(0, 10) !== input.date || wall.slice(11, 16) !== slot.localStart) throw new MobileAppointmentSlotsError('INVALID')
    previous = time
  }
  return raw as AppointmentSlotsView
}
export function appointmentSlotLabel(slot: AppointmentSlotsView['slots'][number]): string {
  const offset = slot.utcOffsetMinutes, absolute = Math.abs(offset)
  return `${slot.localStart} · UTC${offset < 0 ? '-' : '+'}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`
}
