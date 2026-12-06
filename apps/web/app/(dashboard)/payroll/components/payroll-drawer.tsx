'use client'

import { useState } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@stuvin/api-client'
import { StatusBadge } from '@/components/ui/status-badge'
import { Button } from '@/components/ui/button'
import { AddAllowanceModal } from './add-allowance-modal'
import { formatMoney } from '@/lib/money'

interface PayrollDrawerProps {
  periodId: string | null
  onClose: () => void
}

type ExtendedPayrollPeriod = import('@stuvin/api-client').PayrollPeriod & {
  currency?: string
  lines?: Array<{
    teacherName?: string
    teacherId?: string
    baseSalary?: number
    ratePerSession?: number
    sessionCount?: number
    allowances?: Array<{ amount: number }>
    totalAmount?: number
  }>
}

export function PayrollDrawer({ periodId, onClose }: PayrollDrawerProps) {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [showAddAllowance, setShowAddAllowance] = useState(false)
  const queryClient = useQueryClient()

  const { data: periodData, isLoading } = useQuery({
    queryKey: ['payroll', 'period', periodId],
    queryFn: () => periodId ? apiClient.payroll.periods.get(periodId) : Promise.reject('No periodId'),
    enabled: !!periodId,
  })

  type PeriodPayload = { data?: ExtendedPayrollPeriod; id?: string } & Partial<ExtendedPayrollPeriod>
  const payload = periodData as PeriodPayload | undefined
  const period = payload?.data?.id ? payload.data : payload?.id ? (payload as ExtendedPayrollPeriod) : undefined

  const approveMutation = useMutation({
    mutationFn: () => apiClient.payroll.periods.approve(periodId!, `approve_${periodId}_${Date.now()}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payroll'] })
    }
  })

  if (!periodId) return null

  const handleApprove = () => {
    if (confirm(isEn ? 'Approve and lock this payroll period? It cannot be modified afterwards.' : 'Xác nhận duyệt và khóa kỳ lương này? Sau khi khóa sẽ không thể sửa đổi.')) {
      approveMutation.mutate()
    }
  }

  const formatPayrollMoney = (amount: number) => {
    return formatMoney(amount, period?.currency ?? 'VND')
  }

  return (
    <>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.3)', zIndex: 39 }} className="mobile-backdrop" />
      <style>{`@media (min-width: 768px) { .mobile-backdrop { display: none; } }`}</style>

      <aside
        style={{
          position: 'fixed', top: 0, right: 0, bottom: 0,
          width: '540px', maxWidth: '100vw',
          backgroundColor: 'var(--color-surface)',
          borderLeft: '1px solid var(--color-border)',
          boxShadow: 'var(--shadow-drawer)',
          zIndex: 40,
          display: 'flex', flexDirection: 'column',
          animation: 'slideInRight 200ms ease-out',
        }}
      >
        <style>{`
          @keyframes slideInRight {
            from { transform: translateX(100%); opacity: 0; }
            to   { transform: translateX(0);    opacity: 1; }
          }
        `}</style>

        {/* Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '16px 20px', borderBottom: '1px solid var(--color-border)', flexShrink: 0
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
              {isEn ? 'Payroll Period ' : 'Kỳ lương '}{period ? `${period.year}-${String(period.month).padStart(2, '0')}` : '...'}
            </span>
            {period && <StatusBadge status={period.status as import('@/components/ui/status-badge').BadgeVariant} />}
          </div>
          <button
            onClick={onClose}
            style={{
              width: '32px', height: '32px', borderRadius: '6px', border: 'none', backgroundColor: 'transparent',
              cursor: 'pointer', color: 'var(--color-text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '18px', lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>

        {period?.status === 'LOCKED' && (
          <div style={{ backgroundColor: 'var(--color-info-bg)', color: 'var(--color-info)', padding: '12px 20px', fontFamily: 'var(--font-inter)', fontSize: '13px' }}>
            {isEn ? '🔒 This period is approved and locked (Read-only).' : '🔒 Kỳ lương này đã duyệt & khóa. Dữ liệu chỉ đọc.'}
          </div>
        )}

        <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
          {isLoading ? (
            <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-muted)' }}>
              {isEn ? 'Loading...' : 'Đang tải...'}
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ backgroundColor: 'var(--color-surface-muted)' }}>
                  {(isEn
                    ? ['Instructor', 'Base Salary', 'Session Pay', 'Allowances', 'Total Pay']
                    : ['Giáo viên', 'Lương cơ bản', 'Lương buổi', 'Phụ cấp', 'Tổng lương']
                  ).map((col) => (
                    <th key={col} style={{
                      padding: '10px 12px', textAlign: 'left', fontFamily: 'var(--font-inter)', fontSize: '11px', fontWeight: 500,
                      color: 'var(--color-text-secondary)', textTransform: 'uppercase', borderBottom: '1px solid var(--color-border)', whiteSpace: 'nowrap'
                    }}>
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {period?.lines?.map((line: { teacherName?: string; teacherId?: string; baseSalary?: number; ratePerSession?: number; sessionCount?: number; allowances?: Array<{ amount: number }>; totalAmount?: number }, i: number) => (
                  <tr key={i} style={{ borderBottom: '1px solid var(--color-border)' }}>
                    <td style={{ padding: '12px', fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-primary)' }}>
                      {line.teacherName} <span style={{ color: 'var(--color-text-muted)' }}>({line.teacherId?.slice(0, 8)})</span>
                    </td>
                    <td style={{ padding: '12px', fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-primary)' }}>
                      {formatPayrollMoney(line.baseSalary || 0)}
                    </td>
                    <td style={{ padding: '12px', fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-primary)' }}>
                      {formatPayrollMoney((line.ratePerSession || 0) * (line.sessionCount || 0))}
                    </td>
                    <td style={{ padding: '12px', fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-primary)' }}>
                      {formatPayrollMoney(line.allowances?.reduce((sum: number, a: { amount: number }) => sum + Number(a.amount), 0) || 0)}
                    </td>
                    <td style={{ padding: '12px', fontFamily: 'var(--font-inter)', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                      {formatPayrollMoney(line.totalAmount || 0)}
                    </td>
                  </tr>
                ))}
                {period?.lines?.length === 0 && (
                  <tr><td colSpan={5} style={{ padding: '24px', textAlign: 'center', color: 'var(--color-text-muted)', fontFamily: 'var(--font-inter)', fontSize: '13px' }}>{isEn ? 'No lines found' : 'Chưa có dữ liệu'}</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer actions */}
        <div style={{
          padding: '16px 20px', borderTop: '1px solid var(--color-border)', display: 'flex', gap: '10px', flexShrink: 0, justifyContent: 'flex-end'
        }}>
          <Button variant="outlined" onClick={() => setShowAddAllowance(true)} disabled={period?.status === 'LOCKED'}>
            {isEn ? '+ Add Allowance' : '+ Thêm phụ cấp'}
          </Button>
          <Button variant="primary" onClick={handleApprove} disabled={period?.status === 'LOCKED' || period?.status === 'DRAFT' || approveMutation.isPending}>
            {approveMutation.isPending ? (isEn ? 'Processing...' : 'Đang xử lý...') : (isEn ? 'Approve & Lock' : 'Duyệt & Khóa kỳ lương')}
          </Button>
        </div>
      </aside>

      {showAddAllowance && periodId && (
        <AddAllowanceModal periodId={periodId} onClose={() => setShowAddAllowance(false)} />
      )}
    </>
  )
}
