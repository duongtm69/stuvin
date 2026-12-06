'use client'

import React from 'react'
import { useLocale } from 'next-intl'

export interface ResponsiveColumn<T> {
  key: string
  header: React.ReactNode
  renderCell: (item: T, index: number) => React.ReactNode
  align?: 'left' | 'center' | 'right'
  className?: string
  hideOnTablet?: boolean
  hideOnMobile?: boolean
}

export interface ResponsiveDataViewProps<T> {
  data: T[]
  keyExtractor: (item: T, index: number) => string
  columns: ResponsiveColumn<T>[]
  renderCard?: (item: T, index: number) => React.ReactNode
  emptyState?: React.ReactNode
  isLoading?: boolean
  loadingRowsCount?: number
  className?: string
}

export function ResponsiveDataView<T>({
  data,
  keyExtractor,
  columns,
  renderCard,
  emptyState,
  isLoading = false,
  loadingRowsCount = 5,
  className = '',
}: ResponsiveDataViewProps<T>) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  // Skeleton Loading State
  if (isLoading) {
    return (
      <div className={`w-full space-y-3 ${className}`}>
        {/* Desktop Skeleton */}
        <div className="hidden md:block overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
          <div className="border-b border-[var(--border-default)] bg-[var(--bg-surface-muted)] p-3.5">
            <div className="h-4 w-48 rounded-md bg-[var(--border-default)] animate-pulse" />
          </div>
          <div className="divide-y divide-[var(--border-subtle)] p-2">
            {Array.from({ length: loadingRowsCount }).map((_, i) => (
              <div key={i} className="flex items-center justify-between p-3.5">
                <div className="h-4 w-32 rounded-md bg-[var(--border-default)] animate-pulse" />
                <div className="h-4 w-24 rounded-md bg-[var(--border-default)] animate-pulse" />
                <div className="h-4 w-20 rounded-md bg-[var(--border-default)] animate-pulse" />
              </div>
            ))}
          </div>
        </div>

        {/* Mobile Skeleton Cards */}
        <div className="block md:hidden space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3 animate-pulse"
            >
              <div className="h-4 w-2/3 rounded-md bg-[var(--border-default)]" />
              <div className="h-3 w-1/2 rounded-md bg-[var(--border-default)]" />
              <div className="h-3 w-1/3 rounded-md bg-[var(--border-default)]" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  // Empty State
  if (data.length === 0) {
    return (
      <div className={`w-full rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center ${className}`}>
        {emptyState || (
          <div className="space-y-1.5 py-4">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {isVi ? 'Chưa có dữ liệu' : 'No data yet'}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {isVi
                ? 'Hiện chưa có bản ghi nào để hiển thị trong mục này.'
                : 'There are currently no records to display here.'}
            </p>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className={`w-full ${className}`}>
      {/* ── Desktop & Tablet View: Semantic Responsive Table ── */}
      <div className="hidden md:block w-full overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xs">
        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm font-inter">
            <thead>
              <tr className="border-b border-[var(--border-default)] bg-[var(--bg-surface-muted)] text-[12px] font-semibold text-[var(--text-secondary)]">
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={`px-4 py-3 ${
                      col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                    } ${col.hideOnTablet ? 'hidden lg:table-cell' : ''} ${col.className || ''}`}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
              {data.map((item, index) => (
                <tr
                  key={keyExtractor(item, index)}
                  className="transition-colors hover:bg-[var(--bg-surface-hover)]"
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-4 py-3.5 ${
                        col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                      } ${col.hideOnTablet ? 'hidden lg:table-cell' : ''} ${col.className || ''}`}
                    >
                      {col.renderCell(item, index)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Mobile View: High-Density Card Stack (0px Horizontal Overflow Guaranteed) ── */}
      <div className="block md:hidden space-y-3 w-full max-w-full">
        {data.map((item, index) => {
          const key = keyExtractor(item, index)

          if (renderCard) {
            return (
              <div key={key} className="w-full max-w-full overflow-hidden">
                {renderCard(item, index)}
              </div>
            )
          }

          // Fallback Default Card Render
          return (
            <div
              key={key}
              className="w-full max-w-full rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-xs space-y-2.5 font-inter text-sm"
            >
              {columns
                .filter((col) => !col.hideOnMobile)
                .map((col) => (
                  <div key={col.key} className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[var(--text-muted)] shrink-0">{col.header}</span>
                    <div className="font-medium text-[var(--text-primary)] text-right truncate">
                      {col.renderCell(item, index)}
                    </div>
                  </div>
                ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}
