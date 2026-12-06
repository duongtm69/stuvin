'use client'

import { useState } from 'react'
import { useLocale } from 'next-intl'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@stuvin/api-client'
import { Button } from '@/components/ui/button'

interface AddAllowanceModalProps {
  periodId: string
  onClose: () => void
}

export function AddAllowanceModal({ periodId, onClose }: AddAllowanceModalProps) {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [teacherId, setTeacherId] = useState('')
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const queryClient = useQueryClient()

  const addMutation = useMutation({
    mutationFn: (input: { teacherId: string; amount: string; reason: string }) => 
      apiClient.payroll.periods.addAllowance(periodId, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payroll', 'period', periodId] })
      onClose()
    }
  })

  return (
    <>
      <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.3)', zIndex: 101 }} onClick={onClose} />
      <div style={{
        position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
        backgroundColor: 'var(--color-surface)', borderRadius: 'var(--radius-modal)',
        padding: '24px', width: '400px', boxShadow: 'var(--shadow-modal)', zIndex: 102
      }}>
        <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '18px', fontWeight: 700, marginBottom: '16px', color: 'var(--color-text-primary)' }}>
          {isEn ? 'Add Allowance' : 'Thêm phụ cấp'}
        </h2>
        
        <div style={{ marginBottom: '16px' }}>
          <label style={{ display: 'block', fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '8px' }}>
            {isEn ? 'Teacher ID' : 'ID Giáo viên'}
          </label>
          <input
            value={teacherId}
            onChange={(e) => setTeacherId(e.target.value)}
            style={{
              width: '100%', height: '36px', padding: '0 12px',
              border: '1px solid var(--color-border)', borderRadius: 'var(--radius-input)',
              fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'var(--color-text-primary)', backgroundColor: 'var(--color-surface)'
            }}
          />
        </div>

        <div style={{ marginBottom: '16px' }}>
          <label style={{ display: 'block', fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '8px' }}>
            {isEn ? 'Amount (VND)' : 'Số tiền (VNĐ)'}
          </label>
          <input
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            style={{
              width: '100%', height: '36px', padding: '0 12px',
              border: '1px solid var(--color-border)', borderRadius: 'var(--radius-input)',
              fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'var(--color-text-primary)', backgroundColor: 'var(--color-surface)'
            }}
          />
        </div>

        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '8px' }}>
            {isEn ? 'Description' : 'Mô tả'}
          </label>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            style={{
              width: '100%', height: '36px', padding: '0 12px',
              border: '1px solid var(--color-border)', borderRadius: 'var(--radius-input)',
              fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'var(--color-text-primary)', backgroundColor: 'var(--color-surface)'
            }}
          />
        </div>

        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
          <Button variant="secondary" onClick={onClose}>{isEn ? 'Cancel' : 'Hủy'}</Button>
          <Button 
            variant="primary" 
            onClick={() => addMutation.mutate({ teacherId, amount, reason: description })} 
            disabled={!teacherId || !amount || !description || addMutation.isPending}
          >
            {addMutation.isPending ? (isEn ? 'Adding...' : 'Đang thêm...') : (isEn ? 'Add' : 'Thêm')}
          </Button>
        </div>
      </div>
    </>
  )
}
