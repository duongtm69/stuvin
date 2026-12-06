'use client'

import React from 'react'
import { useLocale } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import {
  X,
  CreditCard,
  Snowflake,
  PlusMinus,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowsClockwise,
  SpinnerGap,
} from '@phosphor-icons/react'

interface FreezeRecord {
  id: string
  startDate: string
  endDate?: string | null
  resumedAt?: string | null
  status: 'PENDING' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED'
  freezeFee?: number | null
  reason?: string | null
  createdAt: string
}

interface LedgerEntry {
  id: string
  type: 'CREDIT_GRANTED' | 'CREDIT_CONSUMED' | 'CREDIT_RESTORED' | 'CREDIT_FORFEITED'
  amount: number
  balanceAfter: number
  sourceType: string
  sourceId: string
  createdAt: string
}

interface DetailedEntitlement {
  id: string
  customerId: string
  status: 'ACTIVE' | 'PAUSED' | 'EXPIRED' | 'CANCELLED' | 'REVOKED' | 'PENDING'
  validFrom?: string | null
  validUntil?: string | null
  initialCredits?: number | null
  remainingCredits?: number | null
  createdAt: string
  offering: {
    id: string
    name: string
    type: string
    description?: string | null
  }
  student: {
    id: string
    fullName: string
    avatarUrl?: string | null
    phone?: string | null
    email?: string | null
  }
  freezes: FreezeRecord[]
  ledgerEntries: LedgerEntry[]
}

interface EntitlementDetailSheetProps {
  entitlementId: string | null
  isOpen: boolean
  onClose: () => void
  onOpenFreeze: (entitlement: DetailedEntitlement) => void
  onOpenUnfreeze: (freezeId: string) => void
  onOpenAdjustCredits: (entitlement: DetailedEntitlement) => void
}

export function EntitlementDetailSheet({
  entitlementId,
  isOpen,
  onClose,
  onOpenFreeze,
  onOpenUnfreeze,
  onOpenAdjustCredits,
}: EntitlementDetailSheetProps) {
  const locale = useLocale()
  const isEn = locale === 'en'

  const { data: entitlement, isLoading } = useQuery<DetailedEntitlement>({
    queryKey: ['entitlement-detail', entitlementId],
    queryFn: async () => {
      if (!entitlementId) throw new Error('No entitlement ID')
      const res = await fetch(`/api/entitlements/${entitlementId}`)
      if (!res.ok) throw new Error(isEn ? 'Failed to load membership details' : 'Không thể tải chi tiết thẻ tập')
      const json = await res.json()
      return json.data
    },
    enabled: isOpen && !!entitlementId,
    staleTime: 10_000,
  })

  if (!isOpen || !entitlementId) return null

  const formatDate = (dStr?: string | null) => {
    if (!dStr) return '—'
    return new Date(dStr).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')
  }

  const formatDateTime = (dStr: string) => {
    const d = new Date(dStr)
    return `${d.toLocaleTimeString(isEn ? 'en-US' : 'vi-VN', { hour: '2-digit', minute: '2-digit' })} ${d.toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}`
  }

  const activeFreeze = entitlement?.freezes?.find((f) => f.status === 'ACTIVE')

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
        {/* Top Header */}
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
              <CreditCard size={20} weight="bold" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                {isEn ? 'Membership & Class Pack Details' : 'Chi tiết Thẻ tập & Gói hội viên'}
              </h2>
              <span style={{ fontSize: '12px', color: '#64748B', fontFamily: 'monospace' }}>
                ID: {entitlementId}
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
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '24px' }}>
          {isLoading || !entitlement ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '300px', gap: '12px' }}>
              <SpinnerGap size={32} className="animate-spin" style={{ color: '#4F46E5' }} />
              <span style={{ fontSize: '13.5px', color: '#64748B' }}>{isEn ? 'Loading details...' : 'Đang tải thông tin chi tiết...'}</span>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {/* Student & Status Card */}
              <div
                style={{
                  padding: '18px',
                  borderRadius: '12px',
                  backgroundColor: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '50%',
                      backgroundColor: '#4F46E5',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      fontSize: '16px',
                      fontFamily: 'var(--font-manrope)',
                    }}
                  >
                    {entitlement.student.fullName.charAt(0)}
                  </div>
                  <div>
                    <div style={{ fontSize: '15px', fontWeight: 700, color: '#0F172A' }}>
                      {entitlement.student.fullName}
                    </div>
                    <div style={{ fontSize: '12.5px', color: '#64748B' }}>
                      {entitlement.student.phone || entitlement.student.email || (isEn ? 'No contact information' : 'Chưa có thông tin liên hệ')}
                    </div>
                  </div>
                </div>

                {/* Status Badge */}
                <div>
                  <span
                    style={{
                      padding: '4px 10px',
                      borderRadius: '999px',
                      fontSize: '12px',
                      fontWeight: 700,
                      backgroundColor:
                        entitlement.status === 'ACTIVE'
                          ? '#DCFCE7'
                          : entitlement.status === 'PAUSED'
                          ? '#FEF3C7'
                          : '#F1F5F9',
                      color:
                        entitlement.status === 'ACTIVE'
                          ? '#166534'
                          : entitlement.status === 'PAUSED'
                          ? '#92400E'
                          : '#64748B',
                    }}
                  >
                    {entitlement.status === 'ACTIVE'
                      ? (isEn ? 'Active' : 'Đang hoạt động')
                      : entitlement.status === 'PAUSED'
                      ? (isEn ? 'Frozen' : 'Tạm dừng (Bảo lưu)')
                      : entitlement.status === 'EXPIRED'
                      ? (isEn ? 'Expired' : 'Đã hết hạn')
                      : entitlement.status}
                  </span>
                </div>
              </div>

              {/* Action Buttons Bar */}
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                {entitlement.status === 'ACTIVE' && (
                  <button
                    onClick={() => onOpenFreeze(entitlement)}
                    style={{
                      flex: 1,
                      padding: '9px 14px',
                      borderRadius: '8px',
                      border: '1px solid #BFDBFE',
                      backgroundColor: '#EFF6FF',
                      color: '#1D4ED8',
                      fontSize: '13px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                    }}
                  >
                    <Snowflake size={16} weight="bold" />
                    <span>{isEn ? 'Freeze Membership' : 'Bảo lưu thẻ'}</span>
                  </button>
                )}

                {entitlement.status === 'PAUSED' && activeFreeze && (
                  <button
                    onClick={() => onOpenUnfreeze(activeFreeze.id)}
                    style={{
                      flex: 1,
                      padding: '9px 14px',
                      borderRadius: '8px',
                      border: '1px solid #BBF7D0',
                      backgroundColor: '#F0FDF4',
                      color: '#15803D',
                      fontSize: '13px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                    }}
                  >
                    <ArrowsClockwise size={16} weight="bold" />
                    <span>{isEn ? 'Unfreeze Membership' : 'Mở lại thẻ (Hủy bảo lưu)'}</span>
                  </button>
                )}

                <button
                  onClick={() => onOpenAdjustCredits(entitlement)}
                  style={{
                    flex: 1,
                    padding: '9px 14px',
                    borderRadius: '8px',
                    border: '1px solid #DDD6FE',
                    backgroundColor: '#F5F3FF',
                    color: '#6D28D9',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <PlusMinus size={16} weight="bold" />
                  <span>{isEn ? 'Adjust Credits' : 'Điều chỉnh số buổi'}</span>
                </button>
              </div>

              {/* Section 1: General Info */}
              <div>
                <h3 style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A', marginBottom: '12px', fontFamily: 'var(--font-manrope)' }}>
                  {isEn ? 'Package Information' : 'Thông tin gói tập'}
                </h3>
                <div
                  style={{
                    border: '1px solid #E2E8F0',
                    borderRadius: '10px',
                    backgroundColor: '#FFFFFF',
                    overflow: 'hidden',
                  }}
                >
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', padding: '12px 16px', borderBottom: '1px solid #F1F5F9' }}>
                    <span style={{ fontSize: '13px', color: '#64748B' }}>{isEn ? 'Package Name' : 'Tên gói tập'}</span>
                    <span style={{ fontSize: '13px', fontWeight: 600, color: '#0F172A' }}>{entitlement.offering.name}</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', padding: '12px 16px', borderBottom: '1px solid #F1F5F9' }}>
                    <span style={{ fontSize: '13px', color: '#64748B' }}>{isEn ? 'Type' : 'Loại hình'}</span>
                    <span style={{ fontSize: '13px', fontWeight: 600, color: '#0F172A' }}>
                      {entitlement.offering.type === 'MEMBERSHIP' ? (isEn ? 'Membership' : 'Gói hội viên') : entitlement.offering.type === 'CREDIT_PACK' ? (isEn ? 'Class Pack' : 'Gói buổi') : entitlement.offering.type}
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', padding: '12px 16px', borderBottom: '1px solid #F1F5F9' }}>
                    <span style={{ fontSize: '13px', color: '#64748B' }}>{isEn ? 'Remaining Credits' : 'Số buổi còn lại'}</span>
                    <span style={{ fontSize: '13px', fontWeight: 700, color: '#4F46E5' }}>
                      {entitlement.remainingCredits === null ? (isEn ? 'Unlimited' : 'Không giới hạn') : `${entitlement.remainingCredits} ${isEn ? 'credits' : 'buổi'}`}
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', padding: '12px 16px', borderBottom: '1px solid #F1F5F9' }}>
                    <span style={{ fontSize: '13px', color: '#64748B' }}>{isEn ? 'Start Date' : 'Ngày bắt đầu'}</span>
                    <span style={{ fontSize: '13px', color: '#0F172A' }}>{formatDate(entitlement.validFrom || entitlement.createdAt)}</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', padding: '12px 16px' }}>
                    <span style={{ fontSize: '13px', color: '#64748B' }}>{isEn ? 'Expiry Date' : 'Ngày hết hạn'}</span>
                    <span style={{ fontSize: '13px', fontWeight: 600, color: '#0F172A' }}>{formatDate(entitlement.validUntil)}</span>
                  </div>
                </div>
              </div>

              {/* Section 2: Freeze History */}
              <div>
                <h3 style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A', marginBottom: '12px', fontFamily: 'var(--font-manrope)' }}>
                  {isEn ? `Freeze History (${entitlement.freezes?.length || 0})` : `Lịch sử bảo lưu (${entitlement.freezes?.length || 0})`}
                </h3>
                {(!entitlement.freezes || entitlement.freezes.length === 0) ? (
                  <div style={{ padding: '16px', textAlign: 'center', backgroundColor: '#F8FAFC', borderRadius: '10px', fontSize: '13px', color: '#94A3B8' }}>
                    {isEn ? 'No freeze history recorded for this membership' : 'Chưa có lịch sử bảo lưu cho thẻ này'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {entitlement.freezes.map((fr) => (
                      <div
                        key={fr.id}
                        style={{
                          padding: '12px 16px',
                          borderRadius: '10px',
                          border: '1px solid #E2E8F0',
                          backgroundColor: fr.status === 'ACTIVE' ? '#EFF6FF' : '#FFFFFF',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: '#0F172A' }}>
                            {formatDate(fr.startDate)} → {formatDate(fr.endDate)}
                          </div>
                          <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>
                            {isEn ? 'Reason:' : 'Lý do:'} {fr.reason || (isEn ? 'No note' : 'Không có ghi chú')}
                          </div>
                        </div>
                        <span
                          style={{
                            padding: '3px 8px',
                            borderRadius: '6px',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            backgroundColor: fr.status === 'ACTIVE' ? '#DBEAFE' : '#F1F5F9',
                            color: fr.status === 'ACTIVE' ? '#1D4ED8' : '#64748B',
                          }}
                        >
                          {fr.status === 'ACTIVE' ? (isEn ? 'Active Freeze' : 'Đang bảo lưu') : fr.status === 'COMPLETED' ? (isEn ? 'Completed' : 'Đã hoàn thành') : fr.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Section 3: Ledger History */}
              <div>
                <h3 style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A', marginBottom: '12px', fontFamily: 'var(--font-manrope)' }}>
                  {isEn ? `Credit Ledger Transactions (${entitlement.ledgerEntries?.length || 0})` : `Lịch sử giao dịch số buổi (${entitlement.ledgerEntries?.length || 0})`}
                </h3>
                {(!entitlement.ledgerEntries || entitlement.ledgerEntries.length === 0) ? (
                  <div style={{ padding: '16px', textAlign: 'center', backgroundColor: '#F8FAFC', borderRadius: '10px', fontSize: '13px', color: '#94A3B8' }}>
                    {isEn ? 'No credit transactions recorded' : 'Chưa có giao dịch tín dụng ghi nhận'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {entitlement.ledgerEntries.map((entry) => (
                      <div
                        key={entry.id}
                        style={{
                          padding: '10px 14px',
                          borderRadius: '8px',
                          border: '1px solid #F1F5F9',
                          backgroundColor: '#FAFAFA',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: '6px',
                              backgroundColor: entry.amount > 0 ? '#DCFCE7' : '#FEE2E2',
                              color: entry.amount > 0 ? '#16A34A' : '#DC2626',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {entry.amount > 0 ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                          </div>
                          <div>
                            <div style={{ fontSize: '13px', fontWeight: 600, color: '#0F172A' }}>
                              {entry.type === 'CREDIT_GRANTED'
                                ? (isEn ? 'Granted / Added' : 'Cấp buổi / Thêm buổi')
                                : entry.type === 'CREDIT_CONSUMED'
                                ? (isEn ? 'Attendance / Deducted' : 'Điểm danh / Trừ buổi')
                                : entry.type === 'CREDIT_RESTORED'
                                ? (isEn ? 'Refunded cancellation' : 'Hoàn trả buổi hủy')
                                : (isEn ? 'Adjustment' : 'Điều chỉnh')}
                            </div>
                            <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
                              {formatDateTime(entry.createdAt)} {entry.sourceId ? `• ${entry.sourceId}` : ''}
                            </div>
                          </div>
                        </div>

                        <div style={{ textAlign: 'right' }}>
                          <div
                            style={{
                              fontSize: '13.5px',
                              fontWeight: 700,
                              color: entry.amount > 0 ? '#16A34A' : '#DC2626',
                            }}
                          >
                            {entry.amount > 0 ? `+${entry.amount}` : entry.amount}
                          </div>
                          <div style={{ fontSize: '11px', color: '#64748B' }}>
                            {isEn ? 'Bal:' : 'Dư:'} {entry.balanceAfter}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
