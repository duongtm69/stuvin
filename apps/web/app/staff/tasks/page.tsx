'use client'

import { useLocale } from 'next-intl'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle, Square } from '@phosphor-icons/react'

interface StaffTask {
  id: string
  title: string
  description: string | null
  dueDate: string | null
  status: 'TODO' | 'IN_PROGRESS' | 'DONE'
  assigneeId: string | null
}

interface StaffTasksResponse {
  staffLinked: boolean
  tasks: StaffTask[]
}

export default function StaffTasksPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const queryClient = useQueryClient()
  const tasks = useQuery<StaffTasksResponse>({
    queryKey: ['staff-tasks'],
    gcTime: 0,
    queryFn: async () => {
      const response = await fetch('/api/staff/tasks', { cache: 'no-store' })
      if (!response.ok) throw new Error(isVi ? `Không thể tải nhiệm vụ (${response.status})` : `Unable to load tasks (${response.status})`)
      return response.json() as Promise<StaffTasksResponse>
    },
  })
  const updateStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'TODO' | 'DONE' }) => {
      const response = await fetch(`/api/staff/tasks/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      })
      if (!response.ok) throw new Error(isVi ? `Không thể cập nhật nhiệm vụ (${response.status})` : `Unable to update task (${response.status})`)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['staff-tasks'] }),
  })

  const completedCount = tasks.data?.tasks.filter((task) => task.status === 'DONE').length ?? 0
  const totalCount = tasks.data?.tasks.length ?? 0

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">{isVi ? 'Nhiệm Vụ Ca Trực' : 'Shift Tasks'}</h1>
          <p className="text-sm text-slate-400 mt-1">{isVi ? 'Công việc được giao cho bạn và công việc chung của studio.' : 'Tasks assigned to you and shared studio tasks.'}</p>
        </div>
        <span className="text-xs font-semibold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-3 py-1 rounded-full">
          {isVi ? `Hoàn thành ${completedCount} / ${totalCount}` : `Completed ${completedCount} / ${totalCount}`}
        </span>
      </div>

      {tasks.isPending ? <p className="text-sm text-slate-400">{isVi ? 'Đang tải nhiệm vụ...' : 'Loading tasks...'}</p> : null}
      {tasks.isError ? <p role="alert" className="text-sm text-rose-300">{tasks.error.message}</p> : null}
      {updateStatus.isError ? <p role="alert" className="text-sm text-rose-300">{updateStatus.error.message}</p> : null}
      {tasks.data?.staffLinked === false ? (
        <p className="text-sm text-amber-300">{isVi ? 'Tài khoản chưa được liên kết với hồ sơ nhân viên trong studio này.' : 'This account is not linked to a staff profile in this studio.'}</p>
      ) : null}
      {tasks.data?.staffLinked && tasks.data.tasks.length === 0 ? (
        <p className="text-sm text-slate-400">{isVi ? 'Hiện chưa có nhiệm vụ được giao hoặc nhiệm vụ chung.' : 'No assigned or shared tasks yet.'}</p>
      ) : null}

      <div className="space-y-3">
        {tasks.data?.tasks.map((task) => {
          const done = task.status === 'DONE'
          return (
            <button
              key={task.id}
              type="button"
              disabled={updateStatus.isPending}
              onClick={() => updateStatus.mutate({ id: task.id, status: done ? 'TODO' : 'DONE' })}
              className={`w-full p-4 rounded-xl border text-left flex items-start gap-3 transition-all disabled:opacity-50 ${
                done
                  ? 'border-slate-800 bg-slate-900/30 text-slate-400'
                  : 'border-slate-700 bg-slate-900/70 text-slate-100 hover:border-blue-500/40'
              }`}
            >
              <span className="mt-0.5 shrink-0 text-blue-400">
                {done ? <CheckCircle size={18} weight="fill" className="text-emerald-400" /> : <Square size={18} />}
              </span>
              <span className="space-y-1">
                <span className={`block text-xs sm:text-sm font-medium ${done ? 'line-through text-slate-500' : ''}`}>{task.title}</span>
                {task.description ? <span className="block text-xs text-slate-400">{task.description}</span> : null}
                <span className="block text-[11px] text-slate-500">
                  {task.assigneeId ? (isVi ? 'Được giao cho bạn' : 'Assigned to you') : (isVi ? 'Nhiệm vụ chung' : 'Shared task')}
                  {task.dueDate ? (isVi ? ` · Hạn: ${new Date(task.dueDate).toLocaleDateString('vi-VN')}` : ` · Due: ${new Date(task.dueDate).toLocaleDateString('en-US')}`) : ''}
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
