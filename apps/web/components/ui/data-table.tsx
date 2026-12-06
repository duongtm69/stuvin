'use client'

import * as React from 'react'
import { useLocale } from 'next-intl'
import { CaretLeft, CaretRight, CaretUp, CaretDown } from '@phosphor-icons/react'

// ============================================================
// Data Table & Pagination — STUVIN Design System v3.0
// Responsive, semantic tokenized data table and pagination
// ============================================================

export interface ColumnDef<T> {
  id: string
  header: React.ReactNode
  accessorKey?: keyof T
  cell?: (row: T) => React.ReactNode
  sortable?: boolean
  width?: string
  align?: 'left' | 'center' | 'right'
}

export interface DataTableProps<T> {
  data: T[]
  columns: ColumnDef<T>[]
  keyExtractor: (item: T) => string
  isLoading?: boolean
  emptyMessage?: string
  onRowClick?: (item: T) => void
  sortColumn?: string
  sortDirection?: 'asc' | 'desc'
  onSort?: (columnId: string) => void
  className?: string
}

export function DataTable<T>({
  data,
  columns,
  keyExtractor,
  isLoading = false,
  emptyMessage,
  onRowClick,
  sortColumn,
  sortDirection = 'asc',
  onSort,
  className = '',
}: DataTableProps<T>) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const resolvedEmptyMessage = emptyMessage ?? (isVi ? 'Không có dữ liệu hiển thị.' : 'No data available.')
  return (
    <div
      className={`w-full overflow-x-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] font-inter shadow-xs ${className}`}
    >
      <table className="w-full text-left border-collapse text-xs">
        {/* Table Header */}
        <thead>
          <tr className="border-b border-[var(--border-default)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)] font-semibold uppercase tracking-wider">
            {columns.map((col) => {
              const isSorted = sortColumn === col.id
              const alignClass =
                col.align === 'center'
                  ? 'text-center'
                  : col.align === 'right'
                  ? 'text-right'
                  : 'text-left'

              return (
                <th
                  key={col.id}
                  style={{ width: col.width }}
                  onClick={() => col.sortable && onSort?.(col.id)}
                  className={`px-4 py-3.5 select-none ${alignClass} ${
                    col.sortable ? 'cursor-pointer hover:text-[var(--text-primary)]' : ''
                  }`}
                >
                  <div
                    className={`inline-flex items-center gap-1 ${
                      col.align === 'center'
                        ? 'justify-center'
                        : col.align === 'right'
                        ? 'justify-end'
                        : 'justify-start'
                    }`}
                  >
                    <span>{col.header}</span>
                    {col.sortable && (
                      <span className="text-[var(--text-muted)]">
                        {isSorted && sortDirection === 'asc' ? (
                          <CaretUp size={12} weight="bold" className="text-[var(--brand-primary)]" />
                        ) : isSorted && sortDirection === 'desc' ? (
                          <CaretDown size={12} weight="bold" className="text-[var(--brand-primary)]" />
                        ) : (
                          <CaretDown size={12} className="opacity-30" />
                        )}
                      </span>
                    )}
                  </div>
                </th>
              )
            })}
          </tr>
        </thead>

        {/* Table Body */}
        <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
          {isLoading ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-12 text-center text-[var(--text-muted)]">
                <div className="flex flex-col items-center justify-center gap-2">
                  <div className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--brand-primary)] border-t-transparent" />
                  <span>{isVi ? 'Đang tải dữ liệu...' : 'Loading data...'}</span>
                </div>
              </td>
            </tr>
          ) : data.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-12 text-center text-[var(--text-muted)]">
                {resolvedEmptyMessage}
              </td>
            </tr>
          ) : (
            data.map((item) => {
              const rowKey = keyExtractor(item)
              return (
                <tr
                  key={rowKey}
                  onClick={() => onRowClick?.(item)}
                  className={`transition-colors ${
                    onRowClick
                      ? 'cursor-pointer hover:bg-[var(--bg-surface-hover)]'
                      : 'hover:bg-[var(--bg-surface-hover)]/50'
                  }`}
                >
                  {columns.map((col) => {
                    const alignClass =
                      col.align === 'center'
                        ? 'text-center'
                        : col.align === 'right'
                        ? 'text-right'
                        : 'text-left'

                    return (
                      <td key={col.id} className={`px-4 py-3.5 align-middle ${alignClass}`}>
                        {col.cell
                          ? col.cell(item)
                          : col.accessorKey
                          ? String(item[col.accessorKey] ?? '')
                          : null}
                      </td>
                    )
                  })}
                </tr>
              )
            })
          )}
        </tbody>
      </table>
    </div>
  )
}

// ------------------------------------------------------------
// Pagination
// ------------------------------------------------------------

export interface PaginationProps {
  currentPage: number
  totalPages: number
  totalItems?: number
  pageSize?: number
  onPageChange: (page: number) => void
  onPageSizeChange?: (size: number) => void
  pageSizeOptions?: number[]
}

export function Pagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize = 10,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
}: PaginationProps) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  if (totalPages <= 1 && (!totalItems || totalItems <= pageSize)) return null

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-2 py-3 font-inter text-xs text-[var(--text-muted)]">
      {/* Item info */}
      <div>
        {totalItems !== undefined ? (
          <span>
            {isVi ? 'Hiển thị' : 'Showing'}{' '}
            <span className="font-semibold text-[var(--text-primary)]">{totalItems > 0 ? (currentPage - 1) * pageSize + 1 : 0}</span> -{' '}
            <span className="font-semibold text-[var(--text-primary)]">{Math.min(currentPage * pageSize, totalItems)}</span>{' '}
            {isVi ? 'trong tổng số' : 'of'}{' '}
            <span className="font-semibold text-[var(--text-primary)]">{totalItems}</span>{' '}
            {isVi ? 'mục' : 'items'}
          </span>
        ) : (
          <span>
            {isVi ? 'Trang' : 'Page'}{' '}
            <span className="font-semibold text-[var(--text-primary)]">{currentPage}</span> /{' '}
            <span className="font-semibold text-[var(--text-primary)]">{totalPages}</span>
          </span>
        )}
      </div>

      {/* Controls */}
      <div className="flex items-center gap-2">
        {onPageSizeChange && (
          <div className="flex items-center gap-1.5 mr-2">
            <span>{isVi ? 'Mỗi trang:' : 'Per page:'}</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              aria-label={isVi ? 'Chọn số mục mỗi trang' : 'Select items per page'}
              className="px-2 py-1 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-lg text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)]"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        )}

        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          disabled={currentPage <= 1}
          aria-label={isVi ? 'Trang trước' : 'Previous page'}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          <CaretLeft size={14} />
        </button>

        <span className="px-2 font-medium text-[var(--text-primary)]">
          {currentPage} / {Math.max(1, totalPages)}
        </span>

        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
          disabled={currentPage >= totalPages}
          aria-label={isVi ? 'Trang tiếp' : 'Next page'}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          <CaretRight size={14} />
        </button>
      </div>
    </div>
  )
}
