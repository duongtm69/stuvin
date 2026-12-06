'use client'

import { useLocale } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import { Clock, MapPin } from '@phosphor-icons/react'

interface AssignedClass {
  id: string
  name: string
  classType: string
  scheduleType: string
  skillLevel: string | null
  startAt: string
  durationMinutes: number
  maxCapacity: number | null
  status: string
  roomName: string | null
  enrollmentCount: number
}

interface AssignedClassesResponse {
  instructorLinked: boolean
  timezone: string
  classes: AssignedClass[]
  payRates: Array<{ type: string; amount: number }>
}

const payRateLabelsVi: Record<string, string> = {
  HOURLY: 'Theo giờ',
  PER_CLASS: 'Theo ca lớp',
  PER_HEAD: 'Theo học viên',
}

const payRateLabelsEn: Record<string, string> = {
  HOURLY: 'Hourly',
  PER_CLASS: 'Per class',
  PER_HEAD: 'Per attendee',
}

export default function TeacherClassesPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const payRateLabels = isVi ? payRateLabelsVi : payRateLabelsEn
  const classes = useQuery<AssignedClassesResponse>({
    queryKey: ['instructor-classes'],
    gcTime: 0,
    queryFn: async () => {
      const response = await fetch('/api/instructor/classes', { cache: 'no-store' })
      if (!response.ok) throw new Error(isVi ? `Không thể tải lớp phụ trách (${response.status})` : `Unable to load assigned classes (${response.status})`)
      return response.json() as Promise<AssignedClassesResponse>
    },
  })

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-white tracking-tight">{isVi ? 'Lớp Học Phụ Trách' : 'Assigned Classes'}</h1>
        <p className="text-sm text-slate-400 mt-1">
          {isVi
            ? 'Danh mục lớp đang được phân công cho hồ sơ giảng viên của bạn.'
            : 'Classes currently assigned to your instructor profile.'}
        </p>
      </div>

      {classes.isPending ? <p className="text-sm text-slate-400">{isVi ? 'Đang tải lớp phụ trách...' : 'Loading assigned classes...'}</p> : null}
      {classes.isError ? <p role="alert" className="text-sm text-rose-300">{classes.error.message}</p> : null}
      {classes.data?.instructorLinked === false ? (
        <p className="text-sm text-amber-300">{isVi ? 'Tài khoản chưa được liên kết với hồ sơ giảng viên trong studio này.' : 'This account is not linked to an instructor profile in this studio.'}</p>
      ) : null}
      {classes.data?.instructorLinked && classes.data.classes.length === 0 ? (
        <p className="text-sm text-slate-400">{isVi ? 'Bạn chưa được phân công lớp đang hoạt động.' : 'No active classes assigned to you yet.'}</p>
      ) : null}

      {classes.data?.payRates.length ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs text-slate-300">
          <h2 className="font-semibold text-white mb-2">{isVi ? 'Mức thù lao hiện hành' : 'Current pay rates'}</h2>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {classes.data.payRates.map((rate) => (
              <span key={rate.type}>
                {payRateLabels[rate.type] ?? rate.type}: <strong className="text-emerald-400">{rate.amount.toLocaleString(isVi ? 'vi-VN' : 'en-US')} VND</strong>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {classes.data?.classes.map((item) => (
          <div key={item.id} className="p-5 rounded-xl border border-slate-800 bg-slate-900/50 space-y-4">
            <div>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-500/15 text-purple-300 border border-purple-500/30">
                {item.classType === 'PRIVATE_CLASS' ? 'Private Class' : item.classType} · {item.scheduleType}
              </span>
              <h3 className="font-bold text-white text-base mt-2">{item.name}</h3>
              <div className="space-y-1.5 text-xs text-slate-400 mt-2">
                <div className="flex items-center gap-1.5"><MapPin size={13} className="text-slate-500" />{item.roomName ?? (isVi ? 'Chưa phân phòng' : 'Unassigned room')}</div>
                <div className="flex items-center gap-1.5">
                  <Clock size={13} className="text-slate-500" />
                  <span>{item.durationMinutes} {isVi ? 'phút' : 'min'} · {item.skillLevel ?? (isVi ? 'Chưa đặt cấp độ' : 'All levels')}</span>
                </div>
                <div>{isVi ? `Lượt đăng ký: ${item.enrollmentCount} · Sức chứa mỗi ca: ${item.maxCapacity ?? 'Không giới hạn'}` : `Enrollments: ${item.enrollmentCount} · Capacity per session: ${item.maxCapacity ?? 'Unlimited'}`}</div>
                <div>{isVi ? 'Bắt đầu:' : 'Starts:'} {new Intl.DateTimeFormat(isVi ? 'vi-VN' : 'en-US', { timeZone: classes.data.timezone, dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.startAt))}</div>
              </div>
            </div>
            <p className="pt-3 border-t border-slate-800 text-xs text-slate-400">{isVi ? 'Trạng thái:' : 'Status:'} {item.status}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
