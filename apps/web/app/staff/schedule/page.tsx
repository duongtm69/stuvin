'use client'

import { useLocale } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import { MapPin } from '@phosphor-icons/react'

interface ScheduleSession {
  id: string
  className: string
  startsAt: string
  endsAt: string
  roomName: string
  teacherName: string
  enrolledCount: number
  maxCapacity: number
  attendedCount: number
}

interface ScheduleResponse {
  data: ScheduleSession[]
  meta: { timezone: string }
}

function formatTime(value: string, timezone: string, isVi: boolean): string {
  return new Intl.DateTimeFormat(isVi ? 'vi-VN' : 'en-US', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: !isVi,
  }).format(new Date(value))
}

export default function StaffSchedulePage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const schedule = useQuery<ScheduleResponse>({
    queryKey: ['staff-schedule', 'today'],
    gcTime: 0,
    queryFn: async () => {
      const response = await fetch('/api/schedule?date=TODAY', { cache: 'no-store' })
      if (!response.ok) throw new Error(isVi ? `Không thể tải lịch lớp (${response.status})` : `Unable to load schedule (${response.status})`)
      return response.json() as Promise<ScheduleResponse>
    },
    refetchInterval: 60_000,
  })

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-white tracking-tight">{isVi ? 'Lịch Ca Lớp Hôm Nay' : "Today's Class Schedule"}</h1>
        <p className="text-sm text-slate-400 mt-1">
          {isVi
            ? 'Theo dõi số lượng học viên đăng ký, tham dự và phòng tập theo dữ liệu lịch hiện tại.'
            : 'Track enrollments, attendance, and rooms from the live schedule.'}
        </p>
      </div>

      {schedule.isPending ? <p className="text-sm text-slate-400">{isVi ? 'Đang tải lịch lớp...' : 'Loading schedule...'}</p> : null}
      {schedule.isError ? <p role="alert" className="text-sm text-rose-300">{schedule.error.message}</p> : null}
      {schedule.data?.data.length === 0 ? (
        <p className="text-sm text-slate-400">{isVi ? 'Hôm nay chưa có ca lớp nào được lên lịch.' : 'No classes scheduled for today.'}</p>
      ) : null}

      <div className="space-y-4">
        {schedule.data?.data.map((session) => (
          <div
            key={session.id}
            className="p-5 rounded-xl border border-slate-800 bg-slate-900/50 flex flex-col md:flex-row md:items-center justify-between gap-4"
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-blue-500/15 text-blue-300 border border-blue-500/30">
                  {formatTime(session.startsAt, schedule.data.meta.timezone, isVi)} – {formatTime(session.endsAt, schedule.data.meta.timezone, isVi)}
                </span>
                <span className="text-xs font-semibold text-purple-400">{session.teacherName}</span>
              </div>
              <h3 className="text-base font-bold text-white">{session.className}</h3>
              <div className="flex items-center gap-3 text-xs text-slate-400">
                <span className="flex items-center gap-1"><MapPin size={13} className="text-slate-500" />{session.roomName}</span>
              </div>
            </div>

            <div className="flex items-center gap-6 border-t md:border-t-0 pt-3 md:pt-0 border-slate-800">
              <div className="text-right">
                <p className="text-xs text-slate-400">{isVi ? 'Đăng ký / Sức chứa' : 'Enrolled / Capacity'}</p>
                <p className="text-base font-bold text-white">{session.enrolledCount} / {session.maxCapacity}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-400">{isVi ? 'Đã tham dự' : 'Attended'}</p>
                <p className="text-base font-bold text-emerald-400">{session.attendedCount}</p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
