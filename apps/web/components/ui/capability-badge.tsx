'use client'

import React from 'react'

export type CapabilityState = 'BETA' | 'CONFIG_REQUIRED' | 'PLANNED'

interface CapabilityBadgeProps {
  state: CapabilityState
  label?: string
  className?: string
}

export function CapabilityBadge({ state, label, className = '' }: CapabilityBadgeProps) {
  switch (state) {
    case 'BETA':
      return (
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-border)] ${className}`}
        >
          {label || 'Beta'}
        </span>
      )
    case 'CONFIG_REQUIRED':
      return (
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border)] ${className}`}
        >
          {label || 'Cần cấu hình'}
        </span>
      )
    case 'PLANNED':
      return (
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] ${className}`}
        >
          {label || 'Sắp ra mắt'}
        </span>
      )
    default:
      return null
  }
}
