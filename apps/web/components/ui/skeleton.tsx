'use client'

import * as React from 'react'

// ============================================================
// Skeleton — Shimmer loading states (STUVIN Design System v3.0)
// Uses dynamic semantic CSS variables for dark/light mode shimmer
// ============================================================

export interface SkeletonProps {
  width?: string | number
  height?: string | number
  borderRadius?: string | number
  className?: string
  style?: React.CSSProperties
}

export function Skeleton({
  width = '100%',
  height = '16px',
  borderRadius = '8px',
  className = '',
  style,
}: SkeletonProps) {
  return (
    <div
      className={`animate-pulse bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] ${className}`}
      style={{
        width,
        height,
        borderRadius,
        ...style,
      }}
    />
  )
}

// ── Table row skeleton ──────────────────────────────────────

export function TableRowSkeleton({ columns = 6 }: { columns?: number }) {
  return (
    <tr className="border-b border-[var(--border-subtle)]">
      {Array.from({ length: columns }).map((_, i) => (
        <td key={i} className="px-4 py-3.5">
          <Skeleton height="14px" width={i === 0 ? '140px' : i === columns - 1 ? '60px' : '80px'} />
        </td>
      ))}
    </tr>
  )
}

// ── KPI card skeleton ────────────────────────────────────────

export function KPICardSkeleton() {
  return (
    <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs">
      <div className="flex gap-3.5 items-start">
        <Skeleton width="40px" height="40px" borderRadius="12px" />
        <div className="flex-1 space-y-2">
          <Skeleton width="80px" height="12px" />
          <Skeleton width="60px" height="24px" borderRadius="6px" />
          <Skeleton width="100px" height="11px" />
        </div>
      </div>
    </div>
  )
}
