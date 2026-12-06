'use client'

import React, { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import { Button } from '@/components/ui/button'

interface CreateCustomerModalProps {
  open: boolean
  onClose: () => void
  onSuccess?: () => void
  isEn?: boolean
}

export function CreateCustomerModal({ open, onClose, onSuccess, isEn: isEnProp }: CreateCustomerModalProps) {
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isEn = isEnProp ?? (locale === 'en')

  const [fullName, setFullName] = useState('')
  const [preferredName, setPreferredName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [gender, setGender] = useState('')
  const [error, setError] = useState<string | null>(null)

  const createMutation = useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}))
        throw new Error(errorData.error || (isEn ? 'Failed to create customer profile' : 'Tạo hồ sơ khách hàng thất bại'))
      }
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] })
      setFullName('')
      setPreferredName('')
      setEmail('')
      setPhone('')
      setGender('')
      setError(null)
      onSuccess?.()
      onClose()
    },
    onError: (err: Error) => {
      setError(err.message || (isEn ? 'An error occurred while creating customer' : 'Có lỗi xảy ra khi tạo khách hàng'))
    },
  })

  if (!open) return null

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!fullName.trim()) {
      setError(isEn ? 'Please enter customer full name' : 'Vui lòng nhập họ và tên khách hàng')
      return
    }
    createMutation.mutate({
      fullName: fullName.trim(),
      preferredName: preferredName.trim() || undefined,
      email: email.trim() || undefined,
      phone: phone.trim() || undefined,
      gender: gender || undefined,
      isStudent: true,
    })
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 50,
        backgroundColor: 'rgba(0,0,0,0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          borderRadius: '12px',
          padding: '24px',
          maxWidth: '460px',
          width: '100%',
          boxShadow: 'var(--shadow-modal, 0 20px 25px -5px rgba(0, 0, 0, 0.2))',
          border: '1px solid var(--color-border)',
        }}
      >
        <h3
          style={{
            fontFamily: 'var(--font-manrope)',
            fontSize: '17px',
            fontWeight: 700,
            color: 'var(--color-text-primary)',
            marginBottom: '6px',
          }}
        >
          {isEn ? 'New Customer (CRM)' : 'Thêm khách hàng mới (CRM)'}
        </h3>
        <p
          style={{
            fontFamily: 'var(--font-inter)',
            fontSize: '13px',
            color: 'var(--color-text-secondary)',
            marginBottom: '18px',
          }}
        >
          {isEn
            ? 'Create an individual customer profile or parent/guardian to manage contacts and members.'
            : 'Tạo hồ sơ khách hàng độc lập hoặc người giám hộ / phụ huynh để quản lý liên hệ và học viên.'}
        </p>

        {error && (
          <div
            style={{
              padding: '10px 12px',
              backgroundColor: 'var(--state-danger-bg)',
              border: '1px solid var(--state-danger-border)',
              color: 'var(--state-danger-text)',
              borderRadius: '6px',
              fontSize: '12px',
              fontFamily: 'var(--font-inter)',
              marginBottom: '16px',
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', fontWeight: 500, color: 'var(--color-text-secondary)' }}>
              {isEn ? 'Full name' : 'Họ và tên'} <span style={{ color: 'var(--state-danger-text)' }}>*</span>
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={isEn ? 'e.g. Nguyen Thi Lan' : 'VD: Nguyễn Thị Lan'}
              style={{
                height: '36px',
                padding: '0 12px',
                borderRadius: '6px',
                border: '1px solid var(--color-border)',
                fontSize: '13px',
                fontFamily: 'var(--font-inter)',
                backgroundColor: 'var(--color-surface)',
                color: 'var(--color-text-primary)',
              }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', fontWeight: 500, color: 'var(--color-text-secondary)' }}>
              {isEn ? 'Preferred name / Title' : 'Tên gọi thường dùng / Danh xưng'}
            </label>
            <input
              type="text"
              value={preferredName}
              onChange={(e) => setPreferredName(e.target.value)}
              placeholder={isEn ? 'e.g. Lan, Ms. Jane...' : 'VD: Chị Lan...'}
              style={{
                height: '36px',
                padding: '0 12px',
                borderRadius: '6px',
                border: '1px solid var(--color-border)',
                fontSize: '13px',
                fontFamily: 'var(--font-inter)',
                backgroundColor: 'var(--color-surface)',
                color: 'var(--color-text-primary)',
              }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', fontWeight: 500, color: 'var(--color-text-secondary)' }}>
                {isEn ? 'Phone number' : 'Số điện thoại'}
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0912345678"
                style={{
                  height: '36px',
                  padding: '0 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border)',
                  fontSize: '13px',
                  fontFamily: 'var(--font-inter)',
                  backgroundColor: 'var(--color-surface)',
                  color: 'var(--color-text-primary)',
                }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', fontWeight: 500, color: 'var(--color-text-secondary)' }}>
                {isEn ? 'Gender' : 'Giới tính'}
              </label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                style={{
                  height: '36px',
                  padding: '0 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border)',
                  fontSize: '13px',
                  fontFamily: 'var(--font-inter)',
                  backgroundColor: 'var(--color-surface)',
                  color: 'var(--color-text-primary)',
                }}
              >
                <option value="">{isEn ? '-- Select --' : '-- Chọn --'}</option>
                <option value="MALE">{isEn ? 'Male' : 'Nam'}</option>
                <option value="FEMALE">{isEn ? 'Female' : 'Nữ'}</option>
                <option value="OTHER">{isEn ? 'Other' : 'Khác'}</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', fontWeight: 500, color: 'var(--color-text-secondary)' }}>
              Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="customer@example.com"
              style={{
                height: '36px',
                padding: '0 12px',
                borderRadius: '6px',
                border: '1px solid var(--color-border)',
                fontSize: '13px',
                fontFamily: 'var(--font-inter)',
                backgroundColor: 'var(--color-surface)',
                color: 'var(--color-text-primary)',
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
            <Button type="button" variant="secondary" size="md" onClick={onClose}>
              {isEn ? 'Cancel' : 'Hủy'}
            </Button>
            <Button id="btn-submit-create-customer" type="submit" variant="primary" size="md" disabled={createMutation.isPending}>
              {createMutation.isPending
                ? (isEn ? 'Creating...' : 'Đang tạo...')
                : (isEn ? 'Create customer' : 'Tạo hồ sơ khách hàng')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
