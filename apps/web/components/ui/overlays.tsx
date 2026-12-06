'use client'

import * as React from 'react'
import { X } from '@phosphor-icons/react'

// ============================================================
// Overlays — STUVIN Design System v3.0
// Dialog, Drawer, Sheet, Dropdown, Popover, Tabs
// ============================================================

// ------------------------------------------------------------
// 1. Dialog (Modal)
// ------------------------------------------------------------

export interface DialogProps {
  isOpen: boolean
  onClose: () => void
  title?: React.ReactNode
  description?: React.ReactNode
  children: React.ReactNode
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl'
  showCloseButton?: boolean
}

export function Dialog({
  isOpen,
  onClose,
  title,
  description,
  children,
  maxWidth = 'md',
  showCloseButton = true,
}: DialogProps) {
  // Body scroll lock & Escape listener
  React.useEffect(() => {
    if (!isOpen) return
    const origOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.style.overflow = origOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  const maxWMap = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 font-inter">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
        onClick={onClose}
      />

      {/* Modal Surface */}
      <div
        className={`relative w-full ${maxWMap[maxWidth]} bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl shadow-2xl overflow-hidden z-10 animate-in zoom-in-95 duration-150`}
      >
        {(title || showCloseButton) && (
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-default)]">
            <div>
              {title && (
                <h3 className="font-bold text-base text-[var(--text-primary)] font-manrope">
                  {title}
                </h3>
              )}
              {description && (
                <p className="text-xs text-[var(--text-muted)] mt-0.5">{description}</p>
              )}
            </div>
            {showCloseButton && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close dialog"
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            )}
          </div>
        )}

        <div className="p-5 max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------
// 2. Sheet / Drawer (Side overlay)
// ------------------------------------------------------------

export interface SheetProps {
  isOpen: boolean
  onClose: () => void
  title?: React.ReactNode
  description?: React.ReactNode
  children: React.ReactNode
  side?: 'right' | 'left'
  width?: string
}

export function Sheet({
  isOpen,
  onClose,
  title,
  description,
  children,
  side = 'right',
  width = 'max-w-md w-full sm:w-[480px]',
}: SheetProps) {
  React.useEffect(() => {
    if (!isOpen) return
    const origOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.style.overflow = origOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  const sideAnim =
    side === 'right'
      ? 'right-0 slide-in-from-right border-l'
      : 'left-0 slide-in-from-left border-r'

  return (
    <div className="fixed inset-0 z-50 flex font-inter">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
        onClick={onClose}
      />

      {/* Drawer Surface */}
      <div
        className={`fixed inset-y-0 ${sideAnim} ${width} bg-[var(--bg-surface)] border-[var(--border-default)] shadow-2xl z-10 flex flex-col animate-in duration-200`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-default)]">
          <div>
            {title && (
              <h3 className="font-bold text-base text-[var(--text-primary)] font-manrope">
                {title}
              </h3>
            )}
            {description && (
              <p className="text-xs text-[var(--text-muted)] mt-0.5">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sheet"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  )
}

// Drawer alias
export const Drawer = Sheet

// ------------------------------------------------------------
// 3. Dropdown / Popover
// ------------------------------------------------------------

export interface PopoverProps {
  trigger: React.ReactNode
  content: React.ReactNode
  align?: 'left' | 'right' | 'center'
  className?: string
}

export function Popover({ trigger, content, align = 'right', className = '' }: PopoverProps) {
  const [isOpen, setIsOpen] = React.useState(false)
  const containerRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  const alignClass =
    align === 'left' ? 'left-0' : align === 'center' ? 'left-1/2 -translate-x-1/2' : 'right-0'

  return (
    <div ref={containerRef} className="relative inline-block text-left font-inter">
      <div onClick={() => setIsOpen(!isOpen)} className="cursor-pointer">
        {trigger}
      </div>

      {isOpen && (
        <div
          className={`absolute ${alignClass} top-full mt-1.5 z-40 min-w-[180px] bg-[var(--bg-surface-elevated)] border border-[var(--border-default)] rounded-xl shadow-xl p-1.5 animate-in fade-in zoom-in-95 duration-100 ${className}`}
        >
          {content}
        </div>
      )}
    </div>
  )
}

export const Dropdown = Popover

// ------------------------------------------------------------
// 4. Tabs
// ------------------------------------------------------------

export interface TabItem {
  id: string
  label: string
  icon?: React.ReactNode
  badge?: React.ReactNode
  disabled?: boolean
}

export interface TabsProps {
  items: TabItem[]
  activeTab: string
  onChange: (id: string) => void
  variant?: 'underline' | 'pills'
  className?: string
}

export function Tabs({
  items,
  activeTab,
  onChange,
  variant = 'underline',
  className = '',
}: TabsProps) {
  return (
    <div className={`flex items-center gap-1 font-inter overflow-x-auto ${className}`}>
      {variant === 'underline' ? (
        <div className="flex border-b border-[var(--border-default)] w-full gap-6">
          {items.map((tab) => {
            const isActive = tab.id === activeTab
            return (
              <button
                key={tab.id}
                type="button"
                disabled={tab.disabled}
                onClick={() => onChange(tab.id)}
                className={`flex items-center gap-2 pb-3 text-xs font-semibold border-b-2 transition-all whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isActive
                    ? 'border-[var(--brand-primary)] text-[var(--brand-text)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                }`}
              >
                {tab.icon && <span>{tab.icon}</span>}
                <span>{tab.label}</span>
                {tab.badge && <span className="ml-1">{tab.badge}</span>}
              </button>
            )
          })}
        </div>
      ) : (
        <div className="flex p-1 bg-[var(--bg-surface-muted)] rounded-xl border border-[var(--border-default)] gap-1">
          {items.map((tab) => {
            const isActive = tab.id === activeTab
            return (
              <button
                key={tab.id}
                type="button"
                disabled={tab.disabled}
                onClick={() => onChange(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isActive
                    ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.icon && <span>{tab.icon}</span>}
                <span>{tab.label}</span>
                {tab.badge && <span className="ml-1">{tab.badge}</span>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
