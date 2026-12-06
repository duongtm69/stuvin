import {
  parseAppointmentBoardCommand, parseAppointmentBoardCommandKey, readAppointmentBoard, readAppointmentBoardDisposition,
  type AppointmentBoardCommand, type AppointmentBoardDisposition, type AppointmentBoardView, type AppointmentBoardServiceOption,
} from '@stuvin/location/appointment-board-contract'
import { studioScopeHeaders, type StudioScope } from './studio-scope-contract'

export interface BoardScope extends StudioScope { readonly viewerSessionId: string; readonly origin: string }
type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
/** A pending command belongs to one browser tab. Never substitute a shared localStorage slot. */
export function browserBoardStorage(): DraftStorage {
  try { return window.sessionStorage }
  catch { throw new BoardRequestError('Chưa truy cập được bộ nhớ khôi phục của trình duyệt.') }
}
export const boardScopeKey = (scope: BoardScope) => JSON.stringify([scope.organizationId, scope.viewerUserId, scope.viewerSessionId, scope.origin])
export const boardQueryKey = (scope: BoardScope | null) => ['appointments-boards', scope ? boardScopeKey(scope) : null] as const
const storageKey = (scope: BoardScope) => 'STUVIN:appointment-board-command:v1:' + JSON.stringify([scope.organizationId, scope.viewerUserId, scope.origin])

export class BoardRequestError extends Error {
  constructor(message: string, readonly status: number | null = null, readonly code: string | null = null) { super(message); this.name = 'BoardRequestError' }
}
function malformed(): never { throw new BoardRequestError('Phản hồi bảng lịch chưa hợp lệ. Vui lòng đọc lại dữ liệu.') }
async function request(scope: BoardScope, path: string, signal: AbortSignal, command?: AppointmentBoardCommand, close = false): Promise<unknown> {
  const response = await fetch(path, {
    method: !command ? 'GET' : close || command.intent.operation === 'CREATE' ? 'POST' : command.intent.operation === 'UPDATE' ? 'PATCH' : 'DELETE',
    credentials: 'same-origin', cache: 'no-store', signal,
    headers: { ...studioScopeHeaders(scope), 'x-stuvin-expected-session-id': scope.viewerSessionId, ...(command ? { 'Content-Type': 'application/json' } : {}) },
    ...(command ? { body: JSON.stringify(command) } : {}),
  })
  let body: unknown
  try { body = await response.json() } catch { throw new BoardRequestError('Chưa đọc được phản hồi bảng lịch.', response.status) }
  if (!response.ok) {
    const value = body && typeof body === 'object' ? body as { error?: unknown; code?: unknown } : null
    throw new BoardRequestError(response.status < 500 && typeof value?.error === 'string' ? value.error : 'Chưa xác nhận được kết quả bảng lịch. Vui lòng kiểm tra lại.',
      response.status, typeof value?.code === 'string' ? value.code : null)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.hasOwn(body, 'data')) return malformed()
  return (body as {data:unknown}).data
}
export async function fetchAppointmentBoards(scope: BoardScope, signal: AbortSignal): Promise<AppointmentBoardView[]> {
  const data = await request(scope, '/api/appointments/boards', signal)
  if (!Array.isArray(data)) return malformed()
  const rows = data.map(readAppointmentBoard)
  if (rows.some(row => row.deletedAt !== null) || new Set(rows.map(row => row.id)).size !== rows.length) return malformed()
  return rows
}
export function appointmentBoardsQuery(scope: BoardScope | null) {
  return { queryKey: boardQueryKey(scope), enabled: scope !== null, retry: false as const, staleTime: 30000,
    queryFn: ({signal}:{signal:AbortSignal}) => { if (!scope) return Promise.reject(new BoardRequestError('Vui lòng tải lại phiên làm việc.')); return fetchAppointmentBoards(scope, signal) } }
}
export function appointmentBoardServicesQuery(scope: BoardScope | null) {
  return {queryKey:['appointment-board-services',scope?boardScopeKey(scope):null] as const,enabled:scope!==null,retry:false as const,staleTime:30000,
    queryFn:async({signal}:{signal:AbortSignal}):Promise<AppointmentBoardServiceOption[]>=>{
      if(!scope)throw new BoardRequestError('Vui lòng tải lại phiên làm việc.')
      const data=await request(scope,'/api/appointments/boards/services',signal)
      if(!Array.isArray(data))return malformed()
      const ids=new Set<string>()
      return data.map((raw:unknown)=>{
        if(!raw||typeof raw!=='object'||Array.isArray(raw))return malformed()
        const row=raw as Record<string,unknown>
        if(typeof row.id!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(row.id)||ids.has(row.id)||typeof row.name!=='string'||!row.name||typeof row.active!=='boolean')return malformed()
        ids.add(row.id);return{id:row.id,name:row.name,active:row.active}
      })
    }}
}
export async function executeAppointmentBoard(scope: BoardScope, command: AppointmentBoardCommand, signal: AbortSignal, close = false): Promise<AppointmentBoardDisposition> {
  const normalized = parseAppointmentBoardCommand(command)
  const result = readAppointmentBoardDisposition(await request(scope, close ? '/api/appointments/boards/commands' : '/api/appointments/boards', signal, normalized, close))
  if (result.commandKey !== normalized.commandKey || (result.state !== 'UNKNOWN' && JSON.stringify(result.intent) !== JSON.stringify(normalized.intent))) return malformed()
  return result
}
export async function lookupAppointmentBoard(scope: BoardScope, command: AppointmentBoardCommand, signal: AbortSignal): Promise<AppointmentBoardDisposition> {
  const normalized = parseAppointmentBoardCommand(command), commandKey = parseAppointmentBoardCommandKey(normalized.commandKey)
  const data = readAppointmentBoardDisposition(await request(scope, '/api/appointments/boards/commands?commandKey=' + encodeURIComponent(commandKey), signal))
  if (data.commandKey !== commandKey || (data.state !== 'UNKNOWN' && JSON.stringify(data.intent) !== JSON.stringify(normalized.intent))) return malformed()
  return data
}
export function readPendingBoard(storage: DraftStorage, scope: BoardScope): AppointmentBoardCommand | null {
  const saved = storage.getItem(storageKey(scope)); if (saved === null) return null
  try {
    const raw: unknown = JSON.parse(saved)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return malformed()
    const row = raw as Record<string, unknown>
    if (Object.keys(row).some(key => !['schema', 'organizationId', 'viewerUserId', 'origin', 'command'].includes(key)) || row.schema !== 1
      || row.organizationId !== scope.organizationId || row.viewerUserId !== scope.viewerUserId || row.origin !== scope.origin) return malformed()
    return parseAppointmentBoardCommand(row.command)
  } catch { throw new BoardRequestError('Dữ liệu khôi phục bảng lịch cần được kiểm tra. Chưa thể gửi thay đổi mới.') }
}
export function storePendingBoard(storage: DraftStorage, scope: BoardScope, raw: AppointmentBoardCommand): AppointmentBoardCommand {
  const command = parseAppointmentBoardCommand(raw), prior = readPendingBoard(storage, scope)
  if (prior && JSON.stringify(prior) !== JSON.stringify(command)) throw new BoardRequestError('Còn một thay đổi chưa xác nhận. Vui lòng đối chiếu trước khi gửi tiếp.')
  const value = JSON.stringify({schema:1,organizationId:scope.organizationId,viewerUserId:scope.viewerUserId,origin:scope.origin,command})
  storage.setItem(storageKey(scope), value)
  if (storage.getItem(storageKey(scope)) !== value) throw new BoardRequestError('Chưa lưu được yêu cầu để khôi phục. Vui lòng kiểm tra bộ nhớ trình duyệt.')
  return command
}
export function clearPendingBoard(storage: DraftStorage, scope: BoardScope, command: AppointmentBoardCommand): void {
  const prior = readPendingBoard(storage, scope)
  if (prior && JSON.stringify(prior) !== JSON.stringify(command)) throw new BoardRequestError('Yêu cầu đã thay đổi. Vui lòng đọc lại dữ liệu khôi phục.')
  storage.removeItem(storageKey(scope))
  if (storage.getItem(storageKey(scope)) !== null) throw new BoardRequestError('Chưa dọn được dữ liệu khôi phục bảng lịch.')
}
