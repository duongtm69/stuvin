'use client'

import React, { useState, useMemo } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient, type CreateClassScheduleInput } from '@stuvin/api-client'
import { isApiError } from '@stuvin/api-client'
import {
  Sparkle,
  WarningCircle,
  X,
} from '@phosphor-icons/react'

interface CreateClassModalProps {
  isOpen: boolean
  onClose: () => void
}

export function CreateClassModal({ isOpen, onClose }: CreateClassModalProps) {
  const locale = useLocale()
  const isEn = locale === 'en'

  const DAY_LABELS: Record<number, string> = {
    1: isEn ? 'Monday' : 'Thứ Hai',
    2: isEn ? 'Tuesday' : 'Thứ Ba',
    3: isEn ? 'Wednesday' : 'Thứ Tư',
    4: isEn ? 'Thursday' : 'Thứ Năm',
    5: isEn ? 'Friday' : 'Thứ Sáu',
    6: isEn ? 'Saturday' : 'Thứ Bảy',
    0: isEn ? 'Sunday' : 'Chủ Nhật',
  }

  const DAY_SHORT: Record<number, string> = {
    1: isEn ? 'Mon' : 'T2',
    2: isEn ? 'Tue' : 'T3',
    3: isEn ? 'Wed' : 'T4',
    4: isEn ? 'Thu' : 'T5',
    5: isEn ? 'Fri' : 'T6',
    6: isEn ? 'Sat' : 'T7',
    0: isEn ? 'Sun' : 'CN',
  }

  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [teacherId, setTeacherId] = useState('')
  const [roomName, setRoomName] = useState(isEn ? 'Group Reformer Studio 01' : 'Phòng Group Reformer 01')
  const [maxCapacity, setMaxCapacity] = useState('12')
  const [enrollmentFeeAmount, setEnrollmentFeeAmount] = useState('350000')
  const [description, setDescription] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Recurrence Mode: 'SINGLE' | 'RECURRING'
  const [scheduleType, setScheduleType] = useState<'SINGLE' | 'RECURRING'>('RECURRING')

  // Single mode state
  const [singleStartAt, setSingleStartAt] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    d.setHours(18, 0, 0, 0)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T18:00`
  })
  const [singleEndAt, setSingleEndAt] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    d.setHours(19, 0, 0, 0)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T19:00`
  })

  // Recurring mode state
  const [recurrenceMode, setRecurrenceMode] = useState<'UNIFORM' | 'PER_DAY'>('PER_DAY')
  const [startDate, setStartDate] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    return d.toISOString().slice(0, 10)
  })
  const [endDate, setEndDate] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() + 30)
    return d.toISOString().slice(0, 10)
  })

  // Uniform time
  const [uniformStartTime, setUniformStartTime] = useState('18:00')
  const [uniformEndTime, setUniformEndTime] = useState('19:00')

  // Day slots configuration (e.g. Mon 18-19, Wed 18-19, Fri 19:30-20:30)
  const [selectedDays, setSelectedDays] = useState<number[]>([1, 3, 5])
  const [dayTimeOverrides, setDayTimeOverrides] = useState<Record<number, { startTime: string; endTime: string }>>({
    1: { startTime: '18:00', endTime: '19:00' },
    3: { startTime: '18:00', endTime: '19:00' },
    5: { startTime: '19:30', endTime: '20:30' },
  })

  // Fetch active teachers
  const { data: teachersRes } = useQuery({
    queryKey: ['teachers', 'active-list'],
    queryFn: () => apiClient.teachers.list({ page: 1, pageSize: 100, status: 'ACTIVE' }),
    enabled: isOpen,
  })
  const activeTeachers = teachersRes?.data ?? []

  // Toggle Day
  const handleToggleDay = (day: number) => {
    setSelectedDays((prev) => {
      if (prev.includes(day)) {
        return prev.filter((d) => d !== day)
      } else {
        const next = [...prev, day].sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b))
        if (!dayTimeOverrides[day]) {
          setDayTimeOverrides((curr) => ({
            ...curr,
            [day]: { startTime: uniformStartTime, endTime: uniformEndTime },
          }))
        }
        return next
      }
    })
  }

  // Calculate generated occurrences preview
  const generatedOccurrences = useMemo(() => {
    if (scheduleType === 'SINGLE') {
      return [{ date: singleStartAt.slice(0, 10), start: singleStartAt.slice(11, 16), end: singleEndAt.slice(11, 16) }]
    }

    if (selectedDays.length === 0 || !startDate || !endDate) return []

    const results: Array<{ date: string; start: string; end: string; dayLabel: string }> = []
    const start = new Date(startDate)
    const end = new Date(endDate)

    const curr = new Date(start)
    while (curr <= end) {
      const day = curr.getDay()
      if (selectedDays.includes(day)) {
        const slot =
          recurrenceMode === 'PER_DAY' && dayTimeOverrides[day]
            ? dayTimeOverrides[day]
            : { startTime: uniformStartTime, endTime: uniformEndTime }

        results.push({
          date: curr.toISOString().slice(0, 10),
          start: slot.startTime,
          end: slot.endTime,
          dayLabel: DAY_LABELS[day] || `Thứ ${day + 1}`,
        })
      }
      curr.setDate(curr.getDate() + 1)
    }

    return results
  }, [
    scheduleType,
    singleStartAt,
    singleEndAt,
    selectedDays,
    startDate,
    endDate,
    recurrenceMode,
    dayTimeOverrides,
    uniformStartTime,
    uniformEndTime,
  ])

  const mutation = useMutation({
    mutationFn: async (input: CreateClassScheduleInput) => {
      return apiClient.classes.create(input)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classes'] })
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard-data'] })
      onClose()
      setName('')
      setDescription('')
      setErrorMsg(null)
    },
    onError: (err: unknown) => {
      if (isApiError(err)) {
        setErrorMsg(err.message)
      } else {
        setErrorMsg(isEn ? 'An error occurred while creating schedule.' : 'Có lỗi xảy ra khi tạo lịch học.')
      }
    },
  })

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)

    if (!name.trim()) {
      setErrorMsg(isEn ? 'Please enter class name.' : 'Vui lòng nhập tên lớp học.')
      return
    }
    if (!teacherId) {
      setErrorMsg(isEn ? 'Please select an assigned instructor.' : 'Vui lòng chọn giáo viên phụ trách.')
      return
    }

    if (scheduleType === 'SINGLE') {
      mutation.mutate({
        name: name.trim(),
        teacherId,
        startAt: new Date(singleStartAt).toISOString(),
        endAt: new Date(singleEndAt).toISOString(),
        maxCapacity: maxCapacity ? parseInt(maxCapacity, 10) : undefined,
        enrollmentFeeAmount: enrollmentFeeAmount ? enrollmentFeeAmount.trim() : undefined,
        description: description.trim() || undefined,
      })
    } else {
      if (generatedOccurrences.length === 0) {
        setErrorMsg(isEn ? 'Please select at least 1 weekday and valid date range.' : 'Vui lòng chọn ít nhất 1 thứ trong tuần và khoảng thời gian hợp lệ.')
        return
      }

      // Create first occurrence immediately via API
      const first = generatedOccurrences[0]
      if (!first) {
        setErrorMsg(isEn ? 'Please select at least 1 weekday.' : 'Vui lòng chọn ít nhất 1 thứ trong tuần.')
        return
      }

      const startIso = new Date(`${first.date}T${first.start}:00`).toISOString()
      const endIso = new Date(`${first.date}T${first.end}:00`).toISOString()

      const occurrences = generatedOccurrences.map((occ) => ({
        startAt: new Date(`${occ.date}T${occ.start}:00`).toISOString(),
        endAt: new Date(`${occ.date}T${occ.end}:00`).toISOString(),
      }))

      // RFC 5545 RRULE string: e.g. FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261108T235959Z
      const dayMap: Record<number, string> = {
        0: 'SU',
        1: 'MO',
        2: 'TU',
        3: 'WE',
        4: 'TH',
        5: 'FR',
        6: 'SA',
      }
      const byDays = selectedDays.map((d) => dayMap[d]).filter(Boolean).join(',')
      const untilDateStr = new Date(`${endDate}T23:59:59Z`).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z'
      const recurringRule = `FREQ=WEEKLY;BYDAY=${byDays};UNTIL=${untilDateStr}`

      mutation.mutate({
        name: name.trim(),
        teacherId,
        startAt: startIso,
        endAt: endIso,
        recurringRule,
        maxCapacity: maxCapacity ? parseInt(maxCapacity, 10) : undefined,
        enrollmentFeeAmount: enrollmentFeeAmount ? enrollmentFeeAmount.trim() : undefined,
        description: description.trim() || (isEn ? `Recurring: ${selectedDays.map((d) => DAY_LABELS[d]).join(', ')}` : `Lịch định kỳ: ${selectedDays.map((d) => DAY_LABELS[d]).join(', ')}`),
        occurrences,
      })
    }
  }

  return (
    <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="p-5 border-b border-[var(--border-default)] flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-[var(--text-primary)] font-manrope">
              {isEn ? 'Set Up Class & Recurrence Schedule' : 'Thiết lập lớp học & Lịch định kỳ (Class Recurrence)'}
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {isEn ? 'Configure recurring weekly class timetable with custom slot times per day' : 'Cấu hình lịch học lặp lại theo tuần với khung giờ linh hoạt theo từng thứ'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5 text-xs">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] font-semibold flex items-center gap-2">
              <WarningCircle size={16} weight="bold" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* General Information */}
          <div className="space-y-3">
            <h4 className="font-bold text-[var(--text-primary)] text-xs uppercase tracking-wider text-[var(--brand-primary)]">
              {isEn ? '1. General Class Information' : '1. Thông tin chung về lớp học'}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold block mb-1">{isEn ? 'Class Name *' : 'Tên lớp học *'}</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={isEn ? 'e.g. Reformer Sculpt Level 2' : 'VD: Reformer Sculpt Level 2'}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">{isEn ? 'Assigned Instructor *' : 'Giáo viên phụ trách *'}</label>
                <select
                  required
                  value={teacherId}
                  onChange={(e) => setTeacherId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold"
                >
                  <option value="">{isEn ? '-- Select instructor --' : '-- Chọn giáo viên --'}</option>
                  {activeTeachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName} ({t.email || t.phone || 'Active'})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-semibold block mb-1">{isEn ? 'Studio Room' : 'Phòng học'}</label>
                <input
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">{isEn ? 'Max Capacity (Students)' : 'Sức chứa tối đa (Học viên)'}</label>
                <input
                  type="number"
                  value={maxCapacity}
                  onChange={(e) => setMaxCapacity(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">{isEn ? 'Fee / Session (VND)' : 'Học phí / Buổi (VND)'}</label>
                <input
                  type="number"
                  value={enrollmentFeeAmount}
                  onChange={(e) => setEnrollmentFeeAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] font-bold text-[var(--brand-primary)]"
                />
              </div>
            </div>
          </div>

          {/* Schedule & Recurrence */}
          <div className="space-y-4 pt-3 border-t border-[var(--border-default)]">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-[var(--text-primary)] text-xs uppercase tracking-wider text-[var(--brand-primary)]">
                {isEn ? '2. Schedule & Recurrence' : '2. Thiết lập Lịch học & Lặp lại (Recurrence)'}
              </h4>
              <div className="flex p-0.5 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-default)]">
                <button
                  type="button"
                  onClick={() => setScheduleType('RECURRING')}
                  className={`px-3 py-1 rounded-md text-xs font-bold transition-all ${
                    scheduleType === 'RECURRING'
                      ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {isEn ? 'Recurring (Weekly)' : 'Lịch định kỳ (Tuần)'}
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleType('SINGLE')}
                  className={`px-3 py-1 rounded-md text-xs font-bold transition-all ${
                    scheduleType === 'SINGLE'
                      ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {isEn ? 'Single Session' : 'Ca đơn lẻ'}
                </button>
              </div>
            </div>

            {scheduleType === 'SINGLE' ? (
              <div className="grid grid-cols-2 gap-3 p-4 rounded-xl bg-[var(--bg-surface-muted)]">
                <div>
                  <label className="font-semibold block mb-1">{isEn ? 'Starts At *' : 'Thời gian bắt đầu *'}</label>
                  <input
                    type="datetime-local"
                    required
                    value={singleStartAt}
                    onChange={(e) => setSingleStartAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">{isEn ? 'Ends At *' : 'Thời gian kết thúc *'}</label>
                  <input
                    type="datetime-local"
                    required
                    value={singleEndAt}
                    onChange={(e) => setSingleEndAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-4 p-4 rounded-2xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)]">
                {/* Date range */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">{isEn ? 'Series Start Date *' : 'Ngày bắt đầu chuỗi lớp *'}</label>
                    <input
                      type="date"
                      required
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">{isEn ? 'Series End Date *' : 'Ngày kết thúc chuỗi *'}</label>
                    <input
                      type="date"
                      required
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
                    />
                  </div>
                </div>

                {/* Day selector */}
                <div>
                  <label className="font-semibold block mb-2 text-[var(--text-secondary)]">
                    {isEn ? 'Select recurring days of week:' : 'Chọn các ngày học trong tuần:'}
                  </label>
                  <div className="grid grid-cols-7 gap-1.5">
                    {[1, 2, 3, 4, 5, 6, 0].map((day) => {
                      const isSelected = selectedDays.includes(day)
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => handleToggleDay(day)}
                          className={`py-2 rounded-xl text-xs font-bold transition-all text-center cursor-pointer ${
                            isSelected
                              ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                              : 'bg-[var(--bg-surface)] text-[var(--text-muted)] border border-[var(--border-default)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {DAY_SHORT[day]}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Recurrence Mode Selector */}
                <div className="flex items-center justify-between pt-2 border-t border-[var(--border-default)]">
                  <span className="font-semibold text-[var(--text-secondary)]">{isEn ? 'Time Slot Configuration:' : 'Cấu hình thời gian:'}</span>
                  <div className="flex gap-2">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="recMode"
                        checked={recurrenceMode === 'UNIFORM'}
                        onChange={() => setRecurrenceMode('UNIFORM')}
                      />
                      <span>{isEn ? 'Same time all days' : 'Cùng giờ tất cả các ngày'}</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="recMode"
                        checked={recurrenceMode === 'PER_DAY'}
                        onChange={() => setRecurrenceMode('PER_DAY')}
                      />
                      <span>{isEn ? 'Custom time per day' : 'Giờ riêng từng ngày'}</span>
                    </label>
                  </div>
                </div>

                {/* Uniform Time Input */}
                {recurrenceMode === 'UNIFORM' && (
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div>
                      <label className="font-semibold block mb-1">{isEn ? 'Start Time' : 'Giờ bắt đầu'}</label>
                      <input
                        type="time"
                        value={uniformStartTime}
                        onChange={(e) => setUniformStartTime(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
                      />
                    </div>
                    <div>
                      <label className="font-semibold block mb-1">{isEn ? 'End Time' : 'Giờ kết thúc'}</label>
                      <input
                        type="time"
                        value={uniformEndTime}
                        onChange={(e) => setUniformEndTime(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
                      />
                    </div>
                  </div>
                )}

                {/* Per Day Time Inputs */}
                {recurrenceMode === 'PER_DAY' && (
                  <div className="space-y-2 pt-2">
                    {selectedDays.map((day) => {
                      const slot = dayTimeOverrides[day] || { startTime: '18:00', endTime: '19:00' }
                      return (
                        <div
                          key={day}
                          className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)]"
                        >
                          <span className="font-bold text-[var(--brand-primary)] w-24">
                            {DAY_LABELS[day]}:
                          </span>
                          <div className="flex items-center gap-2 flex-1">
                            <input
                              type="time"
                              value={slot.startTime}
                              onChange={(e) =>
                                setDayTimeOverrides((prev) => ({
                                   ...prev,
                                  [day]: { ...slot, startTime: e.target.value },
                                }))
                              }
                              className="px-2 py-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)] text-xs"
                            />
                            <span>{isEn ? 'to' : 'đến'}</span>
                            <input
                              type="time"
                              value={slot.endTime}
                              onChange={(e) =>
                                setDayTimeOverrides((prev) => ({
                                  ...prev,
                                  [day]: { ...slot, endTime: e.target.value },
                                }))
                              }
                              className="px-2 py-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)] text-xs"
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* Summary & Conflict Preview */}
                <div className="p-3 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/20 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <Sparkle size={15} weight="fill" />
                    <span>{isEn ? `Preview Generated Schedule (${generatedOccurrences.length} sessions):` : `Xem trước lịch tạo tự động (${generatedOccurrences.length} ca học):`}</span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    {isEn
                      ? `Will schedule ${generatedOccurrences.length} class sessions from ${startDate} to ${endDate}. ${selectedDays.map((d) => `${DAY_LABELS[d]} (${dayTimeOverrides[d]?.startTime || uniformStartTime}-${dayTimeOverrides[d]?.endTime || uniformEndTime})`).join(', ')}.`
                      : `Sẽ lên lịch ${generatedOccurrences.length} buổi học từ ${startDate} đến ${endDate}. ${selectedDays.map((d) => `${DAY_LABELS[d]} (${dayTimeOverrides[d]?.startTime || uniformStartTime}-${dayTimeOverrides[d]?.endTime || uniformEndTime})`).join(', ')}.`
                    }
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[var(--border-default)]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold rounded-xl border border-[var(--border-default)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
            >
              {isEn ? 'Cancel' : 'Hủy'}
            </button>
            <button
              type="submit"
              disabled={mutation.isPending}
              className="px-5 py-2 text-xs font-bold rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white shadow-xs cursor-pointer"
            >
              {mutation.isPending ? (isEn ? 'Creating class...' : 'Đang tạo lớp...') : (isEn ? `Confirm Create (${generatedOccurrences.length} sessions)` : `Xác nhận tạo (${generatedOccurrences.length} ca)`)}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
