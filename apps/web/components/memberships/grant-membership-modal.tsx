'use client'

import React, { useState } from 'react'
import { useLocale } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import {
  X,
  PlusCircle,
  MagnifyingGlass,
  WarningCircle,
  SpinnerGap,
} from '@phosphor-icons/react'

interface StudentItem {
  id: string
  fullName: string
  phoneNumber?: string | null
  phone?: string | null
  email?: string | null
}

interface OfferingItem {
  id: string
  name: string
  type: string
  description?: string | null
}

interface GrantMembershipModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
  defaultOfferingId?: string
}

export function GrantMembershipModal({
  isOpen,
  onClose,
  onSuccess,
  defaultOfferingId,
}: GrantMembershipModalProps) {
  const locale = useLocale()
  const isEn = locale === 'en'
  const [studentSearch, setStudentSearch] = useState('')
  const [selectedStudent, setSelectedStudent] = useState<StudentItem | null>(null)
  const [selectedOfferingId, setSelectedOfferingId] = useState(defaultOfferingId || '')
  const [initialCredits, setInitialCredits] = useState<number>(10)
  const [validDays, setValidDays] = useState<number>(30)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  React.useEffect(() => {
    if (isOpen && defaultOfferingId) {
      setSelectedOfferingId(defaultOfferingId)
    }
  }, [isOpen, defaultOfferingId])

  // Query students
  const { data: students = [] } = useQuery<StudentItem[]>({
    queryKey: ['students-grant-lookup', studentSearch],
    queryFn: async () => {
      const res = await fetch(`/api/customers?search=${encodeURIComponent(studentSearch)}&pageSize=8`)
      if (!res.ok) return []
      const json = await res.json()
      return json.items || json.profiles || json.data || []
    },
    enabled: isOpen,
    staleTime: 30_000,
  })

  // Query offerings
  const { data: rawOfferings = [] } = useQuery<OfferingItem[]>({
    queryKey: ['offerings-grant-lookup'],
    queryFn: async () => {
      const res = await fetch(`/api/offerings?status=ACTIVE`)
      if (!res.ok) return []
      const json = await res.json()
      return json.offerings || json.data || []
    },
    enabled: isOpen,
    staleTime: 60_000,
  })

  // Exclude physical retail merchandise & cash gift cards
  const offerings = rawOfferings.filter(
    (o) => o.type !== 'RETAIL_PRODUCT' && o.type !== 'GIFT_CARD'
  )

  if (!isOpen) return null

  const selectedOffering = offerings.find((o) => o.id === selectedOfferingId)
  const isMembership = selectedOffering?.type === 'MEMBERSHIP'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedStudent) {
      setError(isEn ? 'Please select a customer / recipient' : 'Vui lòng chọn khách hàng nhận thẻ')
      return
    }
    if (!selectedOfferingId) {
      setError(isEn ? 'Please select a package / service' : 'Vui lòng chọn gói tập / dịch vụ')
      return
    }

    setLoading(true)
    setError(null)

    try {
      const validFrom = new Date()
      const validUntil = validDays > 0 ? new Date(validFrom.getTime() + validDays * 24 * 60 * 60 * 1000) : undefined

      const res = await fetch('/api/entitlements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: selectedStudent.id,
          offeringId: selectedOfferingId,
          initialCredits: isMembership ? undefined : initialCredits,
          validFrom: validFrom.toISOString(),
          validUntil: validUntil?.toISOString(),
          sourceId: 'manual_admin_grant',
          idempotencyKey: `grant_${selectedStudent.id}_${Date.now()}`,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.message || data.error || (isEn ? 'Failed to grant membership' : 'Cấp thẻ không thành công'))
      }

      onSuccess()
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isEn ? 'Error granting membership' : 'Có lỗi xảy ra khi cấp thẻ'))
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
          maxWidth: '540px',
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
                backgroundColor: '#EEF2FF',
                color: '#4F46E5',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <PlusCircle size={22} weight="bold" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                {isEn ? 'Grant New Membership / Class Pack' : 'Cấp thẻ tập mới'}
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '13px', color: '#64748B' }}>
                {isEn ? 'Manually grant a membership or session package to a customer' : 'Cấp trực tiếp gói hội viên hoặc thẻ buổi cho khách hàng'}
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

          {/* Student selection */}
          <div style={{ marginBottom: '18px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
              {isEn ? 'Customer / Recipient' : 'Khách hàng nhận thẻ'} <span style={{ color: '#EF4444' }}>*</span>
            </label>
            {selectedStudent ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  border: '1px solid #C7D2FE',
                  backgroundColor: '#EEF2FF',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      backgroundColor: '#4F46E5',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 700,
                      fontSize: '13px',
                    }}
                  >
                    {selectedStudent.fullName.charAt(0)}
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#1E1B4B' }}>{selectedStudent.fullName}</div>
                    <div style={{ fontSize: '12px', color: '#6366F1' }}>{selectedStudent.phoneNumber || selectedStudent.phone || selectedStudent.email || (isEn ? 'Customer' : 'Khách hàng')}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedStudent(null)}
                  style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#4F46E5', fontSize: '12.5px', fontWeight: 600 }}
                >
                  {isEn ? 'Change' : 'Đổi'}
                </button>
              </div>
            ) : (
              <div>
                <div style={{ position: 'relative', marginBottom: '6px' }}>
                  <MagnifyingGlass size={16} style={{ position: 'absolute', left: '12px', top: '12px', color: '#94A3B8' }} />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder={isEn ? 'Search by name, phone number, email...' : 'Tìm theo tên, số điện thoại, email...'}
                    style={{
                      width: '100%',
                      padding: '9px 12px 9px 36px',
                      borderRadius: '8px',
                      border: '1px solid #CBD5E1',
                      fontSize: '13px',
                      outline: 'none',
                    }}
                  />
                </div>
                <div
                  style={{
                    maxHeight: '140px',
                    overflowY: 'auto',
                    border: '1px solid #E2E8F0',
                    borderRadius: '8px',
                    backgroundColor: '#FAFAFA',
                  }}
                >
                  {students.length === 0 ? (
                    <div style={{ padding: '12px', textAlign: 'center', fontSize: '12.5px', color: '#94A3B8' }}>
                      {isEn ? 'No customers found' : 'Không tìm thấy khách hàng'}
                    </div>
                  ) : (
                    students.map((st) => (
                      <div
                        key={st.id}
                        onClick={() => setSelectedStudent(st)}
                        style={{
                          padding: '8px 12px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          cursor: 'pointer',
                          borderBottom: '1px solid #F1F5F9',
                          fontSize: '13px',
                        }}
                      >
                        <span style={{ fontWeight: 600, color: '#0F172A' }}>{st.fullName}</span>
                        <span style={{ fontSize: '12px', color: '#64748B' }}>{st.phoneNumber || st.phone || st.email || ''}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Offering selection */}
          <div style={{ marginBottom: '18px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
              {isEn ? 'Package / Offering' : 'Gói tập / Dịch vụ'} <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <select
              value={selectedOfferingId}
              onChange={(e) => setSelectedOfferingId(e.target.value)}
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
            >
              <option value="">{isEn ? '-- Select a package --' : '-- Chọn gói tập --'}</option>
              {offerings.map((off) => (
                <option key={off.id} value={off.id}>
                  {off.name} ({off.type === 'MEMBERSHIP' ? (isEn ? 'Membership' : 'Hội viên') : off.type === 'CREDIT_PACK' ? (isEn ? 'Class Pack' : 'Gói buổi') : off.type})
                </option>
              ))}
            </select>
          </div>

          {/* Credits & Validity */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '22px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                {isEn ? 'Initial Credits' : 'Số buổi ban đầu'}
              </label>
              <input
                type="number"
                disabled={isMembership}
                value={isMembership ? '' : initialCredits}
                onChange={(e) => setInitialCredits(parseInt(e.target.value, 10) || 0)}
                placeholder={isMembership ? (isEn ? 'Unlimited' : 'Không giới hạn') : '10'}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  fontSize: '13.5px',
                  color: '#0F172A',
                  outline: 'none',
                  backgroundColor: isMembership ? '#F1F5F9' : '#FFFFFF',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                {isEn ? 'Validity Period (Days)' : 'Thời hạn sử dụng (Số ngày)'}
              </label>
              <input
                type="number"
                value={validDays}
                onChange={(e) => setValidDays(parseInt(e.target.value, 10) || 0)}
                placeholder="30"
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
                backgroundColor: '#4F46E5',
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
              <span>{loading ? (isEn ? 'Processing...' : 'Đang xử lý...') : (isEn ? 'Grant Membership' : 'Cấp thẻ ngay')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
