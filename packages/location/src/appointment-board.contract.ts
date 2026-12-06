/** Browser-safe board commands. A retry keeps the same key and normalized intent. */
import { AppointmentCatalogError } from './appointment-catalog.contract.ts'

export interface AppointmentBoardView {
  id: string
  name: string
  slotInterval: number
  color: string
  serviceIds: string[]
  version: number
  deletedAt: string | null
}
export interface AppointmentBoardFields {
  name: string
  slotInterval: number
  color: string
  serviceIds: string[]
}
export interface AppointmentBoardServiceOption { id: string; name: string; active: boolean }
export type AppointmentBoardIntent =
  | { operation: 'CREATE'; id: string; expectedVersion: 0; value: AppointmentBoardFields }
  | { operation: 'UPDATE'; id: string; expectedVersion: number; value: AppointmentBoardFields }
  | { operation: 'DELETE'; id: string; expectedVersion: number }
export interface AppointmentBoardCommand { commandKey: string; intent: AppointmentBoardIntent }
export type AppointmentBoardDisposition =
  | { state: 'UNKNOWN'; commandKey: string }
  | { state: 'CLOSED'; commandKey: string; intent: AppointmentBoardIntent }
  | { state: 'APPLIED'; commandKey: string; intent: AppointmentBoardIntent; board: AppointmentBoardView }

function invalid(): never {
  throw new AppointmentCatalogError('APPOINTMENT_BOARD_INPUT_INVALID', 400, 'Thông tin bảng lịch chưa hợp lệ.')
}
function object(raw: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid()
  const value = raw as Record<string, unknown>
  if (Object.keys(value).some(key => !keys.includes(key))) return invalid()
  return value
}
function identifier(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(raw)) return invalid()
  return raw
}
export function parseAppointmentBoardCommandKey(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(raw)) return invalid()
  return raw
}
function fields(raw: unknown): AppointmentBoardFields {
  const value = object(raw, ['name', 'slotInterval', 'color', 'serviceIds'])
  if (typeof value.name !== 'string' || !value.name.trim() || [...value.name.trim()].length > 100
    || /\p{Cc}/u.test(value.name) || [...value.name].some(char => char.length === 1 && char.charCodeAt(0) >= 0xD800 && char.charCodeAt(0) <= 0xDFFF)
    || typeof value.slotInterval !== 'number' || !Number.isInteger(value.slotInterval) || value.slotInterval < 15 || value.slotInterval > 240
    || typeof value.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value.color)
    || !Array.isArray(value.serviceIds) || value.serviceIds.length > 500) return invalid()
  const serviceIds = value.serviceIds.map(identifier).sort()
  if (new Set(serviceIds).size !== serviceIds.length) return invalid()
  return { name: value.name.trim(), slotInterval: value.slotInterval, color: value.color.toUpperCase(), serviceIds }
}
export function parseAppointmentBoardCommand(raw: unknown): AppointmentBoardCommand {
  const command = object(raw, ['commandKey', 'intent'])
  const value = object(command.intent, ['operation', 'id', 'expectedVersion', 'value'])
  const commandKey = parseAppointmentBoardCommandKey(command.commandKey), id = identifier(value.id)
  const expectedVersion = value.expectedVersion
  if (typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion) || expectedVersion < 0 || expectedVersion >= 2147483647) return invalid()
  if (value.operation === 'CREATE' && expectedVersion === 0) return { commandKey, intent: { operation: 'CREATE', id, expectedVersion, value: fields(value.value) } }
  if (value.operation === 'UPDATE' && expectedVersion > 0) return { commandKey, intent: { operation: 'UPDATE', id, expectedVersion, value: fields(value.value) } }
  if (value.operation === 'DELETE' && expectedVersion > 0 && !Object.hasOwn(value, 'value')) return { commandKey, intent: { operation: 'DELETE', id, expectedVersion } }
  return invalid()
}
/** Refuse malformed server data instead of inventing a board or hiding a failed request. */
export function readAppointmentBoard(raw: unknown): AppointmentBoardView {
  const value = object(raw, ['id', 'name', 'slotInterval', 'color', 'serviceIds', 'version', 'deletedAt'])
  const data = fields({ name: value.name, slotInterval: value.slotInterval, color: value.color, serviceIds: value.serviceIds })
  if (data.name !== value.name || data.color !== value.color || JSON.stringify(data.serviceIds) !== JSON.stringify(value.serviceIds)) return invalid()
  if (typeof value.version !== 'number' || !Number.isInteger(value.version) || value.version < 1
    || (value.deletedAt !== null && (typeof value.deletedAt !== 'string' || !Number.isFinite(Date.parse(value.deletedAt))))) return invalid()
  return { id: identifier(value.id), ...data, version: value.version, deletedAt: value.deletedAt }
}
export function readAppointmentBoardDisposition(raw: unknown): AppointmentBoardDisposition {
  const value = object(raw, ['state', 'commandKey', 'intent', 'board']), commandKey = parseAppointmentBoardCommandKey(value.commandKey)
  if (value.state === 'UNKNOWN' && !Object.hasOwn(value, 'intent') && !Object.hasOwn(value, 'board')) return { state: 'UNKNOWN', commandKey }
  const { intent } = parseAppointmentBoardCommand({ commandKey, intent: value.intent })
  if (value.state === 'CLOSED' && !Object.hasOwn(value, 'board')) return { state: 'CLOSED', commandKey, intent }
  if (value.state === 'APPLIED') {
    const board = readAppointmentBoard(value.board)
    if (board.id !== intent.id || board.version !== intent.expectedVersion + 1
      || (intent.operation === 'DELETE') !== (board.deletedAt !== null)
      || (intent.operation !== 'DELETE' && (board.name !== intent.value.name || board.color !== intent.value.color
        || board.slotInterval !== intent.value.slotInterval || JSON.stringify(board.serviceIds) !== JSON.stringify(intent.value.serviceIds)))) return invalid()
    return { state: 'APPLIED', commandKey, intent, board }
  }
  return invalid()
}
