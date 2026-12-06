'use client'

import { useState } from 'react'
import { useLocale } from 'next-intl'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@stuvin/api-client'
import { Button } from '@/components/ui/button'

interface CreatePeriodModalProps {
  onClose: () => void
}

export function CreatePeriodModal({ onClose }: CreatePeriodModalProps) {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [period, setPeriod] = useState('')
  const queryClient = useQueryClient()

  const calculateMutation = useMutation({
    mutationFn: (input: { period: string }) => apiClient.payroll.periods.calculate(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payroll', 'periods'] })
      onClose()
    }
  })

  return (
    <>
      <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.3)', zIndex: 99 }} onClick={onClose} />
      <div style={{
        position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
        backgroundColor: 'var(--color-surface)', borderRadius: 'var(--radius-modal)',
        padding: '24px', width: '400px', boxShadow: 'var(--shadow-modal)', zIndex: 100
      }}>
        <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '18px', fontWeight: 700, marginBottom: '16px', color: 'var(--color-text-primary)' }}>
          {isEn ? 'Calculate New Period' : 'Tính lương kỳ mới'}
        </h2>
        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '8px' }}>
            {isEn ? 'Payroll Period (YYYY-MM)' : 'Kỳ lương (YYYY-MM)'}
          </label>
          <input
            type="month"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            style={{
              width: '100%', height: '36px', padding: '0 12px',
              border: '1px solid var(--color-border)', borderRadius: 'var(--radius-input)',
              fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'var(--color-text-primary)', backgroundColor: 'var(--color-surface)'
            }}
          />
        </div>
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
          <Button variant="secondary" onClick={onClose}>{isEn ? 'Cancel' : 'Hủy'}</Button>
          <Button variant="primary" onClick={() => calculateMutation.mutate({ period })} disabled={!period || calculateMutation.isPending}>
            {calculateMutation.isPending ? (isEn ? 'Calculating...' : 'Đang tính...') : (isEn ? 'Calculate' : 'Tính lương')}
          </Button>
        </div>
      </div>
    </>
  )
}
