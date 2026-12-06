import {
  boardConfigurationEqual, parseBoardConfigurationCommand, parseBoardConfigurationFields,
  readBoardConfiguration, readBoardConfigurationDisposition,
  type BoardConfigurationCommand, type BoardConfigurationDisposition, type BoardConfigurationView,
} from '@stuvin/location/appointment-board-configuration-contract'
import { BoardRequestError, boardScopeKey, type BoardScope } from './appointment-board-client'
import { studioScopeHeaders } from './studio-scope-contract'

export interface BoardConfigurationOption { id: string; name: string; active: boolean }
export interface BoardConfigurationOptions {
  organizationTimezone: string
  instructors: BoardConfigurationOption[]
  locations: BoardConfigurationOption[]
  services: BoardConfigurationOption[]
}
export interface BoardConfigurationState {
  boardId: string
  boardVersion: number
  configuration: BoardConfigurationView | null
}
type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const invalid = (): never => { throw new BoardRequestError('Phản hồi cấu hình bảng lịch chưa hợp lệ. Vui lòng đọc lại dữ liệu.') }
function object(raw: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid()
  const value = raw as Record<string, unknown>
  if (Object.keys(value).some(key => !allowed.includes(key))) return invalid()
  return value
}
function identifier(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(raw)) return invalid()
  return raw
}
function options(raw: unknown): BoardConfigurationOption[] {
  if (!Array.isArray(raw)) return invalid()
  const seen = new Set<string>()
  return raw.map(item => {
    const row = object(item, ['id', 'name', 'active']), id = identifier(row.id)
    if (seen.has(id) || typeof row.name !== 'string' || typeof row.active !== 'boolean') return invalid()
    seen.add(id)
    return { id, name: row.name, active: row.active }
  })
}
async function request(scope: BoardScope, path: string, signal: AbortSignal, command?: BoardConfigurationCommand): Promise<unknown> {
  const response = await fetch(path, {
    method: command ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', signal,
    headers: { ...studioScopeHeaders(scope), 'x-stuvin-expected-session-id': scope.viewerSessionId,
      ...(command ? { 'Content-Type': 'application/json' } : {}) },
    ...(command ? { body: JSON.stringify(command) } : {}),
  })
  let body: unknown
  try { body = await response.json() }
  catch (error) {
    if (signal.aborted) throw error
    throw new BoardRequestError('Chưa đọc được phản hồi cấu hình bảng lịch.', response.status)
  }
  if (!response.ok) {
    const error = body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null
    throw new BoardRequestError(response.status < 500 && typeof error?.error === 'string' ? error.error
      : 'Chưa xác nhận được kết quả cấu hình bảng lịch. Vui lòng kiểm tra lại.', response.status,
      typeof error?.code === 'string' ? error.code : null)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.hasOwn(body, 'data')) return invalid()
  return (body as { data: unknown }).data
}
export async function fetchBoardConfiguration(scope: BoardScope, boardId: string, signal: AbortSignal): Promise<BoardConfigurationState> {
  const id = identifier(boardId), row = object(await request(scope, '/api/appointments/boards/' + encodeURIComponent(id) + '/configuration', signal), ['boardId', 'boardVersion', 'configuration'])
  if (row.boardId !== id || typeof row.boardVersion !== 'number' || !Number.isInteger(row.boardVersion) || row.boardVersion < 1 || row.boardVersion > 2147483647) return invalid()
  let configuration: BoardConfigurationView | null
  try { configuration = row.configuration === null ? null : readBoardConfiguration(row.configuration) }
  catch { return invalid() }
  // A Board edit can leave an older configuration pending review; never invent a current assignment.
  if (configuration && (configuration.boardId !== id || configuration.boardVersion > row.boardVersion)) return invalid()
  return { boardId: id, boardVersion: row.boardVersion, configuration }
}
export async function fetchBoardConfigurationOptions(scope: BoardScope, signal: AbortSignal): Promise<BoardConfigurationOptions> {
  const row = object(await request(scope, '/api/appointments/boards/configuration-options', signal), ['organizationTimezone', 'instructors', 'locations', 'services'])
  let timezone: string
  try { timezone = parseBoardConfigurationFields({ timezone: row.organizationTimezone, isPublic: false, instructors: [], locations: [], services: [] }).timezone }
  catch { return invalid() }
  return { organizationTimezone: timezone, instructors: options(row.instructors), locations: options(row.locations), services: options(row.services) }
}
export function boardConfigurationQuery(scope: BoardScope | null, boardId: string | null) {
  return { queryKey: ['appointment-board-configuration', scope ? boardScopeKey(scope) : null, boardId] as const,
    enabled: scope !== null && boardId !== null, retry: false as const, staleTime: 0,
    queryFn: ({ signal }: { signal: AbortSignal }) => {
      if (!scope || !boardId) return Promise.reject(new BoardRequestError('Vui lòng chọn bảng lịch trong phiên hiện hành.'))
      return fetchBoardConfiguration(scope, boardId, signal)
    } }
}
export function boardConfigurationOptionsQuery(scope: BoardScope | null) {
  return { queryKey: ['appointment-board-configuration-options', scope ? boardScopeKey(scope) : null] as const,
    enabled: scope !== null, retry: false as const, staleTime: 0,
    queryFn: ({ signal }: { signal: AbortSignal }) => {
      if (!scope) return Promise.reject(new BoardRequestError('Vui lòng tải lại phiên làm việc.'))
      return fetchBoardConfigurationOptions(scope, signal)
    } }
}
function boundDisposition(raw: unknown, command: BoardConfigurationCommand): BoardConfigurationDisposition {
  let disposition: BoardConfigurationDisposition
  try { disposition = readBoardConfigurationDisposition(raw) }
  catch { return invalid() }
  if (disposition.commandKey !== command.commandKey || (disposition.state !== 'UNKNOWN' && !boardConfigurationEqual(disposition.intent, command.intent))) return invalid()
  return disposition
}
export async function executeBoardConfiguration(scope: BoardScope, raw: BoardConfigurationCommand, signal: AbortSignal, close = false): Promise<BoardConfigurationDisposition> {
  const command = parseBoardConfigurationCommand(raw)
  const path = close ? '/api/appointments/boards/configuration-commands' : '/api/appointments/boards/' + encodeURIComponent(command.intent.boardId) + '/configuration'
  return boundDisposition(await request(scope, path, signal, command), command)
}
export async function lookupBoardConfiguration(scope: BoardScope, raw: BoardConfigurationCommand, signal: AbortSignal): Promise<BoardConfigurationDisposition> {
  const command = parseBoardConfigurationCommand(raw)
  return boundDisposition(await request(scope, '/api/appointments/boards/configuration-commands?commandKey=' + encodeURIComponent(command.commandKey), signal), command)
}
// One pending configuration per browser tab and actor, separate from the legacy Board CRUD journal.
// Deliberately omit session id so the same actor can inspect or close an old command after signing in again.
const storageKey = (scope: BoardScope) => 'STUVIN:appointment-board-configuration-command:v1:' + JSON.stringify([scope.organizationId, scope.viewerUserId, scope.origin])
export function readPendingBoardConfiguration(storage: DraftStorage, scope: BoardScope): BoardConfigurationCommand | null {
  const saved = storage.getItem(storageKey(scope))
  if (saved === null) return null
  try {
    const row = object(JSON.parse(saved) as unknown, ['schema', 'organizationId', 'viewerUserId', 'origin', 'command'])
    if (row.schema !== 1 || row.organizationId !== scope.organizationId || row.viewerUserId !== scope.viewerUserId || row.origin !== scope.origin) return invalid()
    const command = parseBoardConfigurationCommand(row.command)
    if (!boardConfigurationEqual(command, row.command)) return invalid()
    return command
  } catch { throw new BoardRequestError('Dữ liệu khôi phục phân công cần được kiểm tra. Chưa thể gửi thay đổi mới.') }
}
export function storePendingBoardConfiguration(storage: DraftStorage, scope: BoardScope, raw: BoardConfigurationCommand): BoardConfigurationCommand {
  const command = parseBoardConfigurationCommand(raw), prior = readPendingBoardConfiguration(storage, scope)
  if (prior && !boardConfigurationEqual(prior, command)) throw new BoardRequestError('Còn một phân công chưa xác nhận. Vui lòng đối chiếu trước khi gửi tiếp.')
  const saved = JSON.stringify({ schema: 1, organizationId: scope.organizationId, viewerUserId: scope.viewerUserId, origin: scope.origin, command })
  storage.setItem(storageKey(scope), saved)
  if (storage.getItem(storageKey(scope)) !== saved) throw new BoardRequestError('Chưa lưu được yêu cầu phân công để khôi phục. Vui lòng kiểm tra bộ nhớ trình duyệt.')
  return command
}
export function clearPendingBoardConfiguration(storage: DraftStorage, scope: BoardScope, raw: BoardConfigurationCommand): void {
  const command = parseBoardConfigurationCommand(raw), prior = readPendingBoardConfiguration(storage, scope)
  if (prior && !boardConfigurationEqual(prior, command)) throw new BoardRequestError('Yêu cầu phân công đã thay đổi. Vui lòng đọc lại dữ liệu khôi phục.')
  storage.removeItem(storageKey(scope))
  if (storage.getItem(storageKey(scope)) !== null) throw new BoardRequestError('Chưa dọn được dữ liệu khôi phục phân công.')
}
