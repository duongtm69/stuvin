'use client'

import * as React from 'react'
import { WarningCircle, ArrowClockwise } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'

export { Skeleton, TableRowSkeleton, KPICardSkeleton } from '@/components/ui/skeleton'

// ============================================================
// EmptyState — Semantic empty state display
// ============================================================

export interface EmptyStateProps {
  icon?: React.ReactNode
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}

export function EmptyState({
  icon = '📭',
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={`text-center py-12 px-6 bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] flex flex-col items-center justify-center gap-3 font-inter ${className}`}
    >
      <div className="text-4xl leading-none">{icon}</div>
      <div className="font-bold text-base text-[var(--text-primary)] font-manrope">{title}</div>
      {description && (
        <p className="text-xs text-[var(--text-secondary)] max-w-sm leading-relaxed -mt-1">
          {description}
        </p>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

// ============================================================
// ErrorState — Semantic error state with optional retry
// ============================================================

export interface ErrorStateProps {
  title?: string
  message?: string
  onRetry?: () => void
  className?: string
}

export function ErrorState({
  title = 'Đã có lỗi xảy ra',
  message = 'Không thể tải dữ liệu. Vui lòng thử lại sau.',
  onRetry,
  className = '',
}: ErrorStateProps) {
  return (
    <div
      className={`p-6 rounded-2xl bg-[var(--state-danger-bg)] border border-[var(--state-danger-border,var(--state-danger-text))]/20 text-center flex flex-col items-center justify-center gap-3 font-inter ${className}`}
    >
      <WarningCircle size={32} weight="fill" className="text-[var(--state-danger-text)]" />
      <div className="font-bold text-sm text-[var(--state-danger-text)] font-manrope">{title}</div>
      <p className="text-xs text-[var(--state-danger-text)]/80 max-w-sm leading-relaxed -mt-1">
        {message}
      </p>
      {onRetry && (
        <Button
          variant="danger"
          size="sm"
          onClick={onRetry}
          icon={<ArrowClockwise size={14} />}
          className="mt-1"
        >
          Thử lại
        </Button>
      )}
    </div>
  )
}
