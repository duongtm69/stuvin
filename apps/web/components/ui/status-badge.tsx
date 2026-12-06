'use client'

import * as React from 'react'
import { useLocale } from 'next-intl'

// ============================================================
// StatusBadge — maps domain status strings to semantic colors
// Per UI Constitution §3: Brand color ≠ status color
// ============================================================

export type BadgeVariant =
  // Student
  | 'ACTIVE' | 'INACTIVE' | 'GRADUATED' | 'SUSPENDED'
  // Teacher
  | 'ON_LEAVE'
  // Class / Session
  | 'SCHEDULED' | 'ONGOING' | 'COMPLETED' | 'CANCELLED'
  // Invoice
  | 'PENDING' | 'PAID' | 'REFUNDED'
  // Payroll
  | 'DRAFT' | 'PROCESSING' | 'PROCESSED' | 'CALCULATED' | 'APPROVED' | 'LOCKED'
  // Enrollment
  | 'WAITLISTED'
  // Generic
  | 'neutral' | 'info'

const BADGE_STYLES: Record<BadgeVariant, { bg: string; color: string; label?: string }> = {
  // ── Student statuses ──────────────────────────────────────
  ACTIVE:      { bg: 'var(--state-success-bg)', color: 'var(--state-success-text)' },
  INACTIVE:    { bg: 'var(--bg-surface-muted)', color: 'var(--text-secondary)' },
  GRADUATED:   { bg: 'var(--brand-surface)', color: 'var(--brand-text)' },
  SUSPENDED:   { bg: 'var(--state-warning-bg)', color: 'var(--state-warning-text)' },

  // ── Teacher statuses ─────────────────────────────────────
  ON_LEAVE:    { bg: 'var(--state-warning-bg)', color: 'var(--state-warning-text)' },

  // ── Class / session statuses ──────────────────────────────
  SCHEDULED:   { bg: 'var(--state-info-bg)', color: 'var(--state-info-text)' },
  ONGOING:     { bg: 'var(--brand-mint-100, #CCFBF1)', color: 'var(--brand-mint-600, #0D9488)' },
  COMPLETED:   { bg: 'var(--bg-surface-muted)', color: 'var(--text-secondary)' },
  CANCELLED:   { bg: 'var(--state-danger-bg)', color: 'var(--state-danger-text)' },

  // ── Invoice statuses ──────────────────────────────────────
  PENDING:     { bg: 'var(--state-warning-bg)', color: 'var(--state-warning-text)' },
  PAID:        { bg: 'var(--state-success-bg)', color: 'var(--state-success-text)' },
  REFUNDED:    { bg: 'var(--brand-surface)', color: 'var(--brand-text)' },

  // ── Payroll statuses ──────────────────────────────────────
  DRAFT:       { bg: 'var(--bg-surface-muted)', color: 'var(--text-secondary)' },
  PROCESSING:  { bg: 'var(--state-warning-bg)', color: 'var(--state-warning-text)' },
  PROCESSED:   { bg: 'var(--state-info-bg)', color: 'var(--state-info-text)' },
  CALCULATED:  { bg: 'var(--state-info-bg)', color: 'var(--state-info-text)' },
  APPROVED:    { bg: 'var(--state-success-bg)', color: 'var(--state-success-text)' },
  LOCKED:      { bg: 'var(--state-success-bg)', color: 'var(--state-success-text)' },

  // ── Enrollment ────────────────────────────────────────────
  WAITLISTED:  { bg: 'var(--state-warning-bg)', color: 'var(--state-warning-text)' },

  // ── Generic ───────────────────────────────────────────────
  neutral:     { bg: 'var(--bg-surface-muted)', color: 'var(--text-secondary)' },
  info:        { bg: 'var(--state-info-bg)', color: 'var(--state-info-text)' },
}

const STATUS_I18N: Record<string, { vi: string; en: string }> = {
  ACTIVE:      { vi: 'Hoạt động', en: 'Active' },
  INACTIVE:    { vi: 'Ngừng hoạt động', en: 'Inactive' },
  ARCHIVED:    { vi: 'Lưu trữ', en: 'Archived' },
  GRADUATED:   { vi: 'Đã tốt nghiệp', en: 'Graduated' },
  SUSPENDED:   { vi: 'Tạm ngừng', en: 'Suspended' },
  ON_LEAVE:    { vi: 'Nghỉ phép', en: 'On leave' },
  SCHEDULED:   { vi: 'Đã lên lịch', en: 'Scheduled' },
  ONGOING:     { vi: 'Đang diễn ra', en: 'Ongoing' },
  COMPLETED:   { vi: 'Hoàn thành', en: 'Completed' },
  CANCELLED:   { vi: 'Đã hủy', en: 'Cancelled' },
  PENDING:     { vi: 'Chờ thanh toán', en: 'Pending' },
  PAID:        { vi: 'Đã thanh toán', en: 'Paid' },
  REFUNDED:    { vi: 'Đã hoàn', en: 'Refunded' },
  DRAFT:       { vi: 'Bản nháp', en: 'Draft' },
  PROCESSING:  { vi: 'Đang tính', en: 'Processing' },
  PROCESSED:   { vi: 'Đã tính', en: 'Processed' },
  CALCULATED:  { vi: 'Đã tính', en: 'Calculated' },
  APPROVED:    { vi: 'Đã duyệt', en: 'Approved' },
  LOCKED:      { vi: 'Đã khóa', en: 'Locked' },
  WAITLISTED:  { vi: 'Danh sách chờ', en: 'Waitlisted' },
  CONFIRMED:   { vi: 'Đã xác nhận', en: 'Confirmed' },
  LEAD:        { vi: 'Tiềm năng', en: 'Lead' },
  PROSPECT:    { vi: 'Chưa mua', en: 'Prospect' },
}

interface StatusBadgeProps {
  status: BadgeVariant | string
  label?: string
  size?: 'sm' | 'md'
  locale?: string
}

export function StatusBadge({ status, label, size = 'md', locale: propLocale }: StatusBadgeProps) {
  let locale = propLocale
  try {
    const intlLocale = useLocale()
    if (!locale) locale = intlLocale
  } catch {
    if (!locale) locale = 'vi'
  }
  const isEn = locale === 'en'

  const variant = status as BadgeVariant
  const styles = BADGE_STYLES[variant] ?? { bg: 'var(--bg-surface-muted)', color: 'var(--text-muted)' }
  const i18nLabel = STATUS_I18N[variant] ? (isEn ? STATUS_I18N[variant].en : STATUS_I18N[variant].vi) : undefined
  const displayLabel = label ?? i18nLabel ?? BADGE_STYLES[variant]?.label ?? status

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        backgroundColor: styles.bg,
        color: styles.color,
        borderRadius: '999px',
        padding: size === 'sm' ? '1px 6px' : '2px 8px',
        fontSize: size === 'sm' ? '10px' : '11px',
        fontWeight: 500,
        fontFamily: 'var(--font-inter)',
        whiteSpace: 'nowrap',
        lineHeight: 1.5,
      }}
    >
      {displayLabel}
    </span>
  )
}

// ============================================================
// Badge — generic version for non-status uses
// ============================================================

type BadgeColor = 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'neutral'

interface BadgeProps {
  children: React.ReactNode
  color?: BadgeColor
  size?: 'sm' | 'md'
}

const BADGE_COLOR_STYLES: Record<BadgeColor, { bg: string; color: string }> = {
  primary: { bg: 'var(--brand-surface)', color: 'var(--brand-text)' },
  success: { bg: 'var(--state-success-bg)', color: 'var(--state-success-text)' },
  warning: { bg: 'var(--state-warning-bg)', color: 'var(--state-warning-text)' },
  danger:  { bg: 'var(--state-danger-bg)', color: 'var(--state-danger-text)' },
  info:    { bg: 'var(--state-info-bg)', color: 'var(--state-info-text)' },
  neutral: { bg: 'var(--bg-surface-muted)', color: 'var(--text-secondary)' },
}

export function Badge({ children, color = 'neutral', size = 'md' }: BadgeProps) {
  const styles = BADGE_COLOR_STYLES[color]
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        backgroundColor: styles.bg,
        color: styles.color,
        borderRadius: '999px',
        padding: size === 'sm' ? '1px 6px' : '2px 8px',
        fontSize: size === 'sm' ? '10px' : '11px',
        fontWeight: 500,
        fontFamily: 'var(--font-inter)',
        whiteSpace: 'nowrap',
        lineHeight: 1.5,
      }}
    >
      {children}
    </span>
  )
}
