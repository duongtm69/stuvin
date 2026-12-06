'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import { parseAppointmentBoardCommand, type AppointmentBoardCommand, type AppointmentBoardFields, type AppointmentBoardView } from '@stuvin/location/appointment-board-contract'
import {
  appointmentBoardsQuery, appointmentBoardServicesQuery, boardScopeKey, browserBoardStorage,
  readPendingBoard, storePendingBoard, clearPendingBoard, executeAppointmentBoard, lookupAppointmentBoard,
  type BoardScope,
} from '@/lib/appointment-board-client'
import { Button } from '@/components/ui/button'
import { AppointmentBoardConfigurationManager } from './appointment-board-configuration-manager'

interface Props { scope: BoardScope | null; canRead: boolean; canManage: boolean }
interface Editor { operation: 'CREATE' | 'UPDATE' | 'DELETE'; id: string; expectedVersion: number; value: AppointmentBoardFields }
const fieldClass = 'min-h-11 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-base'
const visible = () => document.visibilityState !== 'hidden' && navigator.onLine

export function AppointmentBoardsManager(props: Props) {
  const en = useLocale() === 'en'
  if (!props.scope) return <p role="status">{en ? 'Loading your studio session…' : 'Đang tải phiên studio…'}</p>
  return <ScopedBoardsManager key={boardScopeKey(props.scope)} {...props} scope={props.scope} />
}
function ScopedBoardsManager({ scope: initialScope, canRead, canManage }: Props & { scope: BoardScope }) {
  // The wrapper remounts this component on every account/session/studio/origin change.
  const [scope] = useState(initialScope), en = useLocale() === 'en', client = useQueryClient()
  const [active, setActive] = useState(false), [ready, setReady] = useState(false), [busy, setBusy] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(null), [pending, setPending] = useState<AppointmentBoardCommand | null>(null)
  const [configurationBoardId, setConfigurationBoardId] = useState<string | null>(null), [configurationLocked, setConfigurationLocked] = useState(false)
  const [storageFault, setStorageFault] = useState(false), [message, setMessage] = useState<string | null>(null), [fieldError, setFieldError] = useState<string | null>(null)
  const live = useRef(false), epoch = useRef(0), flight = useRef<AbortController | null>(null), dialog = useRef<HTMLDialogElement>(null), nameInput = useRef<HTMLInputElement>(null)
  const text = (vi: string, english: string) => en ? english : vi
  const boards = useQuery({ ...appointmentBoardsQuery(scope), enabled: canRead && active })
  const services = useQuery({ ...appointmentBoardServicesQuery(scope), enabled: canRead && active })
  const readable = canRead && active && ready && !boards.error && !services.error
  const historyReady = canRead && active
  const access = useRef({readable,canManage,historyReady}); access.current = {readable,canManage,historyReady}

  const refresh = useCallback(async () => {
    if (!live.current || !visible() || !canRead) return
    const captured = epoch.current; setReady(false)
    try {
      await Promise.all([
        client.fetchQuery({ ...appointmentBoardsQuery(scope), staleTime: 0 }),
        client.fetchQuery({ ...appointmentBoardServicesQuery(scope), staleTime: 0 }),
      ])
      if (live.current && epoch.current === captured && visible()) setReady(true)
    } catch (error) {
      if (live.current && epoch.current === captured) setMessage(error instanceof Error ? error.message : 'Chưa tải được bảng lịch.')
    }
  }, [canRead, client, scope])

  useEffect(() => {
    const mountedEpoch = epoch.current + 1
    live.current = true; epoch.current = mountedEpoch; setBusy(false)
    try { setPending(readPendingBoard(browserBoardStorage(), scope)); setStorageFault(false) }
    catch (error) { setStorageFault(true); setMessage(error instanceof Error ? error.message : 'Chưa đọc được dữ liệu khôi phục.') }
    const update = () => {
      const current = visible(); setActive(current)
      if (!current) { setReady(false); flight.current?.abort() }
      else void refresh()
    }
    update(); document.addEventListener('visibilitychange', update); window.addEventListener('offline', update); window.addEventListener('online', update); window.addEventListener('focus', update)
    return () => {
      live.current = false; epoch.current = mountedEpoch + 1; flight.current?.abort(); flight.current = null
      document.removeEventListener('visibilitychange', update); window.removeEventListener('offline', update); window.removeEventListener('online', update); window.removeEventListener('focus', update)
    }
  }, [refresh, scope])
  useEffect(() => {
    const node = dialog.current
    if (editor && readable && !node?.open) node?.showModal()
    else if ((!editor || !readable) && node?.open) node.close()
  }, [editor, readable])

  async function run(command: AppointmentBoardCommand, action: 'EXECUTE' | 'LOOKUP' | 'CLOSE') {
    if (!live.current || !visible() || flight.current || !access.current.historyReady
      || (action === 'EXECUTE' && (!access.current.readable || !access.current.canManage))) return
    const controller = new AbortController(), captured = epoch.current
    flight.current = controller; setBusy(true); setMessage(null)
    const timeout = setTimeout(() => controller.abort(), 15000)
    try {
      if (action !== 'LOOKUP') storePendingBoard(browserBoardStorage(), scope, command)
      const result = action === 'LOOKUP' ? await lookupAppointmentBoard(scope, command, controller.signal)
        : await executeAppointmentBoard(scope, command, controller.signal, action === 'CLOSE')
      if (!live.current || epoch.current !== captured || !visible()) return
      if (result.state === 'UNKNOWN') {
        setMessage(text('Chưa xác nhận kết quả. Thử lại cùng yêu cầu hoặc đóng yêu cầu trước khi tạo thay đổi khác.', 'The outcome is not confirmed. Retry this request or close it before starting another change.'))
        return
      }
      clearPendingBoard(browserBoardStorage(), scope, command)
      setPending(null); setEditor(null); setStorageFault(false)
      setMessage(result.state === 'APPLIED' ? text('Thay đổi đã được máy chủ ghi nhận.', 'The server recorded your change.') : text('Yêu cầu đã đóng và sẽ không được áp dụng thêm.', 'This request is closed and cannot apply another change.'))
      await refresh()
    } catch (error) {
      if (live.current && epoch.current === captured && visible()) setMessage(error instanceof Error ? error.message : text('Chưa xác nhận được thay đổi.', 'The change could not be confirmed.'))
    } finally {
      clearTimeout(timeout)
      if (flight.current === controller) {
        flight.current = null
        if (live.current && epoch.current === captured) setBusy(false)
      }
    }
  }
  function open(board: AppointmentBoardView | null, operation: Editor['operation']) {
    if (!live.current || !access.current.readable || !access.current.canManage || flight.current || busy || pending || storageFault || configurationBoardId || configurationLocked) return
    try {
      const id = board?.id ?? 'board_' + crypto.randomUUID().replaceAll('-', '')
      setFieldError(null); setMessage(null)
      setEditor({operation,id,expectedVersion:board?.version??0,value:{name:board?.name??'',slotInterval:board?.slotInterval??60,color:board?.color??'#4F46E5',serviceIds:[...(board?.serviceIds??[])]}})
    } catch { setMessage(text('Chưa khởi tạo được yêu cầu an toàn. Vui lòng tải lại.', 'A safe request could not be started. Reload the page.')) }
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!live.current || flight.current || !editor || pending || busy || !access.current.readable || !access.current.canManage || storageFault) return
    if (editor.operation !== 'DELETE' && (!editor.value.name.trim() || [...editor.value.name.trim()].length > 100)) {
      setFieldError(text('Nhập tên từ 1 đến 100 ký tự.', 'Enter a name with 1 to 100 characters.')); nameInput.current?.focus(); return
    }
    try {
      const command = parseAppointmentBoardCommand({commandKey:crypto.randomUUID(),intent:{operation:editor.operation,id:editor.id,expectedVersion:editor.expectedVersion,
        ...(editor.operation === 'DELETE' ? {} : {value:editor.value})}})
      storePendingBoard(browserBoardStorage(), scope, command); setPending(command); void run(command, 'EXECUTE')
    } catch (error) { setMessage(error instanceof Error ? error.message : text('Chưa gửi được yêu cầu.', 'The request could not be sent.')) }
  }
  function change(value: Partial<AppointmentBoardFields>) { setEditor(current => current ? {...current,value:{...current.value,...value}} : null); setFieldError(null) }
  const options = services.data ?? [], rows = boards.data ?? [], disabled = !readable || !canManage || busy || !!pending || storageFault || !!configurationBoardId || configurationLocked
  const missing = editor?.operation !== 'DELETE' && (editor?.value.serviceIds.some(id => !options.some(option => option.id === id)) ?? false)
  const unavailable = editor?.operation !== 'DELETE' && (editor?.value.serviceIds.some(id => options.find(option => option.id === id)?.active === false) ?? false)
  const recoveryButtons = pending && <div className="flex flex-wrap gap-2">
    <Button type="button" size="lg" variant="secondary" disabled={busy || !historyReady} onClick={() => void run(pending, 'LOOKUP')}>{text('Kiểm tra kết quả', 'Check outcome')}</Button>
    {canManage && <Button type="button" size="lg" variant="secondary" disabled={busy || !readable} onClick={() => void run(pending, 'EXECUTE')}>{text('Thử lại cùng yêu cầu', 'Retry same request')}</Button>}
    <Button type="button" size="lg" variant="outlined" disabled={busy || !historyReady} onClick={() => void run(pending, 'CLOSE')}>{text('Đóng yêu cầu', 'Close request')}</Button>
  </div>

  return <section className="grid gap-4" aria-label={text('Bảng lịch hẹn', 'Appointment boards')}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="text-lg font-bold">{text('Bảng lịch hẹn', 'Appointment boards')}</h3><p className="text-sm text-[var(--color-text-secondary)]">{text('Nhóm dịch vụ và lưu cấu hình bảng lịch của studio.', 'Organize services and manage your studio board configuration.')}</p></div>
      {canManage && <Button size="lg" disabled={disabled} onClick={() => open(null, 'CREATE')}>{text('Thêm bảng mới', 'Add board')}</Button>}
    </div>
    {message && active && <p role="alert" className="rounded-lg border border-[var(--color-border)] p-3 text-sm">{message}</p>}
    {pending && historyReady && (!editor || !readable) && <div className="grid gap-3 rounded-xl border border-[var(--color-border)] p-4" aria-label={text('Thay đổi chưa xác nhận', 'Unconfirmed change')}>
      <p>{text('Còn một yêu cầu cần đối chiếu trước khi gửi thay đổi mới.', 'A previous request needs to be resolved before another change.')}</p>
      {recoveryButtons}
    </div>}
    {!canRead ? <p role="alert">{text('Bạn không có quyền xem bảng lịch.', 'You do not have permission to view boards.')}</p>
      : !active ? <p role="status">{text('Bảng lịch đang ẩn khi không có kết nối hoặc trang ở nền.', 'Boards are hidden while offline or in the background.')}</p>
      : boards.error || services.error ? <div role="alert"><p>{boards.error?.message ?? services.error?.message}</p><Button size="lg" variant="secondary" disabled={busy} onClick={() => void refresh()}>{text('Đọc lại bảng lịch', 'Reload boards')}</Button></div>
      : !ready ? <p role="status">{text('Đang tải bảng lịch…', 'Loading boards…')}</p>
      : <>
        {rows.length === 0 ? <p className="rounded-xl border border-[var(--color-border)] p-6">{text('Chưa có bảng lịch nào. Thêm bảng mới để nhóm dịch vụ.', 'No boards yet. Add a board to organize services.')}</p>
          : <ul className="divide-y divide-[var(--color-border)] rounded-xl border border-[var(--color-border)]">{rows.map(board => <li key={board.id} data-board-id={board.id} className="flex flex-wrap items-start justify-between gap-4 p-4">
            <div className="min-w-0 flex-1"><h4 className="flex items-center gap-2 font-semibold"><span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{backgroundColor:board.color}} />{board.name}</h4>
              <p className="mt-1 text-sm">{text('Khoảng chia:', 'Interval:')} {board.slotInterval} {text('phút', 'minutes')}</p>
              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{board.serviceIds.length === 0 ? text('Chưa gán dịch vụ.', 'No services assigned.') : board.serviceIds.map(id => options.find(option => option.id === id)?.name ?? text('Danh mục cần được đọc lại', 'Reload the service catalog')).join(', ')}</p></div>
            <div className="flex flex-wrap gap-2"><Button type="button" size="lg" variant="outlined" disabled={!readable || busy || !!pending || storageFault || !!editor || configurationLocked || !!configurationBoardId} onClick={() => { if (readable && !flight.current && !configurationLocked && !configurationBoardId) setConfigurationBoardId(board.id) }} aria-label={text('Phân công và giờ sẵn sàng của ', 'Staff and availability for ') + board.name}>{text('Phân công & giờ sẵn sàng', 'Staff & availability')}</Button>
              {canManage && <><Button size="lg" variant="secondary" disabled={disabled} onClick={() => open(board, 'UPDATE')} aria-label={text('Sửa bảng ', 'Edit board ') + board.name}>{text('Sửa', 'Edit')}</Button>
              <Button size="lg" variant="danger-outlined" disabled={disabled} onClick={() => open(board, 'DELETE')} aria-label={text('Xóa bảng ', 'Delete board ') + board.name}>{text('Xóa', 'Delete')}</Button></>}</div>
          </li>)}</ul>}
      </>}
    <AppointmentBoardConfigurationManager scope={scope} boardId={configurationBoardId} canRead={canRead} canManage={canManage}
      blocked={busy || !!pending || storageFault || !!editor} onClose={() => setConfigurationBoardId(null)} onLockChange={setConfigurationLocked} />
    <dialog ref={dialog} aria-labelledby="appointment-board-editor-title" aria-busy={busy} onCancel={event => {event.preventDefault();if(!busy)setEditor(null)}}
      onClick={event => {if(event.target === dialog.current && !busy)setEditor(null)}}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(36rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 text-[var(--color-text-primary)] backdrop:bg-black/50">
      {editor && <form onSubmit={submit} className="grid gap-4">
        <h3 id="appointment-board-editor-title" className="text-lg font-bold">{editor.operation === 'DELETE' ? text('Xóa bảng lịch', 'Delete board') : editor.operation === 'CREATE' ? text('Thêm bảng lịch', 'Add board') : text('Sửa bảng lịch', 'Edit board')}</h3>
        {editor.operation === 'DELETE' ? <p>{text('Xóa bảng ', 'Delete board ')}<strong>{editor.value.name}</strong>? {text('Các lịch hẹn và dịch vụ vẫn được giữ.', 'Appointments and services are kept.')}</p> : <>
          <label className="grid gap-1 text-sm"><span>{text('Tên bảng', 'Board name')}</span><input ref={nameInput} autoFocus className={fieldClass} value={editor.value.name} disabled={busy || !!pending} required aria-invalid={!!fieldError} aria-describedby={fieldError?'board-name-error':undefined} onChange={event => change({name:event.target.value})} />{fieldError && <span id="board-name-error" role="alert">{fieldError}</span>}</label>
          <div className="grid grid-cols-2 gap-3"><label className="grid gap-1 text-sm"><span>{text('Khoảng chia (phút)', 'Interval (minutes)')}</span><input type="number" min={15} max={240} step={1} required className={fieldClass} value={editor.value.slotInterval} disabled={busy || !!pending} onChange={event => change({slotInterval:Number(event.target.value)})} /></label>
            <label className="grid gap-1 text-sm"><span>{text('Màu bảng', 'Board color')}</span><input type="color" className={fieldClass} value={editor.value.color} disabled={busy || !!pending} onChange={event => change({color:event.target.value})} /></label></div>
          <fieldset className="grid gap-2"><legend className="mb-2 text-sm font-semibold">{text('Dịch vụ được gán', 'Assigned services')}</legend><div className="max-h-52 overflow-y-auto rounded-lg border border-[var(--color-border)] p-2">{options.map(option => <label key={option.id} className="flex min-h-11 cursor-pointer items-center gap-3 p-2 text-sm">
            <input type="checkbox" className="h-5 w-5 shrink-0" checked={editor.value.serviceIds.includes(option.id)} disabled={busy || !!pending || (!option.active && !editor.value.serviceIds.includes(option.id))}
              onChange={event => change({serviceIds:event.target.checked?[...editor.value.serviceIds,option.id]:editor.value.serviceIds.filter(id=>id!==option.id)})} />
            <span>{option.name}{!option.active && <span className="block text-xs">{text('Không còn hoạt động; bỏ chọn trước khi lưu.', 'Inactive; remove this assignment before saving.')}</span>}</span></label>)}{options.length===0&&<p className="p-2 text-sm">{text('Chưa có dịch vụ. Tạo dịch vụ trong danh mục lịch hẹn.', 'No services yet. Create a service in the appointment catalog.')}</p>}</div></fieldset>
          {missing && <p role="alert">{text('Danh mục chưa khớp các dịch vụ đã gán. Đọc lại dữ liệu trước khi lưu.', 'The service catalog does not match these assignments. Reload before saving.')}</p>}
        </>}
        {pending && <div className="grid gap-2"><p role="status">{text('Kết quả cần đối chiếu trước khi thay đổi tiếp.', 'Resolve this outcome before making another change.')}</p>{recoveryButtons}</div>}
        {message && <p role="alert">{message}</p>}
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" size="lg" variant="secondary" disabled={busy} autoFocus={editor.operation==='DELETE'} onClick={() => setEditor(null)}>{text('Đóng', 'Close')}</Button>
          <Button type="submit" size="lg" variant={editor.operation==='DELETE'?'danger':'primary'} disabled={busy || !!pending || !canManage || missing || unavailable} loading={busy}>{editor.operation==='DELETE'?text('Xóa bảng', 'Delete board'):text('Lưu bảng', 'Save board')}</Button></div>
      </form>}
    </dialog>
  </section>
}
