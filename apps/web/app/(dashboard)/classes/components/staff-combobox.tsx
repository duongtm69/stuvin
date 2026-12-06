'use client'

import React, { useState, useRef, useEffect } from 'react'
import { useLocale } from 'next-intl'
import { CaretDown, X, MagnifyingGlass, Check, Plus } from '@phosphor-icons/react'

export interface StaffItem {
  id: string
  fullName: string
  email?: string | null
}

interface StaffComboboxProps {
  value: string
  onChange: (id: string) => void
  teachers: StaffItem[]
  placeholder?: string
  className?: string
  disabled?: boolean
}

export function StaffCombobox({
  value,
  onChange,
  teachers,
  placeholder,
  className = '',
  disabled = false,
}: StaffComboboxProps) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const resolvedPlaceholder = placeholder ?? (isVi ? 'Chọn nhân sự' : 'Select staff')
  const [isOpen, setIsOpen] = useState(false)
  const [search, setSearch] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const selectedTeacher = teachers.find((t) => t.id === value)

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      // Focus search input after popover opens
      setTimeout(() => searchInputRef.current?.focus(), 50)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen])

  const filteredTeachers = teachers.filter((t) => {
    if (!search.trim()) return true
    const q = search.toLowerCase()
    return (
      t.fullName?.toLowerCase().includes(q) ||
      (t.email && t.email.toLowerCase().includes(q))
    )
  })

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Box */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          if (!disabled) setIsOpen(!isOpen)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            if (!disabled) setIsOpen(!isOpen)
          }
        }}
        className={`flex items-center justify-between h-10 px-3 bg-[var(--bg-surface)] border rounded-lg text-sm transition-all cursor-pointer select-none ${
          isOpen
            ? 'border-[#6366f1] ring-2 ring-[#6366f1]/20'
            : 'border-[var(--border-strong)] hover:border-[var(--border-strong)]'
        } ${disabled ? 'opacity-50 cursor-not-allowed bg-[var(--bg-surface-muted)]' : ''}`}
      >
        <div className="flex-1 min-w-0 pr-1">
          {selectedTeacher ? (
            <span className="font-medium text-[var(--text-primary)] truncate block">
              {selectedTeacher.fullName}
            </span>
          ) : (
            <span className="text-[var(--text-muted)] truncate block">{resolvedPlaceholder}</span>
          )}
        </div>

        <div className="flex items-center shrink-0">
          {selectedTeacher && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onChange('')
                setSearch('')
              }}
              title={isVi ? 'Xóa lựa chọn' : 'Clear'}
              aria-label={isVi ? 'Xóa lựa chọn' : 'Clear'}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer mr-1"
            >
              <X size={13} weight="bold" />
            </button>
          )}

          {/* Divider */}
          <div className="w-[1px] h-4 bg-[var(--border-default)] mx-1.5" />

          {/* Caret */}
          <CaretDown
            size={14}
            weight="bold"
            className={`text-[var(--text-muted)] transition-transform duration-150 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </div>
      </div>

      {/* Dropdown Popover */}
      {isOpen && (
        <div className="absolute left-0 top-full mt-1 w-full min-w-[220px] bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-100">
          {/* Search Box */}
          <div className="p-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] flex items-center gap-2">
            <MagnifyingGlass size={15} className="text-[var(--text-muted)] shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isVi ? 'Tìm nhân sự theo tên hoặc email...' : 'Search staff by name or email...'}
              className="w-full text-xs bg-[var(--bg-surface)] rounded-md px-2 py-1 outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label={isVi ? 'Xóa tìm kiếm' : 'Clear search'}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {/* List */}
          <div className="max-h-60 overflow-y-auto p-1 divide-y divide-[var(--border-subtle)]">
            {filteredTeachers.length === 0 ? (
              <div className="p-3 text-center text-xs text-[var(--text-muted)]">
                {search
                  ? (isVi ? 'Không tìm thấy nhân sự phù hợp' : 'No staff matching search')
                  : (isVi ? 'Chưa có nhân sự nào' : 'No staff available')}
              </div>
            ) : (
              filteredTeachers.map((t) => {
                const isSelected = t.id === value
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      onChange(t.id)
                      setIsOpen(false)
                      setSearch('')
                    }}
                    className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--brand-surface)] text-[var(--brand-text)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{t.fullName}</div>
                      {t.email && (
                        <div className="text-[11px] text-[var(--text-muted)] truncate font-normal">
                          {t.email}
                        </div>
                      )}
                    </div>
                    {isSelected && (
                      <Check size={14} weight="bold" className="text-[var(--brand-text)] shrink-0" />
                    )}
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}

interface PayRateComboboxProps {
  value: string
  onChange: (rate: string) => void
  placeholder?: string
  className?: string
  options?: Array<{ id: string; label: string }>
}

function getDefaultPayRates(isVi: boolean) {
  return [
    { id: '200k', label: isVi ? '200k 1 buổi' : '200k / session' },
    { id: '300k', label: isVi ? '300k 1 buổi' : '300k / session' },
    { id: '500k', label: isVi ? '500k 1 buổi' : '500k / session' },
    { id: '800k', label: isVi ? '800k 1 buổi' : '800k / session' },
    { id: '1000k', label: isVi ? '1.000k 1 buổi' : '1,000k / session' },
  ]
}

export function PayRateCombobox({
  value,
  onChange,
  placeholder,
  className = '',
  options,
}: PayRateComboboxProps) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const resolvedPlaceholder = placeholder ?? (isVi ? 'Chọn mức thù lao' : 'Select a pay rate')
  const resolvedOptions = options ?? getDefaultPayRates(isVi)
  const [isOpen, setIsOpen] = useState(false)
  const [customValue, setCustomValue] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen])

  // Combine standard options + custom if value is not in options
  const allOptions = [...resolvedOptions]
  if (value && !allOptions.some((o) => o.label === value)) {
    allOptions.unshift({ id: 'current', label: value })
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Box */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => setIsOpen(!isOpen)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setIsOpen(!isOpen)
          }
        }}
        className={`flex items-center justify-between h-10 px-3 bg-[var(--bg-surface)] border rounded-lg text-sm transition-all cursor-pointer select-none ${
          isOpen
            ? 'border-[#6366f1] ring-2 ring-[#6366f1]/20'
            : 'border-[var(--border-strong)] hover:border-[var(--border-strong)]'
        }`}
      >
        <div className="flex-1 min-w-0 pr-1">
          {value ? (
            <span className="font-medium text-[var(--text-primary)] truncate block">{value}</span>
          ) : (
            <span className="text-[var(--text-muted)] truncate block">{resolvedPlaceholder}</span>
          )}
        </div>

        <div className="flex items-center shrink-0">
          {value && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onChange('')
              }}
              title={isVi ? 'Xóa lựa chọn' : 'Clear'}
              aria-label={isVi ? 'Xóa lựa chọn' : 'Clear'}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer mr-1"
            >
              <X size={13} weight="bold" />
            </button>
          )}

          {/* Divider */}
          <div className="w-[1px] h-4 bg-[var(--border-default)] mx-1.5" />

          {/* Caret */}
          <CaretDown
            size={14}
            weight="bold"
            className={`text-[var(--text-muted)] transition-transform duration-150 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </div>
      </div>

      {/* Popover */}
      {isOpen && (
        <div className="absolute left-0 top-full mt-1 w-full min-w-[200px] bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-100">
          <div className="max-h-56 overflow-y-auto p-1">
            {allOptions.map((opt) => {
              const isSelected = opt.label === value
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onChange(opt.label)
                    setIsOpen(false)
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--brand-surface)] text-[var(--brand-text)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && (
                    <Check size={14} weight="bold" className="text-[var(--brand-text)] shrink-0" />
                  )}
                </button>
              )
            })}
          </div>

          {/* Custom pay rate input */}
          <div className="p-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] flex items-center gap-1.5">
            <input
              type="text"
              value={customValue}
              onChange={(e) => setCustomValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (customValue.trim()) {
                    onChange(customValue.trim())
                    setCustomValue('')
                    setIsOpen(false)
                  }
                }
              }}
              placeholder={isVi ? 'Mức thù lao tùy chỉnh (vd: 600k 1 buổi)...' : 'Custom rate (e.g. 600k / session)...'}
              className="flex-1 text-xs px-2.5 py-1.5 bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-[var(--border-default)] rounded-lg outline-none focus:border-[#6366f1]"
            />
            <button
              type="button"
              aria-label={isVi ? 'Thêm mức thù lao tùy chỉnh' : 'Add custom pay rate'}
              onClick={() => {
                if (customValue.trim()) {
                  onChange(customValue.trim())
                  setCustomValue('')
                  setIsOpen(false)
                }
              }}
              className="p-1.5 bg-[#5850ec] text-white rounded-lg hover:bg-[#4338ca] cursor-pointer"
            >
              <Plus size={13} weight="bold" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
