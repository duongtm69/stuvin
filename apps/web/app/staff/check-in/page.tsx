'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { useLocale } from 'next-intl'
import { CheckCircle, UserCheck, MagnifyingGlass, SpinnerGap, WarningCircle } from '@phosphor-icons/react'

interface RosterItem {
  id: string
  studentName: string
  phone: string
  className: string
  sessionStartsAt: string | null
  sessionEndsAt: string | null
  status: string
  attendanceStatus: string
  checkInTime: string | null
  passName: string
}

export default function StaffCheckInKioskPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [roster, setRoster] = useState<RosterItem[]>([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [checkingId, setCheckingId] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const fetchRoster = useCallback(async (query: string) => {
    try {
      setLoading(true)
      setErrorMessage(null)
      const url = query ? `/api/attendance/check-in?search=${encodeURIComponent(query)}` : '/api/attendance/check-in'
      const res = await fetch(url)
      if (!res.ok) {
        throw new Error(isVi ? `Không thể tải danh sách điểm danh (${res.status})` : `Unable to load check-in roster (${res.status})`)
      }
      const json = await res.json()
      if (json.success && Array.isArray(json.data)) {
        setRoster(json.data)
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : (isVi ? 'Lỗi kết nối máy chủ' : 'Server connection error'))
    } finally {
      setLoading(false)
    }
  }, [isVi])

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchRoster(searchTerm)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchTerm, fetchRoster])

  async function handleCheckIn(id: string) {
    setCheckingId(id)
    setErrorMessage(null)
    try {
      const res = await fetch('/api/attendance/check-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enrollmentId: id, status: 'ATTENDED', checkInMethod: 'KIOSK' }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || data.message || (isVi ? 'Điểm danh thất bại' : 'Check-in failed'))
      }
      setRoster((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, status: 'ATTENDED', attendanceStatus: 'PRESENT', checkInTime: new Date().toISOString() }
            : item
        )
      )
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : (isVi ? 'Điểm danh thất bại' : 'Check-in failed'))
    } finally {
      setCheckingId(null)
    }
  }

  const attendedCount = roster.filter(
    (r) => r.status === 'ATTENDED' || r.attendanceStatus === 'PRESENT' || r.attendanceStatus === 'LATE'
  ).length

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="text-center space-y-1">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">{isVi ? 'Điểm Danh Tại Quầy' : 'Front-Desk Check-In'}</h1>
        <p className="text-xs sm:text-sm text-slate-400">
          {isVi
            ? 'Tìm học viên theo tên hoặc số điện thoại và xác nhận điểm danh cho ca học.'
            : 'Search students by name or phone number and confirm check-in for their class.'}
        </p>
      </div>

      {errorMessage && (
        <div className="p-3.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs flex items-center gap-2.5">
          <WarningCircle size={18} className="shrink-0 text-rose-400" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Quick Attendance Roster */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">{isVi ? 'Danh sách học viên ca lớp hôm nay' : "Today's class roster"}</h2>
          <span className="text-xs text-slate-400">
            {isVi ? 'Đã điểm danh:' : 'Checked in:'} <strong className="text-emerald-400">{attendedCount}</strong> / {roster.length}
          </span>
        </div>

        <div className="relative">
          <MagnifyingGlass size={16} className="absolute left-3.5 top-3 text-slate-500" />
          <input
            type="text"
            placeholder={isVi ? 'Tìm tên hoặc số điện thoại học viên...' : 'Search student name or phone...'}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-700 bg-slate-800/80 text-white text-xs focus:outline-none focus:border-blue-500"
          />
        </div>

        {loading ? (
          <div className="p-8 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
            <SpinnerGap size={18} className="animate-spin text-blue-400" />
            <span>{isVi ? 'Đang tải danh sách học viên...' : 'Loading roster...'}</span>
          </div>
        ) : roster.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-xs rounded-xl border border-dashed border-slate-800 bg-slate-900/30">
            {isVi ? 'Không tìm thấy học viên nào phù hợp cho ca học hôm nay.' : "No matching students found for today's classes."}
          </div>
        ) : (
          <div className="space-y-2.5">
            {roster.map((item) => {
              const isChecked =
                item.status === 'ATTENDED' ||
                item.attendanceStatus === 'PRESENT' ||
                item.attendanceStatus === 'LATE'
              return (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-slate-800 bg-slate-900/60 flex items-center justify-between"
                >
                  <div>
                    <div className="font-bold text-white text-sm flex items-center gap-2">
                      <span>{item.studentName}</span>
                      {item.phone && <span className="text-slate-400 font-normal text-xs">({item.phone})</span>}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {item.className} &bull; <span className="text-teal-300">{item.passName}</span>
                    </div>
                  </div>

                  <button
                    onClick={() => handleCheckIn(item.id)}
                    disabled={isChecked || checkingId === item.id}
                    className={`py-1.5 px-4 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
                      isChecked
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-blue-600 hover:bg-blue-500 text-white shadow-md shadow-blue-600/20'
                    }`}
                  >
                    {checkingId === item.id ? (
                      <SpinnerGap size={14} className="animate-spin" />
                    ) : isChecked ? (
                      <CheckCircle size={14} weight="fill" />
                    ) : (
                      <UserCheck size={14} weight="bold" />
                    )}
                    <span>{isChecked ? (isVi ? 'Đã Điểm Danh' : 'Checked In') : 'Check-in'}</span>
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
