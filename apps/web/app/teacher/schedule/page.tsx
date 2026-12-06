'use client'

import { useLocale } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import { Clock, MapPin } from '@phosphor-icons/react'

interface TeachingSession {
  id: string
  className: string
  classType: string
  startsAt: string
  endsAt: string
  roomName: string
}

interface TeachingScheduleResponse {
  data: TeachingSession[]
  meta: { timezone: string; instructorLinked: boolean }
}

function formatDay(value: string, timezone: string, isVi: boolean): string {
  return new Intl.DateTimeFormat(isVi ? 'vi-VN' : 'en-US', {
    timeZone: timezone,
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
  }).format(new Date(value))
}

function formatTime(value: string, timezone: string, isVi: boolean): string {
  return new Intl.DateTimeFormat(isVi ? 'vi-VN' : 'en-US', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: !isVi,
  }).format(new Date(value))
}

export default function TeacherSchedulePage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const schedule = useQuery<TeachingScheduleResponse>({
    queryKey: ['teacher-schedule', 'current-week'],
    gcTime: 0,
    queryFn: async () => {
      const response = await fetch('/api/schedule?mine=true', { cache: 'no-store' })
      if (!response.ok) throw new Error(isVi ? `Không thể tải lịch giảng dạy (${response.status})` : `Unable to load teaching schedule (${response.status})`)
      return response.json() as Promise<TeachingScheduleResponse>
    },
    refetchInterval: 60_000,
  })

  const timezone = schedule.data?.meta.timezone ?? 'UTC'
  const days = new Map<string, TeachingSession[]>()
  for (const session of schedule.data?.data ?? []) {
    const day = formatDay(session.startsAt, timezone, isVi)
    days.set(day, [...(days.get(day) ?? []), session])
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-white tracking-tight">{isVi ? 'Lịch Giảng Dạy Trong Tuần' : 'Weekly Teaching Schedule'}</h1>
        <p className="text-sm text-slate-400 mt-1">
          {isVi
            ? 'Các ca lớp nhóm và Private Class được phân công cho hồ sơ giảng viên của bạn.'
            : 'Group classes and Private Classes assigned to your instructor profile.'}
        </p>
      </div>

      {schedule.isPending ? <p className="text-sm text-slate-400">{isVi ? 'Đang tải lịch giảng dạy...' : 'Loading teaching schedule...'}</p> : null}
      {schedule.isError ? <p role="alert" className="text-sm text-rose-300">{schedule.error.message}</p> : null}
      {schedule.data?.meta.instructorLinked === false ? (
        <p className="text-sm text-amber-300">{isVi ? 'Tài khoản chưa được liên kết với hồ sơ giảng viên trong studio này.' : 'This account is not linked to an instructor profile in this studio.'}</p>
      ) : null}
      {schedule.data?.meta.instructorLinked && days.size === 0 ? (
        <p className="text-sm text-slate-400">{isVi ? 'Tuần này bạn chưa được phân công ca lớp nào.' : 'No classes assigned to you this week.'}</p>
      ) : null}

      <div className="space-y-4">
        {Array.from(days, ([day, sessions]) => (
          <div key={day} className="p-5 rounded-xl border border-slate-800 bg-slate-900/50 space-y-3">
            <h2 className="font-bold text-white text-sm capitalize">{day}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {sessions.map((session) => (
                <div key={session.id} className="p-3.5 rounded-lg border border-slate-700/60 bg-slate-800/60 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-teal-400">
                    <Clock size={13} />
                    <span>{formatTime(session.startsAt, timezone, isVi)} – {formatTime(session.endsAt, timezone, isVi)}</span>
                  </div>
                  <div className="font-semibold text-white text-xs">
                    {session.className}{session.classType === 'PRIVATE_CLASS' ? ' · Private Class' : ''}
                  </div>
                  <div className="flex items-center gap-1 text-[11px] text-slate-400">
                    <MapPin size={12} className="text-slate-500" />
                    <span>{session.roomName}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
