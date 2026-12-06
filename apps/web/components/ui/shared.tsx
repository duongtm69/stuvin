'use client'

import * as React from 'react'
import { MagnifyingGlass } from '@phosphor-icons/react'

export { PageHeader, Toolbar, FilterBar } from '@/components/ui/layout-primitives'
export { EmptyState, ErrorState, Skeleton, TableRowSkeleton, KPICardSkeleton } from '@/components/ui/feedback'
export { Input, Select, Textarea, Checkbox, Radio, Switch } from '@/components/ui/form-controls'
export { Dialog, Drawer, Sheet, Dropdown, Popover, Tabs } from '@/components/ui/overlays'
export { DataTable, Pagination } from '@/components/ui/data-table'

// ============================================================
// SearchInput
// ============================================================

export interface SearchInputProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  width?: string | number
  className?: string
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Tìm kiếm...',
  width = '260px',
  className = '',
}: SearchInputProps) {
  return (
    <div style={{ position: 'relative', width }} className={`font-inter ${className}`}>
      <MagnifyingGlass
        size={15}
        className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full pl-8 pr-3 py-1.5 text-xs bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-xl placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/20 focus:border-[var(--brand-primary)] transition-all"
      />
    </div>
  )
}

// ============================================================
// SelectFilter
// ============================================================

export interface SelectFilterProps {
  value: string
  onChange: (value: string) => void
  options: { label: string; value: string }[]
  width?: string | number
  className?: string
}

export function SelectFilter({
  value,
  onChange,
  options,
  width = '160px',
  className = '',
}: SelectFilterProps) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={{ width }}
      className={`px-3 py-1.5 text-xs bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/20 focus:border-[var(--brand-primary)] transition-all cursor-pointer font-inter ${className}`}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  )
}

// ============================================================
// AvatarInitials — colored circle with initials
// ============================================================

export interface AvatarProps {
  name: string
  size?: number
}

const AVATAR_PALETTE = [
  { bg: 'var(--brand-surface)', text: 'var(--brand-text)' },
  { bg: 'var(--state-success-bg)', text: 'var(--state-success-text)' },
  { bg: 'var(--state-warning-bg)', text: 'var(--state-warning-text)' },
  { bg: 'var(--state-info-bg)', text: 'var(--state-info-text)' },
]

function getInitials(name: string): string {
  const safeName = (name ?? '').trim()
  if (!safeName) return '?'
  const parts = safeName.split(/\s+/)
  if (parts.length === 1) return (parts[0]?.slice(0, 2) ?? '').toUpperCase()
  return ((parts[0]?.[0] ?? '') + (parts[parts.length - 1]?.[0] ?? '')).toUpperCase()
}

export function AvatarInitials({ name, size = 28 }: AvatarProps) {
  const safeName = (name ?? '').trim()
  const idx = safeName ? safeName.charCodeAt(0) % AVATAR_PALETTE.length : 0
  const color = AVATAR_PALETTE[idx] ?? AVATAR_PALETTE[0]!
  const initials = getInitials(name)

  return (
    <div
      style={{
        width: size,
        height: size,
        backgroundColor: color.bg,
        color: color.text,
        fontSize: Math.max(9, size * 0.38) + 'px',
      }}
      className="rounded-full inline-flex items-center justify-center shrink-0 font-bold font-inter leading-none select-none"
    >
      {initials}
    </div>
  )
}

// ============================================================
// SpecialtyTagInput
// ============================================================

export interface SpecialtyTagInputProps {
  value?: string[] | undefined
  onChange: (tags: string[]) => void
  placeholder?: string
  id?: string
}

export function SpecialtyTagInput({
  value = [],
  onChange,
  placeholder = 'Ví dụ: Yoga, Pilates, Modern Dance',
  id,
}: SpecialtyTagInputProps) {
  const [inputValue, setInputValue] = React.useState('')

  const addTag = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed) return
    const exists = value.some((t) => t.toLowerCase() === trimmed.toLowerCase())
    if (!exists) {
      onChange([...value, trimmed])
    }
    setInputValue('')
  }

  const removeTag = (index: number) => {
    onChange(value.filter((_, i) => i !== index))
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      addTag(inputValue)
    } else if (e.key === 'Backspace' && !inputValue && value.length > 0) {
      removeTag(value.length - 1)
    }
  }

  const handleBlur = () => {
    if (inputValue.trim()) {
      addTag(inputValue)
    }
  }

  return (
    <div className="flex flex-col gap-1 font-inter">
      <div className="flex flex-wrap gap-1.5 items-center p-1.5 border border-[var(--border-default)] rounded-xl bg-[var(--bg-surface)] min-h-[38px]">
        {value.map((tag, i) => (
          <span
            key={`${tag}-${i}`}
            className="inline-flex items-center gap-1 px-2 py-0.5 bg-[var(--brand-surface)] text-[var(--brand-text)] rounded-lg text-xs font-medium"
          >
            {tag}
            <button
              type="button"
              onClick={() => removeTag(i)}
              className="text-[var(--brand-text)] hover:opacity-70 cursor-pointer text-xs"
            >
              ×
            </button>
          </span>
        ))}
        <input
          id={id}
          type="text"
          value={inputValue}
          onChange={(e) => {
            const val = e.target.value
            if (val.includes(',')) {
              const parts = val.split(',')
              parts.forEach((p) => addTag(p))
            } else {
              setInputValue(val)
            }
          }}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          placeholder={value.length === 0 ? placeholder : ''}
          className="border-none outline-none bg-transparent text-xs text-[var(--text-primary)] flex-1 min-w-[120px]"
        />
      </div>
      <span className="text-[11px] text-[var(--text-muted)]">
        Nhấn phím Enter hoặc phẩy (,) để thêm từng chuyên môn
      </span>
    </div>
  )
}

// ============================================================
// PermissionGate
// ============================================================

export interface PermissionGateProps {
  feature?: string
  message?: string
}

export function PermissionGate({
  feature,
  message = 'Bạn không có quyền truy cập vào mục này.',
}: PermissionGateProps) {
  return (
    <div className="p-8 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] text-center flex flex-col items-center justify-center gap-2.5 font-inter">
      <div className="text-3xl">🔒</div>
      <div className="font-bold text-base text-[var(--text-primary)] font-manrope">
        {feature ? `Quyền truy cập "${feature}" bị giới hạn` : 'Truy cập bị giới hạn'}
      </div>
      <p className="text-xs text-[var(--text-secondary)] max-w-sm">{message}</p>
    </div>
  )
}

// ── Legacy aliases for backward compatibility ──
export const LoadingSkeleton = ({ rows = 4 }: { rows?: number }) => (
  <div className="space-y-2.5">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="h-12 bg-[var(--bg-surface-muted)] rounded-xl animate-pulse" />
    ))}
  </div>
)
