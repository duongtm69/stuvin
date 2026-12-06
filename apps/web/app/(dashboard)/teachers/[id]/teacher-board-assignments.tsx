'use client'

import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import { appointmentBoardsQuery, boardScopeKey, type BoardScope } from '@/lib/appointment-board-client'
import { Button } from '@/components/ui/button'

const ConfigurationManager = dynamic(() => import('@/components/appointments/appointment-board-configuration-manager').then(module => module.AppointmentBoardConfigurationManager), { ssr: false })

export interface TeacherAppointmentAssignmentData {
  access: 'AVAILABLE' | 'RESTRICTED'
  boards: Array<{ id: string; name: string; color: string; payRate: string | null }>
  services: Array<{ id: string; offeringId: string; name: string; durationMinutes: number; boardIds: string[] }>
  addons: Array<{ id: string; name: string; durationMinutes: number; serviceIds: string[] }>
}
type AssignmentTab = 'boards' | 'services' | 'addons'
interface Props {
  scope: BoardScope
  instructorId: string
  instructorName: string
  assignments: TeacherAppointmentAssignmentData
  canManage: boolean
  onUpdated: () => void
}

export function TeacherBoardAssignments(props: Props) {
  return <ScopedTeacherBoardAssignments key={boardScopeKey(props.scope) + ':' + props.instructorId} {...props} />
}

function ScopedTeacherBoardAssignments({ scope, instructorName, assignments, canManage, onUpdated }: Props) {
  const en = useLocale() === 'en', text = (vi: string, english: string) => en ? english : vi
  const [tab, setTab] = useState<AssignmentTab>('boards')
  const [boardId, setBoardId] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false), [locked, setLocked] = useState(false), [active, setActive] = useState(false)
  const canRead = assignments.access === 'AVAILABLE'
  useEffect(() => {
    const update = () => setActive(document.visibilityState !== 'hidden' && navigator.onLine)
    update(); document.addEventListener('visibilitychange', update); window.addEventListener('offline', update); window.addEventListener('online', update)
    return () => { document.removeEventListener('visibilitychange', update); window.removeEventListener('offline', update); window.removeEventListener('online', update) }
  }, [])
  const boards = useQuery({ ...appointmentBoardsQuery(scope), enabled: canRead && canManage && choosing && active, staleTime: 0 })
  const labels = { boards: text('Bảng lịch', 'Appointment boards'), services: text('Dịch vụ', 'Appointment services'), addons: text('Dịch vụ bổ sung', 'Appointment add-ons') }

  if (!canRead) return <p role="alert">{text('Bạn chưa có quyền xem phân công lịch hẹn.', 'You do not have permission to view appointment assignments.')}</p>
  return <section className="min-w-0 overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-default)] px-5 py-4">
      <h3 className="text-sm font-bold">{text('Phân công lịch hẹn', 'Appointment assignments')}</h3>
      {canManage && <Button type="button" variant="secondary" size="lg" disabled={!active || locked} onClick={() => setChoosing(current => !current)}>{text('Phân công vào bảng lịch', 'Assign to a board')}</Button>}
    </div>
    <div role="tablist" aria-label={text('Loại phân công', 'Assignment type')} className="flex flex-wrap gap-2 border-b border-[var(--border-default)] px-5 py-3">
      {(['boards', 'services', 'addons'] as const).map(value => <button key={value} type="button" role="tab" aria-selected={tab === value} tabIndex={tab === value ? 0 : -1} aria-controls={'teacher-assignment-' + value} id={'teacher-assignment-tab-' + value} data-assignment-tab={value}
        className={'min-h-11 rounded-xl border px-3 py-2 text-sm font-semibold ' + (tab === value ? 'border-[var(--border-default)] bg-[var(--bg-surface-raised)]' : 'border-transparent text-[var(--text-secondary)]')}
        onClick={() => setTab(value)} onKeyDown={event => {
          const order = ['boards', 'services', 'addons'] as const, index = order.indexOf(value)
          const next = event.key === 'ArrowRight' ? order[(index + 1) % order.length] : event.key === 'ArrowLeft' ? order[(index + order.length - 1) % order.length] : event.key === 'Home' ? order[0] : event.key === 'End' ? order[2] : undefined
          if (!next) return
          event.preventDefault(); setTab(next); event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('[data-assignment-tab="' + next + '"]')?.focus()
        }}>{labels[value]}</button>)}
    </div>
    {choosing && canManage && <div className="grid gap-3 border-b border-[var(--border-default)] p-5">
      <p className="text-sm">{text('Chọn bảng cần phân công cho ', 'Choose a board for ')}<strong>{instructorName}</strong>{text('. Trong cấu hình, chọn giáo viên và nhập giờ sẵn sàng. Các thay đổi cũng áp dụng cho những phân công khác trên bảng đó.', '. Select this instructor and enter availability in its configuration. Changes also apply to the other assignments on that board.')}</p>
      {!active ? <p role="status">{text('Kết nối lại để đọc danh sách bảng lịch.', 'Reconnect to load boards.')}</p>
        : boards.isError ? <div role="alert"><p>{text('Chưa đọc được danh sách bảng lịch.', 'Boards could not be loaded.')}</p><Button type="button" variant="secondary" disabled={locked} onClick={() => void boards.refetch()}>{text('Thử lại', 'Retry')}</Button></div>
          : boards.isPending || boards.isFetching ? <p role="status">{text('Đang đọc bảng lịch…', 'Loading boards…')}</p>
            : !boards.data?.length ? <p role="status">{text('Studio chưa có bảng lịch. Tạo bảng trong mục Lịch hẹn trước khi phân công.', 'This studio has no boards. Create a board in Appointments before assigning staff.')}</p>
              : <label className="grid gap-2 text-sm"><span>{text('Bảng lịch cần cấu hình', 'Board to configure')}</span><select className="min-h-11 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-base" value={boardId ?? ''} disabled={locked} onChange={event => setBoardId(event.target.value || null)}>
                <option value="">{text('Chọn bảng lịch…', 'Choose a board…')}</option>{boards.data.map(board => <option key={board.id} value={board.id}>{board.name}</option>)}
              </select></label>}
    </div>}
    {(['boards', 'services', 'addons'] as const).map(value => <div key={value} role="tabpanel" id={'teacher-assignment-' + value} aria-labelledby={'teacher-assignment-tab-' + value} hidden={tab !== value} className="min-w-0 overflow-x-auto">
      {tab === value && <TeacherAppointmentAssignmentTable assignments={assignments} tab={value} en={en} onConfigure={active && !locked ? setBoardId : undefined} />}
    </div>)}
    <div className="min-w-0 p-4">
      <ConfigurationManager scope={scope} boardId={boardId} canRead={canRead} canManage={canManage} blocked={false} onLockChange={setLocked}
        onClose={() => { setBoardId(null); setChoosing(false); onUpdated() }} />
    </div>
  </section>
}

/** A catalog assignment is not an effective price or a promise of an available slot. */
export function TeacherAppointmentAssignmentTable({ assignments, tab, en, onConfigure }: {
  assignments: TeacherAppointmentAssignmentData; tab: AssignmentTab; en: boolean; onConfigure?: ((id: string) => void) | undefined
}) {
  const text = (vi: string, english: string) => en ? english : vi
  if (assignments.access !== 'AVAILABLE') return <p role="alert">{text('Bạn chưa có quyền xem phân công lịch hẹn.', 'You do not have permission to view appointment assignments.')}</p>
  const rows = assignments[tab]
  const names = (ids: string[], kind: 'boards' | 'services') => ids.map(id => assignments[kind].find(row => row.id === id)?.name ?? text('Phân công cần đọc lại', 'Reload assignment')).join(', ')
  return <>
    {tab !== 'boards' && <p className="px-5 py-3 text-sm text-[var(--text-secondary)]">{text('Danh mục theo phân công bảng lịch hiện hành. Giá và khung giờ đặt được sẽ xác minh khi lấy báo giá.', 'Catalog entries from current Board assignments. Pricing and available times are checked when requesting a quote.')}</p>}
    <table className="w-full text-left text-sm"><thead><tr className="border-b border-[var(--border-default)] text-[var(--text-muted)]"><th className="px-5 py-3">{text('Tên', 'Name')}</th><th className="px-5 py-3">{tab === 'boards' ? text('Mức lương', 'Pay rate') : text('Thời lượng', 'Duration')}</th>{tab !== 'boards' && <th className="px-5 py-3">{tab === 'services' ? text('Bảng lịch', 'Boards') : text('Dịch vụ', 'Services')}</th>}</tr></thead>
      <tbody className="divide-y divide-[var(--border-default)]">{rows.length === 0 ? <tr><td colSpan={tab === 'boards' ? 2 : 3} className="px-5 py-8 text-center text-[var(--text-muted)]">{text('Chưa có phân công trong mục này.', 'No assignments in this category.')}</td></tr>
        : tab === 'boards' ? assignments.boards.map(board => <tr key={board.id}><td className="px-5 py-3"><div className="flex items-center gap-2"><span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: board.color }} /><button type="button" disabled={!onConfigure} className="min-h-11 text-left font-semibold underline disabled:no-underline" onClick={() => onConfigure?.(board.id)}>{board.name}</button></div></td><td className="px-5 py-3">{board.payRate ?? text('Chưa cấu hình', 'Not configured')}</td></tr>)
          : tab === 'services' ? assignments.services.map(service => <tr key={service.id}><td className="px-5 py-3 font-semibold">{service.name}</td><td className="px-5 py-3">{service.durationMinutes} {text('phút', 'minutes')}</td><td className="px-5 py-3">{names(service.boardIds, 'boards')}</td></tr>)
            : assignments.addons.map(addon => <tr key={addon.id}><td className="px-5 py-3 font-semibold">{addon.name}</td><td className="px-5 py-3">{addon.durationMinutes} {text('phút', 'minutes')}</td><td className="px-5 py-3">{names(addon.serviceIds, 'services')}</td></tr>)}</tbody>
    </table>
  </>
}
