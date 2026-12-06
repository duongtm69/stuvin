'use client'

import { useOfferingRequestHeaders } from '@/lib/use-offering-request-headers'

import React, { useState } from 'react'
import { useLocale } from 'next-intl'
import {
  X,
  Package,
  WarningCircle,
  SpinnerGap,
} from '@phosphor-icons/react'

interface CreateOfferingModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
}

export function CreateOfferingModal({
  isOpen,
  onClose,
  onSuccess,
}: CreateOfferingModalProps) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const offeringHeaders = useOfferingRequestHeaders()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [type, setType] = useState<string>('CLASS')
  const [amount, setAmount] = useState<string>('')
  const [pricingModel, setPricingModel] = useState<'FLAT_FEE' | 'PER_SESSION'>('FLAT_FEE')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      setError(isVi ? 'Vui lòng nhập tên gói tập / dịch vụ' : 'Please enter an offering name')
      return
    }

    setLoading(true)
    setError(null)

    try {
      // The server commits the draft and optional initial price together.
      const res = await fetch('/api/offerings', {
        method: 'POST',
        headers: offeringHeaders(),
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || null,
          type,
          status: 'DRAFT',
          ...(amount.trim() ? { amount: amount.trim(), currency: 'VND', pricingModel } : {}),
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.message || data.error || (isVi ? 'Tạo gói tập không thành công' : 'Failed to create offering'))
      }

      onSuccess()
      onClose()
      setName('')
      setDescription('')
      setAmount('')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isVi ? 'Có lỗi xảy ra khi tạo gói tập' : 'An error occurred while creating offering'))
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
                backgroundColor: '#EEF2FF',
                color: '#4F46E5',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Package size={22} weight="bold" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                {isVi ? 'Tạo Gói tập & Dịch vụ mới' : 'Create New Offering'}
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '13px', color: '#64748B' }}>
                {isVi
                  ? 'Thêm gói hội viên, thẻ buổi, lớp lẻ hoặc dịch vụ vào danh mục'
                  : 'Add a membership, class pack, drop-in class, or service to your catalog'}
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

          {/* Tên gói */}
          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
              {isVi ? 'Tên gói dịch vụ' : 'Offering name'} <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                isVi
                  ? 'Ví dụ: Gói Hội Viên Không Giới Hạn 1 Tháng, Thẻ 10 Buổi Yoga...'
                  : 'e.g. Monthly Unlimited Membership, 10-Class Yoga Pack...'
              }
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

          {/* Loại dịch vụ */}
          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
              {isVi ? 'Loại hình' : 'Type'} <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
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
              <option value="MEMBERSHIP">
                {isVi ? 'Gói Hội Viên (Membership - Theo thời hạn)' : 'Membership (Recurring / Time-based)'}
              </option>
              <option value="CREDIT_PACK">
                {isVi ? 'Gói Buổi Tập (Class Pack - Trừ lượt)' : 'Class Pack (Credit-based)'}
              </option>
              <option value="CLASS">
                {isVi ? 'Lớp Lẻ / Buổi Lẻ (Drop-in Class)' : 'Drop-in Class'}
              </option>
              <option value="SERVICE">
                {isVi ? 'Dịch Vụ Cá Nhân / 1-on-1 (Private Appointment)' : 'Private 1-on-1 Appointment Service'}
              </option>
              <option value="RETAIL_PRODUCT">
                {isVi ? 'Sản Phẩm Bán Lẻ (Retail)' : 'Retail Product'}
              </option>
              <option value="GIFT_CARD">
                {isVi ? 'Thẻ Quà Tặng (Gift Card)' : 'Gift Card'}
              </option>
            </select>
          </div>

          {/* Giá niêm yết */}
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px', marginBottom: '16px' }}>
            <div>
              <label htmlFor="catalog-create-amount" style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                {isVi ? 'Giá niêm yết ban đầu (VND)' : 'Initial list price (VND)'}
              </label>
              <div style={{ position: 'relative' }}>
                <input id="catalog-create-amount"
                  type="text"
                  inputMode="decimal"
                  maxLength={20}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={isVi ? 'Ví dụ: 1200000' : 'e.g. 1200000'}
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

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                {isVi ? 'Mô hình giá' : 'Pricing model'}
              </label>
              <select
                value={pricingModel}
                onChange={(e) => setPricingModel(e.target.value as 'FLAT_FEE' | 'PER_SESSION')}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  fontSize: '13px',
                  color: '#0F172A',
                  outline: 'none',
                  backgroundColor: '#FFFFFF',
                }}
              >
                <option value="FLAT_FEE">{isVi ? 'Trọn gói (Flat)' : 'Flat fee'}</option>
                <option value="PER_SESSION">{isVi ? 'Theo buổi' : 'Per session'}</option>
              </select>
            </div>
          </div>

          {/* Mô tả */}
          <div style={{ marginBottom: '22px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
              {isVi ? 'Mô tả chi tiết' : 'Description'}
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={isVi ? 'Thông tin quyền lợi, điều kiện sử dụng gói...' : 'Benefits, usage terms, and details...'}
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
              {isVi ? 'Hủy' : 'Cancel'}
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
              <span>{loading ? (isVi ? 'Đang tạo...' : 'Creating...') : (isVi ? 'Tạo gói tập' : 'Create offering')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
