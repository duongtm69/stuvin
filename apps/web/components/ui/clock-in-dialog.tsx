'use client'

import { useState, useEffect } from 'react'
import { useLocale } from 'next-intl'
import {
  X,
  Clock,
  Play,
  Stop,
  WarningCircle,
  CalendarCheck,
} from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'

interface ClockInDialogProps {
  open: boolean
  onClose: () => void
}

interface ShiftLogRecord {
  id: string
  startAt: string
  endAt?: string | null
  totalHours?: number | null
}

export function ClockInDialog({ open, onClose }: ClockInDialogProps) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [loading, setLoading] = useState(false)
  const [activeShift, setActiveShift] = useState<{ id: string; startAt: string; notes?: string } | null>(null)
  const [shiftDuration, setShiftDuration] = useState('00:00:00')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [recentHours, setRecentHours] = useState<ShiftLogRecord[]>([])

  const fetchShiftState = async () => {
    try {
      setLoading(true)
      const res = await fetch('/api/staff/shift')
      if (res.ok) {
        const data = await res.json()
        setActiveShift(data.activeShift)
        setRecentHours(data.recentHours || [])
      }
    } catch {
      // ignore
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open) {
      fetchShiftState()
    }
  }, [open])

  // Live timer for active shift
  useEffect(() => {
    if (!activeShift) {
      setShiftDuration('00:00:00')
      return
    }

    const startTime = new Date(activeShift.startAt).getTime()

    const updateTimer = () => {
      const diffMs = Math.max(0, Date.now() - startTime)
      const totalSecs = Math.floor(diffMs / 1000)
      const hrs = String(Math.floor(totalSecs / 3600)).padStart(2, '0')
      const mins = String(Math.floor((totalSecs % 3600) / 60)).padStart(2, '0')
      const secs = String(totalSecs % 60).padStart(2, '0')
      setShiftDuration(`${hrs}:${mins}:${secs}`)
    }

    updateTimer()
    const interval = setInterval(updateTimer, 1000)
    return () => clearInterval(interval)
  }, [activeShift])

  if (!open) return null

  const handleClockIn = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/staff/shift', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'clock_in', notes }),
      })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.message || (isVi ? 'Chấm công vào ca thất bại' : 'Failed to clock in'))
      }
      const data = await res.json()
      setActiveShift(data.activeShift)
      setNotes('')
      fetchShiftState()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isVi ? 'Lỗi khi chấm công vào ca' : 'Error clocking in'))
    } finally {
      setLoading(false)
    }
  }

  const handleClockOut = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/staff/shift', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'clock_out', notes }),
      })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.message || (isVi ? 'Chấm công kết thúc ca thất bại' : 'Failed to clock out'))
      }
      setActiveShift(null)
      setNotes('')
      fetchShiftState()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isVi ? 'Lỗi khi chấm công kết thúc ca' : 'Error clocking out'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.45)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '16px',
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '460px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: '16px',
          boxShadow: 'var(--shadow-modal)',
          overflow: 'hidden',
          animation: 'fadeInScale 150ms ease-out',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '18px 20px',
            borderBottom: '1px solid var(--color-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                backgroundColor: activeShift ? 'var(--state-success-bg)' : 'var(--brand-surface)',
                color: activeShift ? 'var(--state-success-text)' : 'var(--brand-text)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Clock size={18} weight="bold" />
            </div>
            <div>
              <h2
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '16px',
                  fontWeight: 700,
                  margin: 0,
                  color: 'var(--text-primary)',
                }}
              >
                {isVi ? 'Chấm công ca làm việc' : 'Staff Shift Time Tracking'}
              </h2>
              <p
                style={{
                  fontFamily: 'var(--font-inter)',
                  fontSize: '12px',
                  color: 'var(--text-muted)',
                  margin: '2px 0 0',
                }}
              >
                {isVi ? 'Ghi nhận giờ làm việc và chấm công theo ca' : 'Log working hours and shift attendance'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-muted)',
              padding: '4px',
              borderRadius: '6px',
            }}
          >
            <X size={18} weight="bold" />
          </button>
        </div>

        {/* Content */}
        <div style={{ padding: '20px' }}>
          {error && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 12px',
                backgroundColor: 'var(--state-danger-bg)',
                border: '1px solid var(--state-danger-border, var(--state-danger-text))',
                borderRadius: '8px',
                color: 'var(--state-danger-text)',
                fontSize: '13px',
                marginBottom: '16px',
              }}
            >
              <WarningCircle size={16} weight="bold" />
              <span>{error}</span>
            </div>
          )}

          {/* Active Shift Card */}
          <div
            style={{
              padding: '20px',
              borderRadius: '12px',
              border: '1px solid var(--color-border)',
              backgroundColor: activeShift ? 'var(--color-surface-raised)' : 'var(--color-surface)',
              textAlign: 'center',
              marginBottom: '20px',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {activeShift
                ? (isVi ? '🟢 Đang trong ca làm việc' : '🟢 Shift In Progress')
                : (isVi ? '⚪ Chưa bắt đầu ca' : '⚪ Currently Off Shift')}
            </div>

            <div
              style={{
                fontFamily: 'var(--font-mono, monospace)',
                fontSize: '36px',
                fontWeight: 700,
                color: activeShift ? 'var(--color-primary)' : 'var(--color-text-muted)',
                margin: '12px 0 4px',
                letterSpacing: '0.05em',
              }}
            >
              {shiftDuration}
            </div>

            {activeShift && (
              <div style={{ fontSize: '12.5px', color: 'var(--color-text-muted)' }}>
                {isVi ? 'Bắt đầu lúc' : 'Started at'} {new Date(activeShift.startAt).toLocaleTimeString(isVi ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' })}
              </div>
            )}

            <div style={{ marginTop: '16px' }}>
              {!activeShift ? (
                <Button
                  variant="primary"
                  onClick={handleClockIn}
                  disabled={loading}
                  style={{ width: '100%', height: '42px', fontSize: '14px', fontWeight: 600 }}
                >
                  <Play size={16} weight="bold" style={{ marginRight: '6px' }} />
                  {loading
                    ? (isVi ? 'Đang chấm công vào...' : 'Clocking in...')
                    : (isVi ? 'Chấm công vào ca' : 'Clock In Now')}
                </Button>
              ) : (
                <Button
                  variant="danger"
                  onClick={handleClockOut}
                  disabled={loading}
                  style={{ width: '100%', height: '42px', fontSize: '14px', fontWeight: 600 }}
                >
                  <Stop size={16} weight="bold" style={{ marginRight: '6px' }} />
                  {loading
                    ? (isVi ? 'Đang kết thúc ca...' : 'Clocking out...')
                    : (isVi ? 'Chấm công ra ca (Kết thúc)' : 'Clock Out (Finish Shift)')}
                </Button>
              )}
            </div>
          </div>

          {/* Shift Notes */}
          <div style={{ marginBottom: '18px' }}>
            <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '5px' }}>
              {isVi ? 'Ghi chú ca làm việc (không bắt buộc)' : 'Shift Note (optional)'}
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={isVi ? 'VD: Ca sáng quầy lễ tân, trực tiếp đón học viên' : 'e.g. Front desk morning shift, covering reception'}
              style={{
                width: '100%',
                padding: '8px 12px',
                border: '1px solid var(--color-border)',
                borderRadius: '8px',
                fontSize: '13px',
                backgroundColor: 'var(--color-surface)',
                color: 'var(--color-text-primary)',
                outline: 'none',
              }}
            />
          </div>

          {/* Recent Shifts */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '8px' }}>
              <CalendarCheck size={16} />
              <span>{isVi ? 'Lịch sử ca gần đây' : 'Recent Shift Log'}</span>
            </div>

            {recentHours.length === 0 ? (
              <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', padding: '8px 0' }}>
                {isVi ? 'Chưa có lịch sử ca làm việc gần đây.' : 'No recent shift records found.'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {recentHours.slice(0, 3).map((hour: ShiftLogRecord) => {
                  const isClosed = hour.endAt && hour.endAt !== hour.startAt
                  return (
                    <div
                      key={hour.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 10px',
                        borderRadius: '6px',
                        backgroundColor: 'var(--color-surface-raised)',
                        fontSize: '12px',
                      }}
                    >
                      <div style={{ color: 'var(--color-text-primary)', fontWeight: 500 }}>
                        {new Date(hour.startAt).toLocaleDateString(isVi ? 'vi-VN' : 'en-US')}
                      </div>
                      <div style={{ color: 'var(--color-text-secondary)' }}>
                        {new Date(hour.startAt).toLocaleTimeString(isVi ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' })}
                        {isClosed && hour.endAt && ` – ${new Date(hour.endAt).toLocaleTimeString(isVi ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' })}`}
                      </div>
                      <div style={{ color: isClosed ? 'var(--text-muted)' : 'var(--state-success-text)', fontWeight: 600 }}>
                        {isClosed ? (isVi ? 'Đã hoàn thành' : 'Completed') : (isVi ? 'Đang mở' : 'Open')}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
