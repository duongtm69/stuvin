'use client'

import { currentOfferingPrice } from '@/lib/offering-price'

import { useOfferingRequestHeaders } from '@/lib/use-offering-request-headers'

import { formatMoney as formatCatalogMoney } from '@/lib/money'

import React, { useState, useEffect } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  X,
  Package,
  CheckCircle,
  WarningCircle,
  SpinnerGap,
  Plus,
} from '@phosphor-icons/react'

export interface OfferingPriceItem {
  id: string
  amount: number | string
  currency: string
  pricingModel: string
  effectiveFrom: string
  effectiveTo?: string | null
  status: string
}

export interface OfferingDetailItem {
  id: string
  name: string
  description?: string | null
  type: string
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED'
  version: number
  prices?: OfferingPriceItem[]
  createdAt: string
  updatedAt: string
}

interface OfferingEditDrawerProps {
  offeringId: string | null
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
}

export function OfferingEditDrawer({
  offeringId,
  isOpen,
  onClose,
  onSuccess,
}: OfferingEditDrawerProps) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const offeringHeaders = useOfferingRequestHeaders()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [newPriceAmount, setNewPriceAmount] = useState('')
  const [newPriceModel, setNewPriceModel] = useState<'FLAT_FEE' | 'PER_SESSION'>('FLAT_FEE')
  const [isAddingPrice, setIsAddingPrice] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  // Fetch full offering details
  const { data: offering, isLoading } = useQuery<OfferingDetailItem>({
    queryKey: ['offering-detail', offeringId],
    queryFn: async () => {
      if (!offeringId) throw new Error('No offering ID')
      const res = await fetch(`/api/offerings/${offeringId}`)
      if (!res.ok) throw new Error(isVi ? 'Không thể tải chi tiết gói tập' : 'Could not load offering details')
      const json = await res.json()
      return json.data
    },
    enabled: isOpen && !!offeringId,
  })

  // Sync state when data loads
  useEffect(() => {
    if (offering) {
      setName(offering.name || '')
      setDescription(offering.description || '')
      setError(null)
      setSuccessMessage(null)
    }
  }, [offering])

  if (!isOpen || !offeringId) return null

  // Save offering metadata (PATCH /api/offerings/[id])
  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      setError(isVi ? 'Tên gói tập không được để trống' : 'Offering name is required')
      return
    }
    if (!offering) return

    setLoading(true)
    setError(null)

    try {
      const res = await fetch(`/api/offerings/${offeringId}`, {
        method: 'PUT',
        headers: offeringHeaders(),
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || null,
          expectedVersion: offering.version,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.message || data.error || (isVi ? 'Cập nhật thất bại' : 'Update failed'))
      }

      setSuccessMessage(isVi ? 'Đã cập nhật thông tin gói tập thành công' : 'Offering updated successfully')
      queryClient.invalidateQueries({ queryKey: ['offering-detail', offeringId] })
      queryClient.invalidateQueries({ queryKey: ['offerings'] })
      onSuccess()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isVi ? 'Có lỗi xảy ra khi lưu' : 'An error occurred while saving'))
    } finally {
      setLoading(false)
    }
  }

  // Create new active price (POST /api/offerings/[id]/prices)
  const handleAddPrice = async (e: React.FormEvent) => {
    e.preventDefault()
    const amountVal = newPriceAmount.trim()
    if (!/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/.test(amountVal)) {
      setError(isVi ? 'Giá tiền không hợp lệ' : 'Invalid price amount')
      return
    }
    if (!offering) return

    setLoading(true)
    setError(null)

    try {
      const res = await fetch(`/api/offerings/${offeringId}/prices`, {
        method: 'POST',
        headers: offeringHeaders(),
        body: JSON.stringify({
          amount: amountVal,
          currency: currentOfferingPrice(offering.prices)?.currency ?? offering.prices?.[0]?.currency ?? 'VND',
          pricingModel: newPriceModel,
          expectedVersion: offering.version,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.message || data.error || (isVi ? 'Cập nhật giá thất bại' : 'Failed to update price'))
      }

      setSuccessMessage(isVi ? 'Đã cập nhật bảng giá mới thành công' : 'New price saved successfully')
      setNewPriceAmount('')
      setIsAddingPrice(false)
      queryClient.invalidateQueries({ queryKey: ['offering-detail', offeringId] })
      queryClient.invalidateQueries({ queryKey: ['offerings'] })
      onSuccess()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isVi ? 'Có lỗi xảy ra khi cập nhật giá' : 'An error occurred while updating price'))
    } finally {
      setLoading(false)
    }
  }

  // Activate offering (POST /api/offerings/[id]/activate)
  const handleActivate = async () => {
    if (!offering) return
    setLoading(true)
    setError(null)

    try {
      const res = await fetch(`/api/offerings/${offeringId}/activate`, {
        method: 'POST',
        headers: offeringHeaders(),
        body: JSON.stringify({
          expectedVersion: offering.version,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.message || data.error || (isVi ? 'Kích hoạt thất bại' : 'Activation failed'))
      }

      setSuccessMessage(isVi ? 'Đã kích hoạt gói tập thành công' : 'Offering activated successfully')
      queryClient.invalidateQueries({ queryKey: ['offering-detail', offeringId] })
      queryClient.invalidateQueries({ queryKey: ['offerings'] })
      onSuccess()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isVi ? 'Có lỗi xảy ra khi kích hoạt' : 'An error occurred while activating'))
    } finally {
      setLoading(false)
    }
  }

  // Archive offering (DELETE /api/offerings/[id])
  const handleArchive = async () => {
    if (!offering) return
    if (!confirm(isVi ? 'Bạn có chắc chắn muốn tắt / lưu trữ gói tập này?' : 'Are you sure you want to archive this offering?')) return

    setLoading(true)
    setError(null)

    try {
      const res = await fetch(`/api/offerings/${offeringId}`, {
        method: 'DELETE',
        headers: offeringHeaders(),
        body: JSON.stringify({
          expectedVersion: offering.version,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.message || data.error || (isVi ? 'Tắt gói tập thất bại' : 'Failed to archive offering'))
      }

      setSuccessMessage(isVi ? 'Đã lưu trữ gói tập' : 'Offering archived')
      queryClient.invalidateQueries({ queryKey: ['offering-detail', offeringId] })
      queryClient.invalidateQueries({ queryKey: ['offerings'] })
      onSuccess()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isVi ? 'Có lỗi xảy ra khi lưu trữ' : 'An error occurred while archiving'))
    } finally {
      setLoading(false)
    }
  }

  const formatMoney = (val: number | string | null | undefined, currency: string) => {
    return formatCatalogMoney(val, currency, isVi ? 'vi' : 'en')
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(3px)',
        zIndex: 9000,
        display: 'flex',
        justifyContent: 'flex-end',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '560px',
          height: '100%',
          backgroundColor: '#FFFFFF',
          boxShadow: '-4px 0 25px rgba(0, 0, 0, 0.15)',
          display: 'flex',
          flexDirection: 'column',
          animation: 'slideLeft 0.25s ease-out',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 24px',
            borderBottom: '1px solid #E2E8F0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: '#F8FAFC',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                backgroundColor: '#EEF2FF',
                color: '#4F46E5',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Package size={20} weight="bold" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                {isVi ? 'Chỉnh sửa Gói tập / Dịch vụ' : 'Edit Offering'}
              </h2>
              <span style={{ fontSize: '12px', color: '#64748B', fontFamily: 'monospace' }}>
                ID: {offeringId}
              </span>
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
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Body Content */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '24px' }}>
          {isLoading || !offering ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '300px', gap: '12px' }}>
              <SpinnerGap size={32} className="animate-spin" style={{ color: '#4F46E5' }} />
              <span style={{ fontSize: '13.5px', color: '#64748B' }}>
                {isVi ? 'Đang tải thông tin gói tập...' : 'Loading offering details...'}
              </span>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {/* Feedback messages */}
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
                  }}
                >
                  <WarningCircle size={18} weight="bold" />
                  <span>{error}</span>
                </div>
              )}

              {successMessage && (
                <div
                  style={{
                    backgroundColor: '#F0FDF4',
                    border: '1px solid #BBF7D0',
                    color: '#166534',
                    padding: '12px 14px',
                    borderRadius: '10px',
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <CheckCircle size={18} weight="bold" />
                  <span>{successMessage}</span>
                </div>
              )}

              {/* Status Header Bar */}
              <div
                style={{
                  padding: '16px',
                  borderRadius: '12px',
                  backgroundColor: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <div style={{ fontSize: '12px', color: '#64748B', fontWeight: 600 }}>
                    {isVi ? 'Trạng thái hiện tại' : 'Current status'}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                    <span
                      style={{
                        padding: '4px 10px',
                        borderRadius: '999px',
                        fontSize: '12px',
                        fontWeight: 700,
                        backgroundColor:
                          offering.status === 'ACTIVE'
                            ? '#DCFCE7'
                            : offering.status === 'DRAFT'
                            ? '#FEF3C7'
                            : '#F1F5F9',
                        color:
                          offering.status === 'ACTIVE'
                            ? '#166534'
                            : offering.status === 'DRAFT'
                            ? '#92400E'
                            : '#64748B',
                      }}
                    >
                      {offering.status === 'ACTIVE'
                        ? (isVi ? 'Đang bán (Active)' : 'Active')
                        : offering.status === 'DRAFT'
                        ? (isVi ? 'Bản nháp (Draft)' : 'Draft')
                        : (isVi ? 'Đã lưu trữ / Tắt (Archived)' : 'Archived')}
                    </span>
                    <span style={{ fontSize: '12px', color: '#94A3B8' }}>v{offering.version}</span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  {offering.status === 'DRAFT' && (
                    <button
                      type="button"
                      onClick={handleActivate}
                      disabled={loading}
                      style={{
                        padding: '8px 14px',
                        borderRadius: '8px',
                        border: 'none',
                        backgroundColor: '#16A34A',
                        color: '#FFFFFF',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {isVi ? 'Kích hoạt bán' : 'Activate'}
                    </button>
                  )}

                  {offering.status === 'ACTIVE' && (
                    <button
                      type="button"
                      onClick={handleArchive}
                      disabled={loading}
                      style={{
                        padding: '8px 14px',
                        borderRadius: '8px',
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#FFFFFF',
                        color: '#DC2626',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {isVi ? 'Tắt / Lưu trữ' : 'Archive'}
                    </button>
                  )}
                </div>
              </div>

              {/* Form Metadata */}
              <form onSubmit={handleSaveInfo}>
                <h3 style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A', marginBottom: '12px', fontFamily: 'var(--font-manrope)' }}>
                  {isVi ? 'Thông tin cơ bản' : 'Basic information'}
                </h3>

                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                    {isVi ? 'Tên gói dịch vụ' : 'Offering name'} <span style={{ color: '#EF4444' }}>*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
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

                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                    {isVi ? 'Loại hình' : 'Type'}
                  </label>
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      backgroundColor: '#F8FAFC',
                      border: '1px solid #E2E8F0',
                      fontSize: '13px',
                      color: '#475569',
                      fontWeight: 600,
                    }}
                  >
                    {offering.type === 'MEMBERSHIP'
                      ? (isVi ? 'Gói Hội Viên (Membership)' : 'Membership')
                      : offering.type === 'CREDIT_PACK'
                      ? (isVi ? 'Gói Buổi Tập (Class Pack)' : 'Class Pack')
                      : offering.type === 'CLASS'
                      ? (isVi ? 'Lớp Lẻ / Buổi Lẻ' : 'Drop-in Class')
                      : offering.type === 'SERVICE'
                      ? (isVi ? 'Dịch Vụ Cá Nhân (1-on-1)' : 'Private 1-on-1 Service')
                      : offering.type}
                  </div>
                </div>

                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                    {isVi ? 'Mô tả' : 'Description'}
                  </label>
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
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

                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    padding: '9px 18px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: '#4F46E5',
                    color: '#FFFFFF',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: loading ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  {loading && <SpinnerGap size={16} className="animate-spin" />}
                  <span>{isVi ? 'Lưu thông tin' : 'Save changes'}</span>
                </button>
              </form>

              <hr style={{ borderTop: '1px solid #E2E8F0', borderBottom: 'none', borderLeft: 'none', borderRight: 'none', margin: '4px 0' }} />

              {/* Price Management Section */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <h3 style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A', margin: 0, fontFamily: 'var(--font-manrope)' }}>
                    {isVi ? 'Bảng giá niêm yết' : 'List pricing'}
                  </h3>
                  {!isAddingPrice && (
                    <button
                      type="button"
                      onClick={() => setIsAddingPrice(true)}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '6px',
                        border: '1px solid #C7D2FE',
                        backgroundColor: '#EEF2FF',
                        color: '#4F46E5',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <Plus size={14} weight="bold" />
                      <span>{isVi ? 'Cập nhật giá mới' : 'Set new price'}</span>
                    </button>
                  )}
                </div>

                {/* New Price Form */}
                {isAddingPrice && (
                  <form
                    onSubmit={handleAddPrice}
                    style={{
                      padding: '16px',
                      borderRadius: '10px',
                      backgroundColor: '#F8FAFC',
                      border: '1px solid #CBD5E1',
                      marginBottom: '16px',
                    }}
                  >
                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A', marginBottom: '10px' }}>
                      {isVi
                        ? 'Thiết lập mức giá mới (Tự động thay thế giá cũ):'
                        : 'Set a new price (automatically replaces the current price):'}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '10px', marginBottom: '12px' }}>
                      <div>
                        <label htmlFor="catalog-replacement-amount" style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>
                          {isVi ? 'Mức giá' : 'Amount'} ({currentOfferingPrice(offering.prices)?.currency ?? offering.prices?.[0]?.currency ?? 'VND'}) *
                        </label>
                        <input id="catalog-replacement-amount"
                          type="text"
                          inputMode="decimal"
                          maxLength={20}
                          required
                          value={newPriceAmount}
                          onChange={(e) => setNewPriceAmount(e.target.value)}
                          placeholder={isVi ? 'Ví dụ: 1500000' : 'e.g. 1500000'}
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            borderRadius: '6px',
                            border: '1px solid #CBD5E1',
                            fontSize: '13px',
                            color: '#0F172A',
                            outline: 'none',
                          }}
                        />
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>
                          {isVi ? 'Mô hình' : 'Model'}
                        </label>
                        <select
                          value={newPriceModel}
                          onChange={(e) => setNewPriceModel(e.target.value as 'FLAT_FEE' | 'PER_SESSION')}
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            borderRadius: '6px',
                            border: '1px solid #CBD5E1',
                            fontSize: '13px',
                            color: '#0F172A',
                            outline: 'none',
                            backgroundColor: '#FFFFFF',
                          }}
                        >
                          <option value="FLAT_FEE">{isVi ? 'Trọn gói' : 'Flat fee'}</option>
                          <option value="PER_SESSION">{isVi ? 'Theo buổi' : 'Per session'}</option>
                        </select>
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => setIsAddingPrice(false)}
                        style={{
                          padding: '7px 12px',
                          borderRadius: '6px',
                          border: '1px solid #CBD5E1',
                          backgroundColor: '#FFFFFF',
                          color: '#475569',
                          fontSize: '12.5px',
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
                          padding: '7px 14px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: '#4F46E5',
                          color: '#FFFFFF',
                          fontSize: '12.5px',
                          fontWeight: 600,
                          cursor: loading ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {isVi ? 'Lưu giá mới' : 'Save price'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Price History List */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {(!offering.prices || offering.prices.length === 0) ? (
                    <div style={{ padding: '16px', textAlign: 'center', backgroundColor: '#F8FAFC', borderRadius: '8px', fontSize: '13px', color: '#94A3B8' }}>
                      {isVi ? 'Chưa có giá niêm yết nào được thiết lập' : 'No list price has been configured yet'}
                    </div>
                  ) : (
                    offering.prices.map((p) => {
                      const isActive = currentOfferingPrice(offering.prices)?.id === p.id
                      const isScheduled = p.status === 'ACTIVE' && new Date(p.effectiveFrom) > new Date()
                      return (
                        <div
                          key={p.id}
                          style={{
                            padding: '12px 16px',
                            borderRadius: '8px',
                            border: '1px solid #E2E8F0',
                            backgroundColor: isActive ? '#F0FDF4' : '#FAFAFA',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                          }}
                        >
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ fontSize: '15px', fontWeight: 700, color: isActive ? '#15803D' : '#475569' }}>
                                {formatMoney(p.amount, p.currency)}
                              </span>
                              <span
                                style={{
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  backgroundColor: isActive ? '#DCFCE7' : '#F1F5F9',
                                  color: isActive ? '#166534' : '#64748B',
                                }}
                              >
                                {isActive
                                  ? (isVi ? 'ĐANG ÁP DỤNG' : 'ACTIVE')
                                  : isScheduled
                                  ? (isVi ? 'ĐÃ LÊN LỊCH' : 'SCHEDULED')
                                  : (isVi ? 'LỊCH SỬ / ĐÃ ĐÓNG' : 'ARCHIVED')}
                              </span>
                            </div>
                            <div style={{ fontSize: '12px', color: '#94A3B8', marginTop: '2px' }}>
                              {isVi ? 'Hiệu lực từ:' : 'Effective from:'}{' '}
                              {new Date(p.effectiveFrom).toLocaleDateString(isVi ? 'vi-VN' : 'en-US')}
                              {p.effectiveTo && ` → ${new Date(p.effectiveTo).toLocaleDateString(isVi ? 'vi-VN' : 'en-US')}`}
                            </div>
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
