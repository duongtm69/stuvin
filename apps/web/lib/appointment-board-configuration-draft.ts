import { parseBoardConfigurationFields, type BoardConfigurationFields } from '@stuvin/location/appointment-board-configuration-contract'

export type AssignmentKind = 'instructors' | 'locations' | 'services'
export interface WindowDraft { key: string; day: number; start: string; end: string }
export interface AssignmentDraft { id: string; windows: WindowDraft[] }
export interface BoardConfigurationDraft {
  boardId: string; boardVersion: number; version: number; timezone: string; isPublic: boolean
  instructors: AssignmentDraft[]; locations: AssignmentDraft[]; services: AssignmentDraft[]
}
export interface ConfigurationFieldError { field: string; message: string }
export const configurationFieldId = (kind: AssignmentKind, id: string, key: string, part: string) => `board-config-${kind}-${id}-${key}-${part}`
const clock = (minute: number) => `${Math.floor(minute / 60).toString().padStart(2, '0')}:${(minute % 60).toString().padStart(2, '0')}`
export function configurationDraft(boardId: string, boardVersion: number, version: number, value: BoardConfigurationFields): BoardConfigurationDraft {
  const assignments = (kind: AssignmentKind) => value[kind].map(row => ({ id: row.id, windows: row.windows.map((window, index) => ({ key: `saved-${index}`, day: window.day, start: clock(window.startMinute), end: clock(window.endMinute) })) }))
  return { boardId, boardVersion, version, timezone: value.timezone, isPublic: value.isPublic, instructors: assignments('instructors'), locations: assignments('locations'), services: assignments('services') }
}
export function validateConfigurationDraft(draft: BoardConfigurationDraft, en: boolean): { value: BoardConfigurationFields | null; errors: ConfigurationFieldError[] } {
  const errors: ConfigurationFieldError[] = [], text = (vi: string, english: string) => en ? english : vi
  try { parseBoardConfigurationFields({ timezone: draft.timezone, isPublic: draft.isPublic, instructors: [], locations: [], services: [] }) }
  catch { errors.push({ field: 'board-config-timezone', message: text('Nhập múi giờ hợp lệ, ví dụ Asia/Ho_Chi_Minh.', 'Enter a valid time zone, such as Asia/Ho_Chi_Minh.') }) }
  const assignments = (kind: AssignmentKind) => draft[kind].map(row => ({ id: row.id, windows: row.windows.map(window => {
    const startValid = /^([01]\d|2[0-3]):[0-5]\d$/.test(window.start)
    const endValid = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(window.end)
    const minute = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
    if (!startValid) errors.push({ field: configurationFieldId(kind, row.id, window.key, 'start'), message: text('Giờ bắt đầu phải từ 00:00 đến 23:59.', 'Start must be between 00:00 and 23:59.') })
    if (!endValid) errors.push({ field: configurationFieldId(kind, row.id, window.key, 'end'), message: text('Giờ kết thúc phải từ 00:01 đến 24:00.', 'End must be between 00:01 and 24:00.') })
    if (startValid && endValid && minute(window.start) >= minute(window.end)) errors.push({ field: configurationFieldId(kind, row.id, window.key, 'end'), message: text('Giờ kết thúc phải sau giờ bắt đầu. Lịch qua nửa đêm cần tách thành hai ngày.', 'End must follow start. Split overnight hours across two days.') })
    return { day: window.day, startMinute: minute(window.start), endMinute: minute(window.end) }
  }) }))
  const value = { timezone: draft.timezone, isPublic: draft.isPublic, instructors: assignments('instructors'), locations: assignments('locations'), services: assignments('services') }
  if (errors.length) return { value: null, errors }
  try { return { value: parseBoardConfigurationFields(value), errors } }
  catch { return { value: null, errors: [{ field: 'board-config-timezone', message: text('Phân công hoặc giờ sẵn sàng chưa hợp lệ. Kiểm tra lại số lượng và các khung giờ.', 'Check assignment counts and availability windows.') }] } }
}
