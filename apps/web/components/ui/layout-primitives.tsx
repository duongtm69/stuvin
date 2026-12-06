'use client'

import * as React from 'react'

// ============================================================
// Layout Primitives — STUVIN Design System v3.0
// PageHeader, Toolbar, FilterBar
// ============================================================

// ------------------------------------------------------------
// 1. PageHeader
// ------------------------------------------------------------

export interface PageHeaderProps {
  title: React.ReactNode
  subtitle?: React.ReactNode
  badge?: React.ReactNode
  action?: React.ReactNode
  breadcrumbs?: React.ReactNode
  className?: string
}

export function PageHeader({
  title,
  subtitle,
  badge,
  action,
  breadcrumbs,
  className = '',
}: PageHeaderProps) {
  return (
    <div className={`space-y-2 mb-6 font-inter ${className}`}>
      {breadcrumbs && <div className="text-xs text-[var(--text-muted)] mb-1">{breadcrumbs}</div>}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-bold text-xl sm:text-2xl text-[var(--text-primary)] tracking-tight font-manrope">
              {title}
            </h1>
            {badge && <div>{badge}</div>}
          </div>
          {subtitle && (
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1">{subtitle}</p>
          )}
        </div>
        {action && <div className="flex items-center gap-2.5 flex-wrap shrink-0">{action}</div>}
      </div>
    </div>
  )
}

// ------------------------------------------------------------
// 2. Toolbar & FilterBar
// ------------------------------------------------------------

export interface ToolbarProps {
  children: React.ReactNode
  className?: string
}

export function Toolbar({ children, className = '' }: ToolbarProps) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs mb-4 font-inter ${className}`}
    >
      {children}
    </div>
  )
}

export const FilterBar = Toolbar
