'use client'

import React, { useState } from 'react'
import { useLocale } from 'next-intl'
import {
  X,
  Snowflake,
  WarningCircle,
  SpinnerGap,
  Info,
} from '@phosphor-icons/react'

export interface FreezeModalEntitlement {
  id: string
  validUntil: string | null
  remainingCredits: number | null
  offering: {
    name: string
    type: string
  }
  student: {
    fullName: string
    avatarUrl?: string | null
    phone?: string | null
  }
}

interface FreezeModalProps {
  entitlement: FreezeModalEntitlement | null
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
}

export function FreezeModal({
  entitlement,
  isOpen,
  onClose,
  onSuccess,
}: FreezeModalProps) {
  const locale = useLocale()
  const isEn = locale === 'en'
  const todayStr = new Date().toISOString().slice(0, 10)
  const [startDate, setStartDate] = useState(todayStr)
  const [endDate, setEndDate] = useState('')
  const [reason, setReason] = useState('')
  const [freezeFee, setFreezeFee] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!isOpen || !entitlement) return null

  // Calculate days difference and new estimated expiry
  let daysDiff = 0
  let estimatedNewValidUntil: Date | null = null

  if (startDate && endDate) {
    const s = new Date(startDate)
    const e = new Date(endDate)
    if (!isNaN(s.getTime()) && !isNaN(e.getTime()) && e.getTime() >= s.getTime()) {
      const diffMs = e.getTime() - s.getTime()
      daysDiff = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)))

      if (entitlement.validUntil) {
        const currentExp = new Date(entitlement.validUntil)
        estimatedNewValidUntil = new Date(currentExp.getTime() + daysDiff * 24 * 60 * 60 * 1000)
      }
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!reason.trim()) {
      setError(isEn ? 'Please enter the freeze reason' : 'Vui lòng nhập lý do bảo lưu thẻ')
      return
    }

    setLoading(true)
    setError(null)

    try {
      const res = await fetch(`/api/entitlements/${entitlement.id}/freeze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startDate: new Date(startDate).toISOString(),
          endDate: endDate ? new Date(endDate).toISOString() : null,
          reason: reason.trim(),
          freezeFee: freezeFee ? parseFloat(freezeFee) : null,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.message || data.error || (isEn ? 'Failed to freeze membership' : 'Bảo lưu thẻ không thành công'))
      }

      onSuccess()
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isEn ? 'Error freezing membership' : 'Có lỗi xảy ra khi bảo lưu thẻ'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '16px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '520px',
          backgroundColor: '#FFFFFF',
          borderRadius: '16px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          overflow: 'hidden',
          animation: 'fadeIn 0.2s ease-out',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid #E2E8F0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: '#F8FAFC',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                backgroundColor: '#EFF6FF',
                color: '#2563EB',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Snowflake size={22} weight="bold" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                {isEn ? 'Freeze Membership' : 'Bảo lưu thẻ tập'}
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '13px', color: '#64748B' }}>
                {entitlement.student.fullName} • {entitlement.offering.name}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              color: '#94A3B8',
              padding: '6px',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} style={{ padding: '24px' }}>
          {error && (
            <div
              style={{
                backgroundColor: '#FEF2F2',
                border: '1px solid #FCA5A5',
                color: '#DC2626',
                padding: '12px 14px',
                borderRadius: '10px',
                fontSize: '13px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '18px',
              }}
            >
              <WarningCircle size={18} weight="bold" />
              <span>{error}</span>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                {isEn ? 'Start Date' : 'Ngày bắt đầu'} <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    fontSize: '13.5px',
                    color: '#0F172A',
                    outline: 'none',
                    backgroundColor: '#FFFFFF',
                  }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                {isEn ? 'End Date (Estimated)' : 'Ngày kết thúc (dự kiến)'}
              </label>
              <input
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                placeholder={isEn ? 'Leave empty if unknown' : 'Để trống nếu chưa rõ'}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  fontSize: '13.5px',
                  color: '#0F172A',
                  outline: 'none',
                  backgroundColor: '#FFFFFF',
                }}
              />
            </div>
          </div>

          {/* Phí bảo lưu */}
          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
              {isEn ? 'Freeze Fee (VND - Optional)' : 'Phí bảo lưu (VND - Tùy chọn)'}
            </label>
            <input
              type="number"
              placeholder={isEn ? '0 (Free)' : '0 (Miễn phí)'}
              value={freezeFee}
              onChange={(e) => setFreezeFee(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                fontSize: '13.5px',
                color: '#0F172A',
                outline: 'none',
              }}
            />
          </div>

          {/* Lý do */}
          <div style={{ marginBottom: '18px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
              {isEn ? 'Freeze Reason' : 'Lý do bảo lưu'} <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={isEn ? 'e.g. Business travel, medical injury, personal schedule...' : 'Ví dụ: Đi công tác, chấn thương, việc cá nhân...'}
              required
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                fontSize: '13.5px',
                color: '#0F172A',
                outline: 'none',
                resize: 'vertical',
                fontFamily: 'inherit',
              }}
            />
          </div>

          {/* Live calculation banner */}
          {daysDiff > 0 && (
            <div
              style={{
                backgroundColor: '#F0FDF4',
                border: '1px solid #BBF7D0',
                borderRadius: '10px',
                padding: '12px 16px',
                marginBottom: '20px',
                fontSize: '13px',
                color: '#166534',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
              }}
            >
              <Info size={18} weight="bold" style={{ marginTop: '2px', flexShrink: 0 }} />
              <div>
                <div style={{ fontWeight: 600, marginBottom: '2px' }}>
                  {isEn ? 'Automatic Expiry Extension Calculation:' : 'Tính toán thời hạn gia hạn tự động:'}
                </div>
                <div>
                  {isEn ? 'Days frozen:' : 'Số ngày bảo lưu:'} <strong>{daysDiff} {isEn ? 'days' : 'ngày'}</strong>
                  {estimatedNewValidUntil && (
                    <>
                      {' '}
                      → {isEn ? 'Estimated new expiry:' : 'Hạn thẻ mới dự kiến:'}{' '}
                      <strong>{estimatedNewValidUntil.toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}</strong>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Actions */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              style={{
                padding: '10px 18px',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                backgroundColor: '#FFFFFF',
                color: '#475569',
                fontSize: '13.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isEn ? 'Cancel' : 'Hủy'}
            </button>
            <button
              type="submit"
              disabled={loading}
              style={{
                padding: '10px 20px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: '#2563EB',
                color: '#FFFFFF',
                fontSize: '13.5px',
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                opacity: loading ? 0.7 : 1,
              }}
            >
              {loading && <SpinnerGap size={16} className="animate-spin" />}
              <span>{loading ? (isEn ? 'Processing...' : 'Đang xử lý...') : (isEn ? 'Confirm Freeze' : 'Xác nhận bảo lưu')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
