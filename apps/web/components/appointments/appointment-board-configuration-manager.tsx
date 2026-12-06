'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocale } from 'next-intl'
import { parseBoardConfigurationCommand, type BoardConfigurationCommand } from '@stuvin/location/appointment-board-configuration-contract'
import { fetchAppointmentBoards, browserBoardStorage, type BoardScope } from '@/lib/appointment-board-client'
import {
  fetchBoardConfiguration, fetchBoardConfigurationOptions, executeBoardConfiguration, lookupBoardConfiguration,
  readPendingBoardConfiguration, storePendingBoardConfiguration, clearPendingBoardConfiguration,
  type BoardConfigurationOptions, type BoardConfigurationState, type BoardConfigurationOption,
} from '@/lib/appointment-board-configuration-client'
import { configurationDraft, configurationFieldId, validateConfigurationDraft, type AssignmentKind, type WindowDraft, type BoardConfigurationDraft, type ConfigurationFieldError } from '@/lib/appointment-board-configuration-draft'
import { Button } from '@/components/ui/button'

interface Props {
  scope: BoardScope; boardId: string | null; canRead: boolean; canManage: boolean; blocked: boolean
  onClose: () => void; onLockChange: (locked: boolean) => void
}
interface Snapshot { board: { id: string; name: string; version: number; serviceIds: string[] }; state: BoardConfigurationState; options: BoardConfigurationOptions }
const fieldClass = 'min-h-11 w-full min-w-0 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-base'
const visible = () => document.visibilityState !== 'hidden' && navigator.onLine
const kinds = ['instructors', 'locations', 'services'] as const

export function AppointmentBoardConfigurationManager({ scope: initialScope, boardId, canRead, canManage, blocked, onClose, onLockChange }: Props) {
  const [scope] = useState(initialScope), en = useLocale() === 'en'
  const text = (vi: string, english: string) => en ? english : vi
  const [pending, setPending] = useState<BoardConfigurationCommand | null>(null), [storageFault, setStorageFault] = useState(false)
  const [active, setActive] = useState(false), [busy, setBusy] = useState(false), [ready, setReady] = useState(false)
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null), [draft, setDraft] = useState<BoardConfigurationDraft | null>(null)
  const [message, setMessage] = useState<string | null>(null), [loadError, setLoadError] = useState<string | null>(null), [errors, setErrors] = useState<ConfigurationFieldError[]>([])
  const live = useRef(false), generation = useRef(0), readFlight = useRef<AbortController | null>(null), flight = useRef<AbortController | null>(null), summary = useRef<HTMLDivElement>(null)
  const effectiveId = pending?.intent.boardId ?? boardId
  const historyReady = active && canRead
  const readable = historyReady && ready && !loadError && snapshot?.board.id === effectiveId
  const conflict = !!(draft && snapshot && (draft.boardVersion !== snapshot.state.boardVersion || draft.version !== (snapshot.state.configuration?.version ?? 0)))
  const access = useRef({ readable, historyReady, canManage, blocked, effectiveId })
  access.current = { readable, historyReady, canManage, blocked, effectiveId }
  const cancelRead = useCallback(() => { ++generation.current; readFlight.current?.abort() }, [])

  const refresh = useCallback(async () => {
    readFlight.current?.abort(); const captured = ++generation.current
    setReady(false)
    if (!live.current || !visible() || !canRead || !effectiveId) return
    const controller = new AbortController(); readFlight.current = controller
    const timeout = setTimeout(() => controller.abort(), 15000)
    try {
      const [boards, options, state] = await Promise.all([
        fetchAppointmentBoards(scope, controller.signal), fetchBoardConfigurationOptions(scope, controller.signal), fetchBoardConfiguration(scope, effectiveId, controller.signal),
      ])
      const board = boards.find(row => row.id === effectiveId)
      if (!board || board.version !== state.boardVersion) throw new Error(en ? 'The board changed. Reload before editing.' : 'Bảng lịch đã thay đổi. Đọc lại trước khi chỉnh sửa.')
      if (!live.current || generation.current !== captured || !visible()) return
      setSnapshot({ board, options, state }); setLoadError(null); setReady(true)
      setDraft(current => current?.boardId === effectiveId ? current : configurationDraft(board.id, state.boardVersion, state.configuration?.version ?? 0,
        state.configuration?.value ?? { timezone: options.organizationTimezone, isPublic: false, instructors: [], locations: [], services: [] }))
    } catch (error) {
      if (live.current && generation.current === captured && visible()) setLoadError(error instanceof Error ? error.message : (en ? 'Configuration could not be loaded.' : 'Chưa đọc được cấu hình.'))
    } finally { clearTimeout(timeout); if (readFlight.current === controller) readFlight.current = null }
  }, [canRead, effectiveId, en, scope])

  useEffect(() => {
    live.current = true
    try { setPending(readPendingBoardConfiguration(browserBoardStorage(), scope)); setStorageFault(false) }
    catch (error) { setStorageFault(true); setMessage(error instanceof Error ? error.message : 'Chưa đọc được dữ liệu khôi phục.') }
    return () => { live.current = false; cancelRead(); flight.current?.abort() }
  }, [cancelRead, scope])
  useEffect(() => {
    const update = () => {
      const current = visible(); setActive(current)
      if (!current) { ++generation.current; setReady(false); readFlight.current?.abort(); flight.current?.abort() }
      else void refresh()
    }
    update(); document.addEventListener('visibilitychange', update); window.addEventListener('offline', update); window.addEventListener('online', update); window.addEventListener('focus', update)
    return () => { cancelRead(); document.removeEventListener('visibilitychange', update); window.removeEventListener('offline', update); window.removeEventListener('online', update); window.removeEventListener('focus', update) }
  }, [cancelRead, refresh])
  useEffect(() => { onLockChange(busy || !!pending || storageFault); return () => onLockChange(false) }, [busy, pending, storageFault, onLockChange])
  useEffect(() => { if (errors.length) summary.current?.focus() }, [errors])

  async function run(command: BoardConfigurationCommand, action: 'EXECUTE' | 'LOOKUP' | 'CLOSE') {
    const current = access.current
    if (!live.current || !visible() || flight.current || !current.historyReady || (action === 'EXECUTE' && (!current.readable || !current.canManage || current.blocked))) return
    const controller = new AbortController(); flight.current = controller; setBusy(true); setMessage(null)
    const timeout = setTimeout(() => controller.abort(), 15000)
    try {
      if (action !== 'LOOKUP') storePendingBoardConfiguration(browserBoardStorage(), scope, command)
      const result = action === 'LOOKUP' ? await lookupBoardConfiguration(scope, command, controller.signal) : await executeBoardConfiguration(scope, command, controller.signal, action === 'CLOSE')
      if (!live.current || controller.signal.aborted || !visible() || !access.current.historyReady) return
      if (result.state === 'UNKNOWN') { setMessage(text('Chưa xác nhận kết quả. Kiểm tra lại, thử cùng yêu cầu hoặc đóng yêu cầu trước khi sửa tiếp.', 'The outcome is unknown. Check, retry this request, or close it before editing again.')); return }
      clearPendingBoardConfiguration(browserBoardStorage(), scope, command); setPending(null); setStorageFault(false); setDraft(null); setErrors([])
      setMessage(result.state === 'APPLIED' ? text('Máy chủ đã ghi nhận cấu hình. Đang đọc lại trạng thái hiện tại.', 'Configuration recorded. Reloading the current state.') : text('Yêu cầu đã đóng.', 'The request is closed.'))
      await refresh()
    } catch (error) { if (live.current && visible()) setMessage(error instanceof Error ? error.message : text('Chưa xác nhận được kết quả.', 'The outcome could not be confirmed.')) }
    finally { clearTimeout(timeout); if (flight.current === controller) { flight.current = null; if (live.current) setBusy(false) } }
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!draft || !readable || !canManage || blocked || busy || flight.current || pending || storageFault || conflict) return
    const result = validateConfigurationDraft(draft, en); setErrors(result.errors)
    if (!result.value) return
    try {
      const command = parseBoardConfigurationCommand({ commandKey: crypto.randomUUID(), intent: { boardId: draft.boardId, expectedBoardVersion: draft.boardVersion, expectedVersion: draft.version, value: result.value } })
      storePendingBoardConfiguration(browserBoardStorage(), scope, command); setPending(command); void run(command, 'EXECUTE')
    } catch (error) { setMessage(error instanceof Error ? error.message : text('Chưa lưu được yêu cầu.', 'The request could not be saved.')) }
  }
  function resetDraft() {
    if (!snapshot || pending || busy) return
    setDraft(configurationDraft(snapshot.board.id, snapshot.state.boardVersion, snapshot.state.configuration?.version ?? 0,
      snapshot.state.configuration?.value ?? { timezone: snapshot.options.organizationTimezone, isPublic: false, instructors: [], locations: [], services: [] })); setErrors([])
  }
  const disabled = !readable || !canManage || blocked || busy || !!pending || storageFault || conflict
  function change(update: Partial<BoardConfigurationDraft>) { if (!disabled) { setDraft(current => current ? { ...current, ...update } : null); setErrors([]) } }
  function updateAssignment(kind: AssignmentKind, id: string, windows: WindowDraft[]) {
    if (!draft) return
    change({ [kind]: draft[kind].map(row => row.id === id ? { ...row, windows } : row) })
  }
  const recovery = pending && historyReady && <div className="grid gap-3 rounded-lg border border-[var(--color-border)] p-3">
    <p>{text('Còn một yêu cầu phân công cần đối chiếu trước khi sửa tiếp.', 'Resolve the previous configuration request before editing again.')}</p>
    <div className="flex flex-wrap gap-2"><Button type="button" size="lg" variant="secondary" disabled={busy} onClick={() => void run(pending, 'LOOKUP')}>{text('Kiểm tra kết quả', 'Check outcome')}</Button>
      {canManage && <Button type="button" size="lg" variant="secondary" disabled={busy || !readable || blocked} onClick={() => void run(pending, 'EXECUTE')}>{text('Thử lại cùng yêu cầu', 'Retry same request')}</Button>}
      <Button type="button" size="lg" variant="outlined" disabled={busy} onClick={() => void run(pending, 'CLOSE')}>{text('Đóng yêu cầu', 'Close request')}</Button></div>
  </div>
  if (!effectiveId && !storageFault && !message) return null
  const labels = { instructors: text('Giáo viên', 'Instructors'), locations: text('Địa điểm', 'Locations'), services: text('Dịch vụ', 'Services') }
  const weekdays = en ? ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] : ['Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy', 'Chủ nhật']
  function assignmentEditor(kind: AssignmentKind) {
    if (!draft || !snapshot) return null
    const selected = draft[kind], rows = snapshot.options[kind].filter(option => kind !== 'services' || snapshot.board.serviceIds.includes(option.id))
    const options: BoardConfigurationOption[] = [...rows, ...selected.filter(row => !rows.some(option => option.id === row.id)).map(row => ({ id: row.id, name: text('Phân công không còn khả dụng', 'Assignment no longer available'), active: false }))]
    return <fieldset className="min-w-0 rounded-lg border border-[var(--color-border)] p-3"><legend className="px-1 font-semibold">{labels[kind]}</legend>
      {options.length === 0 && <p className="py-2 text-sm">{kind === 'services' ? text('Chưa có dịch vụ được gán vào bảng. Sửa bảng để thêm dịch vụ trước.', 'Assign services to this board before configuring their hours.') : text('Chưa có dữ liệu trong danh mục.', 'No entries in the catalog.')}</p>}
      <div className="grid gap-2">{options.map(option => {
        const assignment = selected.find(row => row.id === option.id), prefix = `board-config-${kind}-${option.id}`
        return <div key={option.id} className="min-w-0 border-b border-[var(--color-border)] pb-2 last:border-0"><label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5 shrink-0" checked={!!assignment} disabled={disabled || (!option.active && !assignment)} onChange={event => change({ [kind]: event.target.checked ? [...selected, { id: option.id, windows: [] }] : selected.filter(row => row.id !== option.id) })} />
          <span>{option.name || text('Chưa có tên', 'Unnamed')}{!option.active && <span className="block">{text('Không còn khả dụng. Bỏ phân công trước khi lưu.', 'Unavailable. Remove this assignment before saving.')}</span>}</span></label>
          {assignment && <details className="ml-1 min-w-0"><summary className="min-h-11 cursor-pointer py-3 text-sm">{text('Giờ sẵn sàng', 'Availability')} · {assignment.windows.length} {text('khung giờ', 'windows')}</summary>
            <p className="mb-3 text-sm text-[var(--color-text-secondary)]">{text('Chưa có khung giờ nghĩa là chưa thể đặt lịch. Giờ qua nửa đêm cần tách thành hai ngày.', 'An empty schedule cannot be booked. Split overnight hours across two days.')}</p>
            <div className="grid gap-3">{assignment.windows.map(window => <div key={window.key} className="grid min-w-0 gap-2 rounded-lg bg-[var(--color-surface-hover)] p-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
              <label className="grid min-w-0 gap-1 text-sm"><span>{text('Ngày', 'Day')}</span><select aria-label={labels[kind] + ' · ' + option.name + ' · ' + text('Ngày', 'Day')} className={fieldClass} value={window.day} disabled={disabled} onChange={event => updateAssignment(kind, option.id, assignment.windows.map(row => row.key === window.key ? { ...row, day: Number(event.target.value) } : row))}>{weekdays.map((day, index) => <option key={day} value={index + 1}>{day}</option>)}</select></label>
              {(['start', 'end'] as const).map(part => {
                const id = configurationFieldId(kind, option.id, window.key, part), error = errors.find(row => row.field === id)
                return <label key={part} className="grid min-w-0 content-start gap-1 text-sm" htmlFor={id}><span>{part === 'start' ? text('Bắt đầu (HH:MM)', 'Start (HH:MM)') : text('Kết thúc (HH:MM)', 'End (HH:MM)')}</span>
                  <input id={id} type="text" inputMode="text" maxLength={5} className={fieldClass} value={window[part]} disabled={disabled} aria-invalid={!!error} aria-describedby={error ? id + '-error' : undefined} onChange={event => updateAssignment(kind, option.id, assignment.windows.map(row => row.key === window.key ? { ...row, [part]: event.target.value } : row))} />
                  {error && <span id={id + '-error'}>{error.message}</span>}</label>
              })}
              <Button type="button" size="lg" variant="outlined" className="self-start sm:mt-6" disabled={disabled} aria-label={text('Xóa khung giờ của ', 'Remove availability for ') + option.name} onClick={() => updateAssignment(kind, option.id, assignment.windows.filter(row => row.key !== window.key))}>{text('Xóa giờ', 'Remove')}</Button>
            </div>)}</div>
            <Button type="button" size="lg" variant="secondary" className="mt-3" disabled={disabled || assignment.windows.length >= 56} onClick={() => updateAssignment(kind, option.id, [...assignment.windows, { key: crypto.randomUUID(), day: 1, start: '', end: '' }])} aria-describedby={prefix + '-hours-help'}>{text('Thêm khung giờ', 'Add availability')}</Button>
            <p id={prefix + '-hours-help'} className="mt-2 text-sm">{text('Có thể dùng 24:00 làm giờ kết thúc. Các khung giờ chồng nhau sẽ được gộp khi lưu.', 'End time may be 24:00. Overlapping windows are merged when saved.')}</p>
          </details>}
        </div>
      })}</div>
    </fieldset>
  }
  const unavailable = !!(snapshot && draft && kinds.some(kind => draft[kind].some(row => !snapshot.options[kind].some(option => option.id === row.id && option.active) || (kind === 'services' && !snapshot.board.serviceIds.includes(row.id)))))
  return <section className="grid min-w-0 gap-4 rounded-xl border border-[var(--color-border)] p-4" aria-label={text('Phân công và giờ sẵn sàng', 'Staff and availability')} aria-busy={busy}>
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-bold">{text('Phân công & giờ sẵn sàng', 'Staff & availability')}</h3>{readable && <p className="mt-1 font-medium">{snapshot?.board.name}</p>}</div>
      <Button type="button" size="lg" variant="secondary" disabled={busy || !!pending || storageFault} onClick={() => { setDraft(null); setSnapshot(null); setMessage(null); onClose() }}>{text('Đóng cấu hình', 'Close configuration')}</Button></div>
    {message && active && <p role="alert">{message}</p>}{recovery}
    {!canRead ? <p role="alert">{text('Bạn không có quyền xem cấu hình.', 'You do not have permission to view configuration.')}</p>
      : !active ? <p role="status">{text('Cấu hình đang ẩn khi trang ở nền hoặc mất kết nối.', 'Configuration is hidden while offline or in the background.')}</p>
      : loadError ? <div role="alert"><p>{loadError}</p><Button size="lg" variant="secondary" type="button" disabled={busy} onClick={() => void refresh()}>{text('Đọc lại cấu hình', 'Reload configuration')}</Button></div>
      : effectiveId && !readable ? <p role="status">{text('Đang tải cấu hình…', 'Loading configuration…')}</p>
      : readable && draft && snapshot && <form onSubmit={submit} noValidate className="grid min-w-0 gap-4">
        {!snapshot.state.configuration && <p role="status">{text('Bảng chưa được cấu hình. Chọn phân công và nhập giờ sẵn sàng để mở đặt lịch.', 'This board is not configured. Assign staff, locations and services, then enter availability.')}</p>}
        {snapshot.state.configuration && snapshot.state.configuration.boardVersion !== snapshot.state.boardVersion && <p role="status">{text('Thông tin bảng đã đổi sau lần phân công trước. Kiểm tra dịch vụ và lưu lại cấu hình.', 'The board changed after its last configuration. Review the services and save again.')}</p>}
        {conflict && <div role="alert"><p>{text('Máy chủ có phiên bản mới hơn bản đang sửa. Bản nháp của bạn vẫn được giữ.', 'The server has a newer version. Your draft has been kept.')}</p><Button type="button" size="lg" variant="outlined" disabled={busy || !!pending} onClick={resetDraft}>{text('Bỏ bản nháp, dùng phiên bản vừa đọc', 'Discard draft and use current version')}</Button></div>}
        {errors.length > 0 && <div ref={summary} tabIndex={-1} role="alert" className="rounded-lg border border-[var(--color-border)] p-3"><p className="font-semibold">{text('Kiểm tra các trường sau:', 'Check these fields:')}</p><ul className="list-inside list-disc">{errors.map((error, index) => <li key={error.field + index}><a className="underline" href={'#' + error.field} onClick={event => { event.preventDefault(); const node = document.getElementById(error.field); if (node) { const details = node.closest('details'); if (details) details.open = true; node.focus() } }}>{error.message}</a></li>)}</ul></div>}
        <label htmlFor="board-config-timezone" className="grid gap-1 text-sm"><span>{text('Múi giờ bảng lịch', 'Board time zone')}</span><input id="board-config-timezone" className={fieldClass} value={draft.timezone} disabled={disabled} aria-invalid={errors.some(error => error.field === 'board-config-timezone')} aria-describedby="board-config-timezone-help" onChange={event => change({ timezone: event.target.value })} /><span id="board-config-timezone-help">{text('Tất cả khung giờ bên dưới dùng múi giờ này.', 'All availability below uses this time zone.')}</span>{errors.filter(error => error.field === 'board-config-timezone').map(error => <span key={error.message}>{error.message}</span>)}</label>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 shrink-0" checked={draft.isPublic} disabled={disabled} onChange={event => change({ isPublic: event.target.checked })} /><span>{text('Cho phép khách đặt lịch trên Portal và ứng dụng', 'Allow customers to book through the portal and app')}</span></label>
        <p className="text-sm text-[var(--color-text-secondary)]">{text('Một lịch hẹn chỉ khả dụng trong phần giờ giao nhau của giáo viên, địa điểm và dịch vụ trên cùng bảng.', 'An appointment requires overlapping instructor, location and service availability on this board.')}</p>
        {kinds.map(kind => <div key={kind} className="min-w-0">{assignmentEditor(kind)}</div>)}
        {draft.isPublic && kinds.some(kind => !draft[kind].some(row => row.windows.length > 0)) && <p role="status">{text('Khách chưa thể đặt lịch: mỗi nhóm giáo viên, địa điểm và dịch vụ cần ít nhất một phân công có giờ sẵn sàng.', 'Customers cannot book yet: each assignment group needs at least one entry with availability.')}</p>}
        {unavailable && <p role="alert">{text('Bỏ các phân công không còn khả dụng trước khi lưu.', 'Remove unavailable assignments before saving.')}</p>}
        {canManage && <div className="flex flex-wrap gap-2"><Button type="submit" size="lg" loading={busy} disabled={disabled || unavailable}>{text('Lưu phân công & giờ sẵn sàng', 'Save staff & availability')}</Button><Button type="button" size="lg" variant="secondary" disabled={busy} onClick={() => void refresh()}>{text('Đọc lại trạng thái', 'Refresh status')}</Button></div>}
      </form>}
  </section>
}
