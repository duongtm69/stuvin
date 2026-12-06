'use client'

import React, { useState, useRef, useEffect } from 'react'
import { useLocale } from 'next-intl'
import { CalendarBlank, CaretLeft, CaretRight, Trash } from '@phosphor-icons/react'

interface DateTimePickerPopoverProps {
  value: Date
  onChange: (date: Date) => void
  onDelete?: () => void
  isEn?: boolean
}

export function DateTimePickerPopover({
  value,
  onChange,
  onDelete,
  isEn,
}: DateTimePickerPopoverProps) {
  const locale = useLocale()
  const isVi = isEn !== undefined ? !isEn : locale !== 'en'
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const currentDate = value instanceof Date && !isNaN(value.getTime()) ? value : new Date()

  const [viewYear, setViewYear] = useState(currentDate.getFullYear())
  const [viewMonth, setViewMonth] = useState(currentDate.getMonth()) // 0-11
  
  // Format hours and minutes for 12-hour format
  const hours24 = currentDate.getHours()
  const currentHour12 = hours24 % 12 === 0 ? 12 : hours24 % 12
  const currentMinute = currentDate.getMinutes()
  const currentPeriod = hours24 >= 12 ? 'PM' : 'AM'

  const [inputHour, setInputHour] = useState(String(currentHour12).padStart(2, '0'))
  const [inputMinute, setInputMinute] = useState(String(currentMinute).padStart(2, '0'))
  const [period, setPeriod] = useState<'AM' | 'PM'>(currentPeriod)

  // Sync state if value prop changes
  useEffect(() => {
    const d = value instanceof Date && !isNaN(value.getTime()) ? value : new Date()
    setViewYear(d.getFullYear())
    setViewMonth(d.getMonth())
    const h = d.getHours()
    setInputHour(String(h % 12 === 0 ? 12 : h % 12).padStart(2, '0'))
    setInputMinute(String(d.getMinutes()).padStart(2, '0'))
    setPeriod(h >= 12 ? 'PM' : 'AM')
  }, [value])

  // Close on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen])

  // Format display string
  const formattedDisplay = isVi
    ? `${String(currentDate.getDate()).padStart(2, '0')}/${String(currentDate.getMonth() + 1).padStart(2, '0')}/${currentDate.getFullYear()}, ${currentHour12}:${String(currentMinute).padStart(2, '0')} ${currentPeriod === 'AM' ? 'SA' : 'CH'}`
    : `${String(currentDate.getMonth() + 1).padStart(2, '0')}/${String(currentDate.getDate()).padStart(2, '0')}/${currentDate.getFullYear()}, ${currentHour12}:${String(currentMinute).padStart(2, '0')} ${currentPeriod}`

  // Month navigation
  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11)
      setViewYear((y) => y - 1)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0)
      setViewYear((y) => y + 1)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  const monthNames = isVi
    ? [
        'Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6',
        'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12',
      ]
    : [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December',
      ]
  const weekdayLabels = isVi
    ? ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

  // Compute days in viewMonth
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay() // 0 = Sun, 1 = Mon ...
  const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate()

  const handleSelectDay = (day: number) => {
    let h = parseInt(inputHour, 10) || 12
    if (period === 'PM' && h < 12) h += 12
    if (period === 'AM' && h === 12) h = 0
    const m = parseInt(inputMinute, 10) || 0

    const newDate = new Date(viewYear, viewMonth, day, h, m)
    onChange(newDate)
  }

  const handleTimeChange = (newHourStr: string, newMinStr: string, newPeriod: 'AM' | 'PM') => {
    let h = parseInt(newHourStr, 10) || 12
    if (newPeriod === 'PM' && h < 12) h += 12
    if (newPeriod === 'AM' && h === 12) h = 0
    const m = parseInt(newMinStr, 10) || 0

    const newDate = new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate(), h, m)
    onChange(newDate)
  }

  return (
    <div className="relative flex items-center gap-2" ref={containerRef}>
      {/* Input box */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex items-center gap-2.5 px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--brand-primary)] text-xs text-[var(--text-primary)] font-medium transition-colors shadow-xs cursor-pointer min-w-[200px]"
      >
        <CalendarBlank size={16} className="text-[var(--text-muted)]" />
        <span className="font-mono">{formattedDisplay}</span>
      </button>

      {/* Delete button */}
      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          className="p-1.5 rounded-lg text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] transition-colors cursor-pointer"
          title={isVi ? 'Xóa đợt đóng' : 'Delete installment'}
          aria-label={isVi ? 'Xóa đợt đóng' : 'Delete installment'}
        >
          <Trash size={16} />
        </button>
      )}

      {/* Popover */}
      {isOpen && (
        <div className="absolute top-full left-0 mt-2 z-50 w-72 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xl p-3 text-xs select-none">
          {/* Header Month Year Navigation */}
          <div className="flex items-center justify-between mb-3 px-1 text-[var(--brand-text)] font-bold">
            <button
              type="button"
              onClick={prevMonth}
              aria-label={isVi ? 'Tháng trước' : 'Previous month'}
              className="p-1 rounded-lg hover:bg-[var(--brand-surface)] text-[var(--brand-text)] transition cursor-pointer"
            >
              <CaretLeft size={16} weight="bold" />
            </button>
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              {`${monthNames[viewMonth]} ${viewYear}`}
            </div>
            <button
              type="button"
              onClick={nextMonth}
              aria-label={isVi ? 'Tháng sau' : 'Next month'}
              className="p-1 rounded-lg hover:bg-[var(--brand-surface)] text-[var(--brand-text)] transition cursor-pointer"
            >
              <CaretRight size={16} weight="bold" />
            </button>
          </div>

          {/* Weekday headers */}
          <div className="grid grid-cols-7 gap-1 text-center font-semibold text-[11px] text-[var(--text-muted)] mb-1">
            {weekdayLabels.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>

          {/* Days grid */}
          <div className="grid grid-cols-7 gap-1 text-center text-xs mb-3">
            {/* Previous month trailing days */}
            {Array.from({ length: firstDayOfWeek }).map((_, idx) => {
              const prevDay = prevMonthDays - firstDayOfWeek + idx + 1
              return (
                <div key={`prev-${idx}`} className="py-1.5 text-[var(--text-muted)] opacity-50 font-normal">
                  {prevDay}
                </div>
              )
            })}

            {/* Current month days */}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1
              const isSelected =
                currentDate.getDate() === day &&
                currentDate.getMonth() === viewMonth &&
                currentDate.getFullYear() === viewYear

              return (
                <button
                  key={`cur-${day}`}
                  type="button"
                  onClick={() => handleSelectDay(day)}
                  className={`py-1.5 rounded-lg font-medium transition cursor-pointer ${
                    isSelected
                      ? 'bg-indigo-600 text-white font-bold'
                      : 'hover:bg-[var(--brand-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  {day}
                </button>
              )
            })}
          </div>

          {/* Time Picker Bar */}
          <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-center gap-2">
            <input
              type="text"
              aria-label={isVi ? 'Giờ' : 'Hour'}
              maxLength={2}
              value={inputHour}
              onChange={(e) => {
                const val = e.target.value.replace(/\D/g, '')
                setInputHour(val)
                if (val.length === 2) {
                  handleTimeChange(val, inputMinute, period)
                }
              }}
              onBlur={() => {
                const num = Math.min(12, Math.max(1, parseInt(inputHour, 10) || 12))
                const formatted = String(num).padStart(2, '0')
                setInputHour(formatted)
                handleTimeChange(formatted, inputMinute, period)
              }}
              className="w-10 py-1 text-center font-bold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-lg text-xs"
            />
            <span className="font-bold text-[var(--text-muted)]">:</span>
            <input
              type="text"
              aria-label={isVi ? 'Phút' : 'Minute'}
              maxLength={2}
              value={inputMinute}
              onChange={(e) => {
                const val = e.target.value.replace(/\D/g, '')
                setInputMinute(val)
                if (val.length === 2) {
                  handleTimeChange(inputHour, val, period)
                }
              }}
              onBlur={() => {
                const num = Math.min(59, Math.max(0, parseInt(inputMinute, 10) || 0))
                const formatted = String(num).padStart(2, '0')
                setInputMinute(formatted)
                handleTimeChange(inputHour, formatted, period)
              }}
              className="w-10 py-1 text-center font-bold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-lg text-xs"
            />

            {/* AM / PM toggle */}
            <button
              type="button"
              aria-label={isVi ? 'Đổi buổi sáng/chiều' : 'Toggle AM/PM'}
              onClick={() => {
                const nextPeriod = period === 'AM' ? 'PM' : 'AM'
                setPeriod(nextPeriod)
                handleTimeChange(inputHour, inputMinute, nextPeriod)
              }}
              className="px-2.5 py-1 text-xs font-bold rounded-lg bg-[var(--bg-surface-muted)] hover:bg-[var(--brand-surface)] hover:text-[var(--brand-text)] text-[var(--text-secondary)] border border-[var(--border-default)] transition cursor-pointer"
            >
              {isVi ? (period === 'AM' ? 'SA' : 'CH') : period}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
