'use client'

import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  X,
  UserPlus,
  MagnifyingGlass,
  CheckCircle,
  CreditCard,
  WarningCircle,
  SpinnerGap,
} from '@phosphor-icons/react'

interface WalkInModalProps {
  sessionId: string | null
  className: string
  isOpen: boolean
  onClose: () => void
  onSuccess?: () => void
}

interface StudentOption {
  id: string
  fullName: string
  phone?: string | null
  phoneNumber?: string | null
  email?: string | null
  student?: {
    id: string
  }
}

export function WalkInModal({
  sessionId,
  className,
  isOpen,
  onClose,
  onSuccess,
}: WalkInModalProps) {
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isEn = locale === 'en'

  const [searchTerm, setSearchTerm] = useState('')
  const [selectedStudent, setSelectedStudent] = useState<StudentOption | null>(null)
  const [notes, setNotes] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Query tìm kiếm khách hàng
  const { data: searchResults, isLoading: isSearching } = useQuery({
    queryKey: ['customer-search', searchTerm],
    queryFn: async () => {
      if (!searchTerm || searchTerm.length < 2) return []
      const res = await fetch(`/api/customers?search=${encodeURIComponent(searchTerm)}&pageSize=5`)
      if (!res.ok) throw new Error(isEn ? 'Failed to search customers' : 'Không thể tìm khách hàng')
      const json = await res.json()
      return (json.items || json.profiles || json.data || []) as StudentOption[]
    },
    enabled: searchTerm.length >= 2,
    staleTime: 1000 * 30,
  })

  // Mutation xác nhận Walk-in
  const walkInMutation = useMutation({
    mutationFn: async () => {
      if (!sessionId || !selectedStudent) {
        throw new Error(isEn ? 'Please select a customer' : 'Vui lòng chọn khách hàng')
      }

      const studentId =
        selectedStudent.student?.id ||
        (selectedStudent as any).studentRelationships?.[0]?.studentId ||
        selectedStudent.id
      const res = await fetch(`/api/classes/${sessionId}/roster/walk-in`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId,
          notes: notes.trim() || undefined,
        }),
      })

      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || (isEn ? 'Walk-in check-in failed' : 'Điểm danh khách vãng lai thất bại'))
      }
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roster', sessionId] })
      queryClient.invalidateQueries({ queryKey: ['schedule'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] })

      setSelectedStudent(null)
      setSearchTerm('')
      setNotes('')
      setErrorMessage(null)
      onSuccess?.()
      onClose()
    },
    onError: (err: Error) => {
      setErrorMessage(err.message)
    },
  })

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200 font-inter">
      <div
        className="w-full max-w-lg bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 text-[var(--text-primary)]"
        role="dialog"
        aria-modal="true"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-default)] bg-[var(--bg-surface-muted)]">
          <div className="flex items-center gap-2.5">
            <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)]">
              <UserPlus size={20} weight="bold" />
            </div>
            <div>
              <h3 className="font-bold text-[var(--text-primary)] text-base font-manrope">
                {isEn ? 'Quick Walk-in Attendance' : 'Điểm danh khách vãng lai'}
              </h3>
              <p className="text-xs text-[var(--text-muted)] line-clamp-1">{className}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5">
          {errorMessage && (
            <div className="flex items-start gap-2.5 p-3.5 text-xs rounded-xl bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] border border-[var(--state-danger-border,var(--state-danger-text))]/30">
              <WarningCircle size={18} className="shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Ô tìm kiếm học viên */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wider">
              {isEn ? 'Search Customer' : 'Tìm khách hàng'} <span className="text-[var(--state-danger-text)]">*</span>
            </label>
            <div className="relative">
              <MagnifyingGlass
                size={18}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value)
                  setSelectedStudent(null)
                  setErrorMessage(null)
                }}
                placeholder={isEn ? 'Enter customer name or phone number...' : 'Nhập tên hoặc số điện thoại khách hàng...'}
                className="w-full pl-10 pr-4 py-2.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-sm placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/30 focus:border-[var(--brand-primary)] text-[var(--text-primary)] transition-all"
                autoFocus
              />
              {isSearching && (
                <SpinnerGap
                  size={18}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 animate-spin text-[var(--brand-primary)]"
                />
              )}
            </div>

            {/* Danh sách kết quả tìm kiếm */}
            {!selectedStudent && searchResults && searchResults.length > 0 && (
              <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-elevated)] shadow-md divide-y divide-[var(--border-subtle)]">
                {searchResults.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      setSelectedStudent(st)
                      setSearchTerm(st.fullName)
                    }}
                    className="w-full flex items-center justify-between p-3 text-left hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center font-bold text-xs font-manrope">
                        {st.fullName.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <p className="text-sm font-medium text-[var(--text-primary)]">{st.fullName}</p>
                        <p className="text-xs text-[var(--text-muted)]">{st.phone ?? st.phoneNumber ?? (isEn ? 'No phone' : 'Chưa có SĐT')}</p>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-[var(--brand-text)]">{isEn ? 'Select' : 'Chọn'}</span>
                  </button>
                ))}
              </div>
            )}

            {!selectedStudent && searchTerm.length >= 2 && searchResults && searchResults.length === 0 && !isSearching && (
              <p className="text-xs text-[var(--text-muted)] italic px-1">
                {isEn ? 'No matching customers found.' : 'Không tìm thấy khách hàng khớp với từ khóa.'}
              </p>
            )}
          </div>

          {/* Học viên đã chọn */}
          {selectedStudent && (
            <div className="p-3.5 rounded-xl bg-[var(--brand-surface)] border border-[var(--border-subtle)] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center font-bold text-sm font-manrope">
                  {selectedStudent.fullName.charAt(0).toUpperCase()}
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-[var(--text-primary)]">{selectedStudent.fullName}</h4>
                  <p className="text-xs text-[var(--text-muted)]">
                    {isEn ? 'Phone:' : 'SĐT:'} {selectedStudent.phone ?? selectedStudent.phoneNumber ?? '—'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--state-success-text)] bg-[var(--state-success-bg)] px-2.5 py-1 rounded-full">
                <CheckCircle size={14} weight="bold" />
                <span>{isEn ? 'Selected' : 'Đã chọn'}</span>
              </div>
            </div>
          )}

          {/* Ghi chú thêm */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wider">
              {isEn ? 'Walk-in Note (Optional)' : 'Ghi chú (tùy chọn)'}
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={isEn ? 'e.g. Paid in cash at reception / Direct check-in...' : 'VD: Khách đóng tiền mặt tại quầy / Đăng ký trực tiếp...'}
              rows={2}
              className="w-full px-3.5 py-2.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-sm placeholder:text-[var(--text-muted)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/30 focus:border-[var(--brand-primary)] transition-all resize-none"
            />
          </div>

          <div className="p-3 rounded-xl bg-[var(--bg-surface-muted)] text-xs text-[var(--text-muted)] flex items-center gap-2">
            <CreditCard size={16} className="text-[var(--brand-text)] shrink-0" />
            <span>{isEn ? 'System will automatically deduct 1 eligible session credit and mark as ATTENDED.' : 'Hệ thống sẽ tự động trừ 1 lượt thẻ tập hợp lệ và điểm danh CÓ MẶT ngay.'}</span>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[var(--border-default)] bg-[var(--bg-surface-muted)]">
          <button
            type="button"
            onClick={onClose}
            disabled={walkInMutation.isPending}
            className="px-4 py-2 text-sm font-medium rounded-xl border border-[var(--border-default)] hover:bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            {isEn ? 'Cancel' : 'Hủy'}
          </button>
          <button
            type="button"
            onClick={() => walkInMutation.mutate()}
            disabled={!selectedStudent || walkInMutation.isPending}
            className="flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white shadow-md disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer font-inter"
          >
            {walkInMutation.isPending ? (
              <>
                <SpinnerGap size={16} className="animate-spin" />
                <span>{isEn ? 'Processing...' : 'Đang xử lý...'}</span>
              </>
            ) : (
              <>
                <UserPlus size={16} weight="bold" />
                <span>{isEn ? 'Confirm Walk-in' : 'Xác nhận điểm danh'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
