'use client'

import React, { useState } from 'react'
import { useLocale } from 'next-intl'
import {
  X,
  PlusMinus,
  WarningCircle,
  SpinnerGap,
} from '@phosphor-icons/react'

export interface AdjustCreditsEntitlement {
  id: string
  remainingCredits: number | null
  initialCredits?: number | null
  offering: {
    name: string
    type: string
  }
  student: {
    fullName: string
  }
}

interface AdjustCreditsModalProps {
  entitlement: AdjustCreditsEntitlement | null
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
}

export function AdjustCreditsModal({
  entitlement,
  isOpen,
  onClose,
  onSuccess,
}: AdjustCreditsModalProps) {
  const locale = useLocale()
  const isEn = locale === 'en'
  const [amount, setAmount] = useState<number>(1)
  const [reason, setReason] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!isOpen || !entitlement) return null

  const currentCredits = entitlement.remainingCredits ?? 0
  const isUnlimited = entitlement.remainingCredits === null || entitlement.offering.type === 'MEMBERSHIP'
  const newCredits = isUnlimited ? null : Math.max(0, currentCredits + amount)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (amount === 0) {
      setError(isEn ? 'Adjustment credit amount must not be 0' : 'Số buổi điều chỉnh phải khác 0')
      return
    }
    if (!reason.trim()) {
      setError(isEn ? 'Please enter the adjustment reason' : 'Vui lòng nhập lý do điều chỉnh')
      return
    }

    setLoading(true)
    setError(null)

    try {
      const res = await fetch('/api/credits/adjust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entitlementId: entitlement.id,
          amount,
          reason: reason.trim(),
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.message || data.error || (isEn ? 'Failed to adjust credits' : 'Điều chỉnh số buổi không thành công'))
      }

      onSuccess()
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isEn ? 'Error adjusting credits' : 'Có lỗi xảy ra khi điều chỉnh số buổi'))
    } finally {
      setLoading(false)
    }
  }

  const quickOptions = [1, 5, 10, -1, -5]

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
          maxWidth: '480px',
          backgroundColor: '#FFFFFF',
          borderRadius: '16px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          overflow: 'hidden',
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
                backgroundColor: '#F5F3FF',
                color: '#7C3AED',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <PlusMinus size={22} weight="bold" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                {isEn ? 'Adjust Credits' : 'Điều chỉnh số buổi'}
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

          {/* Balance comparison card */}
          <div
            style={{
              backgroundColor: '#F8FAFC',
              borderRadius: '12px',
              border: '1px solid #E2E8F0',
              padding: '16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '20px',
            }}
          >
            <div>
              <div style={{ fontSize: '12px', color: '#64748B', fontWeight: 600 }}>{isEn ? 'Current Credits' : 'Số buổi hiện tại'}</div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                {isUnlimited ? (isEn ? 'Unlimited' : 'Không giới hạn') : `${currentCredits} ${isEn ? 'credits' : 'buổi'}`}
              </div>
            </div>

            {!isUnlimited && (
              <>
                <div style={{ color: '#94A3B8', fontSize: '18px' }}>→</div>
                <div>
                  <div style={{ fontSize: '12px', color: '#64748B', fontWeight: 600 }}>{isEn ? 'After Adjustment' : 'Sau điều chỉnh'}</div>
                  <div
                    style={{
                      fontSize: '20px',
                      fontWeight: 800,
                      color: amount >= 0 ? '#16A34A' : '#DC2626',
                      fontFamily: 'var(--font-manrope)',
                    }}
                  >
                    {newCredits} {isEn ? 'credits' : 'buổi'}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Amount input */}
          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
              {isEn ? 'Credits to change (+ add, - deduct)' : 'Số buổi thay đổi (+ thêm, - bớt)'} <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(parseInt(e.target.value, 10) || 0)}
              required
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                fontSize: '15px',
                fontWeight: 700,
                color: '#0F172A',
                outline: 'none',
              }}
            />

            {/* Quick buttons */}
            <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
              {quickOptions.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setAmount(opt)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: '1px solid #E2E8F0',
                    backgroundColor: amount === opt ? '#7C3AED' : '#F1F5F9',
                    color: amount === opt ? '#FFFFFF' : '#475569',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {opt > 0 ? `+${opt}` : opt}
                </button>
              ))}
            </div>
          </div>

          {/* Reason */}
          <div style={{ marginBottom: '22px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
              {isEn ? 'Adjustment Note / Reason' : 'Ghi chú lý do'} <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={isEn ? 'e.g. Holiday compensation, purchased extra session, error correction...' : 'Ví dụ: Bù buổi do lễ, học viên mua thêm buổi tập ngoài gói, điều chỉnh sai sót...'}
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
                backgroundColor: '#7C3AED',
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
              <span>{loading ? (isEn ? 'Updating...' : 'Đang cập nhật...') : (isEn ? 'Update Credits' : 'Cập nhật số buổi')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
