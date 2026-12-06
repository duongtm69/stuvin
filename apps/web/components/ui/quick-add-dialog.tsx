'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import {
  X,
  UserPlus,
  ArrowUpRight,
  CalendarBlank,
  Check,
  WarningCircle,
} from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'

export type QuickAddType = 'customer' | 'lead' | 'schedule' | null

interface QuickAddDialogProps {
  type: QuickAddType
  onClose: () => void
}

export function QuickAddDialog({ type, onClose }: QuickAddDialogProps) {
  const router = useRouter()
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  // Customer form state
  const [custFirstName, setCustFirstName] = useState('')
  const [custLastName, setCustLastName] = useState('')
  const [custEmail, setCustEmail] = useState('')
  const [custPhone, setCustPhone] = useState('')
  const [custNotes, setCustNotes] = useState('')

  // Lead form state
  const [leadName, setLeadName] = useState('')
  const [leadEmail, setLeadEmail] = useState('')
  const [leadPhone, setLeadPhone] = useState('')
  const [leadSource, setLeadSource] = useState('WEBSITE')
  const [leadNotes, setLeadNotes] = useState('')

  // Schedule form state
  const [className, setClassName] = useState('')
  const [classDate, setClassDate] = useState(new Date().toISOString().split('T')[0])
  const [startTime, setStartTime] = useState('09:00')
  const [endTime, setEndTime] = useState('10:00')
  const [capacity, setCapacity] = useState('20')

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  if (!type) return null

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    try {
      const fullName = `${custFirstName} ${custLastName}`.trim() || custFirstName || (isVi ? 'Khách hàng mới' : 'New Customer')
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fullName,
          email: custEmail || undefined,
          phoneNumber: custPhone || undefined,
          notes: custNotes || undefined,
        }),
      })

      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.message || (isVi ? 'Không thể tạo khách hàng' : 'Failed to create customer'))
      }

      setSuccess(true)
      setTimeout(() => {
        onClose()
        router.push('/customers')
        router.refresh()
      }, 700)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isVi ? 'Lỗi khi tạo khách hàng' : 'Error creating customer'))
    } finally {
      setLoading(false)
    }
  }

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: leadName,
          email: leadEmail || undefined,
          phone: leadPhone || undefined,
          source: leadSource,
          notes: leadNotes || undefined,
        }),
      })

      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.message || (isVi ? 'Không thể tạo khách tiềm năng' : 'Failed to create lead'))
      }

      setSuccess(true)
      setTimeout(() => {
        onClose()
        router.push('/marketing/leads')
        router.refresh()
      }, 700)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isVi ? 'Lỗi khi tạo khách tiềm năng' : 'Error creating lead'))
    } finally {
      setLoading(false)
    }
  }

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    try {
      const startsAt = new Date(`${classDate}T${startTime}:00`).toISOString()
      const endsAt = new Date(`${classDate}T${endTime}:00`).toISOString()

      const res = await fetch('/api/classes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: className,
          description: isVi ? 'Buổi học được tạo nhanh' : 'Quick created class session',
          capacity: parseInt(capacity) || 20,
          startsAt,
          endsAt,
        }),
      })

      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.message || (isVi ? 'Không thể lên lịch lớp học' : 'Failed to schedule class'))
      }

      setSuccess(true)
      setTimeout(() => {
        onClose()
        router.push('/schedule')
        router.refresh()
      }, 700)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isVi ? 'Lỗi khi lên lịch lớp học' : 'Error scheduling class'))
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
          maxWidth: '480px',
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
            {type === 'customer' && (
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--color-primary-light)',
                  color: 'var(--color-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <UserPlus size={18} weight="bold" />
              </div>
            )}
            {type === 'lead' && (
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--brand-surface)',
                  color: 'var(--brand-text)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ArrowUpRight size={18} weight="bold" />
              </div>
            )}
            {type === 'schedule' && (
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--state-warning-bg)',
                  color: 'var(--state-warning-text)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <CalendarBlank size={18} weight="bold" />
              </div>
            )}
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
                {type === 'customer' && (isVi ? 'Thêm nhanh Khách hàng' : 'Quick Add Customer')}
                {type === 'lead' && (isVi ? 'Thêm nhanh Khách tiềm năng' : 'Quick Add Lead')}
                {type === 'schedule' && (isVi ? 'Lên lịch nhanh Lớp học' : 'Quick Schedule Class')}
              </h2>
              <p
                style={{
                  fontFamily: 'var(--font-inter)',
                  fontSize: '12px',
                  color: 'var(--text-muted)',
                  margin: '2px 0 0',
                }}
              >
                {type === 'customer' && (isVi ? 'Tạo hồ sơ khách hàng mới trong hệ thống CRM' : 'Create a new customer profile in your CRM')}
                {type === 'lead' && (isVi ? 'Ghi nhận khách hàng tiềm năng mới vào quy trình tư vấn' : 'Capture a new sales opportunity into pipeline')}
                {type === 'schedule' && (isVi ? 'Tạo buổi học mới trực tiếp trên lịch' : 'Create a class session on the calendar')}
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

        {/* Form Body */}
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

          {success && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 12px',
                backgroundColor: 'var(--state-success-bg)',
                border: '1px solid var(--state-success-border, var(--state-success-text))',
                borderRadius: '8px',
                color: 'var(--state-success-text)',
                fontSize: '13px',
                marginBottom: '16px',
              }}
            >
              <Check size={16} weight="bold" />
              <span>{isVi ? 'Tạo thành công!' : 'Created successfully!'}</span>
            </div>
          )}

          {/* CUSTOMER FORM */}
          {type === 'customer' && (
            <form onSubmit={handleCreateCustomer} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={labelStyle}>{isVi ? 'Tên *' : 'First Name *'}</label>
                  <input
                    type="text"
                    required
                    value={custFirstName}
                    onChange={(e) => setCustFirstName(e.target.value)}
                    placeholder={isVi ? 'VD: Minh' : 'e.g. Duong'}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>{isVi ? 'Họ' : 'Last Name'}</label>
                  <input
                    type="text"
                    value={custLastName}
                    onChange={(e) => setCustLastName(e.target.value)}
                    placeholder={isVi ? 'VD: Nguyễn' : 'e.g. Trinh'}
                    style={inputStyle}
                  />
                </div>
              </div>

              <div>
                <label style={labelStyle}>{isVi ? 'Số điện thoại' : 'Phone Number'}</label>
                <input
                  type="tel"
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  placeholder={isVi ? 'VD: 0912345678' : 'e.g. 0912345678'}
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>{isVi ? 'Địa chỉ Email' : 'Email Address'}</label>
                <input
                  type="email"
                  value={custEmail}
                  onChange={(e) => setCustEmail(e.target.value)}
                  placeholder={isVi ? 'VD: customer@example.com' : 'e.g. customer@example.com'}
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>{isVi ? 'Ghi chú (không bắt buộc)' : 'Notes (optional)'}</label>
                <textarea
                  rows={2}
                  value={custNotes}
                  onChange={(e) => setCustNotes(e.target.value)}
                  placeholder={isVi ? 'Thông tin bổ sung về khách hàng...' : 'Additional customer information...'}
                  style={{ ...inputStyle, resize: 'vertical' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <Button type="button" variant="secondary" onClick={onClose}>
                  {isVi ? 'Hủy' : 'Cancel'}
                </Button>
                <Button type="submit" variant="primary" disabled={loading}>
                  {loading ? (isVi ? 'Đang tạo...' : 'Creating...') : (isVi ? 'Tạo khách hàng' : 'Create Customer')}
                </Button>
              </div>
            </form>
          )}

          {/* LEAD FORM */}
          {type === 'lead' && (
            <form onSubmit={handleCreateLead} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={labelStyle}>{isVi ? 'Họ và tên *' : 'Full Name *'}</label>
                <input
                  type="text"
                  required
                  value={leadName}
                  onChange={(e) => setLeadName(e.target.value)}
                  placeholder={isVi ? 'VD: Nguyễn Văn A' : 'e.g. Nguyen Van A'}
                  style={inputStyle}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={labelStyle}>{isVi ? 'Số điện thoại' : 'Phone Number'}</label>
                  <input
                    type="tel"
                    value={leadPhone}
                    onChange={(e) => setLeadPhone(e.target.value)}
                    placeholder={isVi ? 'VD: 0987654321' : 'e.g. 0987654321'}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>{isVi ? 'Nguồn khách hàng' : 'Lead Source'}</label>
                  <select
                    value={leadSource}
                    onChange={(e) => setLeadSource(e.target.value)}
                    style={inputStyle}
                  >
                    <option value="WEBSITE">{isVi ? 'Biểu mẫu Website' : 'Website Form'}</option>
                    <option value="FACEBOOK">Facebook / Instagram</option>
                    <option value="TIKTOK">TikTok</option>
                    <option value="WALK_IN">{isVi ? 'Khách vãng lai' : 'Walk-in'}</option>
                    <option value="REFERRAL">{isVi ? 'Bạn bè giới thiệu' : 'Referral'}</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={labelStyle}>{isVi ? 'Địa chỉ Email' : 'Email Address'}</label>
                <input
                  type="email"
                  value={leadEmail}
                  onChange={(e) => setLeadEmail(e.target.value)}
                  placeholder={isVi ? 'VD: lead@example.com' : 'e.g. lead@example.com'}
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>{isVi ? 'Nhu cầu & Ghi chú' : 'Interest & Notes'}</label>
                <textarea
                  rows={2}
                  value={leadNotes}
                  onChange={(e) => setLeadNotes(e.target.value)}
                  placeholder={isVi ? 'Quan tâm lớp Yoga cơ bản / gói trải nghiệm...' : 'Interested in beginner yoga / trial pass...'}
                  style={{ ...inputStyle, resize: 'vertical' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <Button type="button" variant="secondary" onClick={onClose}>
                  {isVi ? 'Hủy' : 'Cancel'}
                </Button>
                <Button type="submit" variant="primary" disabled={loading}>
                  {loading ? (isVi ? 'Đang lưu...' : 'Creating...') : (isVi ? 'Lưu khách tiềm năng' : 'Save Lead')}
                </Button>
              </div>
            </form>
          )}

          {/* SCHEDULE FORM */}
          {type === 'schedule' && (
            <form onSubmit={handleCreateSchedule} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={labelStyle}>{isVi ? 'Tên lớp / Buổi học *' : 'Class / Session Name *'}</label>
                <input
                  type="text"
                  required
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  placeholder={isVi ? 'VD: Hatha Yoga Sáng' : 'e.g. Hatha Yoga Morning'}
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>{isVi ? 'Ngày học *' : 'Date *'}</label>
                <input
                  type="date"
                  required
                  value={classDate}
                  onChange={(e) => setClassDate(e.target.value)}
                  style={inputStyle}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={labelStyle}>{isVi ? 'Giờ bắt đầu' : 'Start Time'}</label>
                  <input
                    type="time"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>{isVi ? 'Giờ kết thúc' : 'End Time'}</label>
                  <input
                    type="time"
                    required
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>{isVi ? 'Sĩ số tối đa' : 'Max Capacity'}</label>
                  <input
                    type="number"
                    min="1"
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                    style={inputStyle}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <Button type="button" variant="secondary" onClick={onClose}>
                  {isVi ? 'Hủy' : 'Cancel'}
                </Button>
                <Button type="submit" variant="primary" disabled={loading}>
                  {loading ? (isVi ? 'Đang tạo...' : 'Creating...') : (isVi ? 'Lên lịch lớp' : 'Schedule Class')}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '12.5px',
  fontWeight: 600,
  color: 'var(--color-text-secondary)',
  marginBottom: '5px',
  fontFamily: 'var(--font-inter)',
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 12px',
  border: '1px solid var(--color-border)',
  borderRadius: '8px',
  fontSize: '13.5px',
  fontFamily: 'var(--font-inter)',
  backgroundColor: 'var(--color-surface)',
  color: 'var(--color-text-primary)',
  outline: 'none',
}
