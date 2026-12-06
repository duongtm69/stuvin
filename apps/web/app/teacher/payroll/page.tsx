'use client'

import React from 'react'
import { useLocale } from 'next-intl'
import { CheckCircle, Clock } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'

interface PayrollResponse {
  data: {
    period: string
    status?: string
    summary: {
      totalSessions: number
      baseSessionPay: number
      headcountBonus: number
      totalEstimated: number
      currency: string
    } | null
    sessions: Array<{
      id: string
      date: string
      className: string
      attendeeCount: number
      totalPay: number
      currency: string
      calculatedAt: string
    }>
  }
}

function money(value: number, currency = 'VND', isVi = true) {
  return `${value.toLocaleString(isVi ? 'vi-VN' : 'en-US')} ${currency}`
}

export default function TeacherPayrollPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const { data, isLoading, error } = useQuery<PayrollResponse>({
    queryKey: ['instructor-payroll'],
    queryFn: async () => {
      const response = await fetch('/api/instructor/payroll', { cache: 'no-store' })
      if (!response.ok) throw new Error(isVi ? 'Không thể tải dữ liệu thù lao' : 'Unable to load payroll data')
      return response.json() as Promise<PayrollResponse>
    },
  })

  if (isLoading) return <div className="text-sm text-slate-400">{isVi ? 'Đang tải dữ liệu thù lao…' : 'Loading payroll data…'}</div>
  if (error) return <div className="text-sm text-red-400">{isVi ? 'Không thể tải dữ liệu thù lao. Vui lòng thử lại.' : 'Unable to load payroll data. Please try again.'}</div>

  const payroll = data?.data
  const summary = payroll?.summary ?? {
    totalSessions: 0,
    baseSessionPay: 0,
    headcountBonus: 0,
    totalEstimated: 0,
    currency: 'VND',
  }
  const finalized = payroll?.status === 'LOCKED'

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-white tracking-tight">{isVi ? 'Thù Lao & Thu Nhập Giảng Dạy' : 'Teaching Compensation & Payroll'}</h1>
        <p className="text-sm text-slate-400 mt-1">{isVi ? 'Dữ liệu tính từ các ca dạy và bảng lương thực tế của studio.' : 'Calculated from your actual taught sessions and studio payroll records.'}</p>
      </div>

      <div className="p-6 rounded-2xl border border-purple-500/30 bg-slate-900 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-500/15 text-purple-300 border border-purple-500/30">
            {isVi ? 'KỲ LƯƠNG:' : 'PAY PERIOD:'} {payroll?.period ?? '—'}
          </span>
          <p className="text-xs text-slate-400 mt-2">{isVi ? `Tổng thu nhập ${finalized ? 'đã chốt' : 'ước tính hiện tại'}` : `Total ${finalized ? 'finalized' : 'estimated'} earnings`}</p>
          <div className="text-3xl font-extrabold text-teal-400 mt-0.5">{money(summary.totalEstimated, summary.currency, isVi)}</div>
        </div>

        <div className="grid grid-cols-3 gap-4 border-t md:border-t-0 pt-4 md:pt-0 border-slate-800 text-xs">
          <div><span className="text-slate-400">{isVi ? 'Số ca hoàn thành' : 'Completed sessions'}</span><p className="font-bold text-white text-sm mt-0.5">{summary.totalSessions} {isVi ? 'ca' : 'sessions'}</p></div>
          <div><span className="text-slate-400">{isVi ? 'Lương ca cơ bản' : 'Base session pay'}</span><p className="font-bold text-white text-sm mt-0.5">{money(summary.baseSessionPay, summary.currency, isVi)}</p></div>
          <div><span className="text-slate-400">{isVi ? 'Thưởng sĩ số' : 'Headcount bonus'}</span><p className="font-bold text-emerald-400 text-sm mt-0.5">+{money(summary.headcountBonus, summary.currency, isVi)}</p></div>
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-bold text-white">{isVi ? 'Chi tiết các ca dạy trong kỳ' : 'Sessions in this pay period'}</h2>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 overflow-x-auto">
          {payroll?.sessions.length ? (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-900/80 text-slate-400 font-semibold">
                <tr>
                  <th className="py-3 px-4">{isVi ? 'Ngày dạy' : 'Date'}</th>
                  <th className="py-3 px-4">{isVi ? 'Lớp' : 'Class'}</th>
                  <th className="py-3 px-4 text-center">{isVi ? 'Sĩ số' : 'Attendees'}</th>
                  <th className="py-3 px-4 text-right">{isVi ? 'Thù lao' : 'Pay'}</th>
                  <th className="py-3 px-4 text-center">{isVi ? 'Trạng thái' : 'Status'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-200">
                {payroll.sessions.map((row) => (
                  <tr key={row.id}>
                    <td className="py-3.5 px-4 font-mono text-slate-400">{new Date(row.date).toLocaleDateString(isVi ? 'vi-VN' : 'en-US')}</td>
                    <td className="py-3.5 px-4 font-bold text-white">{row.className}</td>
                    <td className="py-3.5 px-4 text-center font-bold text-purple-300">{row.attendeeCount}</td>
                    <td className="py-3.5 px-4 text-right font-bold text-teal-400">{money(row.totalPay, row.currency, isVi)}</td>
                    <td className="py-3.5 px-4 text-center">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${finalized ? 'bg-emerald-500/10 text-emerald-400' : 'bg-amber-500/10 text-amber-300'}`}>
                        {finalized ? <CheckCircle size={12} weight="fill" /> : <Clock size={12} />}
                        {finalized ? (isVi ? 'Đã chốt sổ' : 'Finalized') : (isVi ? 'Tạm tính' : 'Estimated')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-8 text-center text-sm text-slate-400">{isVi ? 'Chưa có ca dạy đã tính lương trong kỳ này.' : 'No payable sessions recorded in this period yet.'}</div>
          )}
        </div>
      </div>
    </div>
  )
}
