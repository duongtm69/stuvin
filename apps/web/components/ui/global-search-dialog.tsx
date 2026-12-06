'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import {
  MagnifyingGlass,
  Users,
  ChalkboardTeacher,
  Calendar,
  Funnel,
  Receipt,
  X,
} from '@phosphor-icons/react'

export interface SearchResultItem {
  id: string
  type: 'customer' | 'teacher' | 'class' | 'lead' | 'invoice'
  title: string
  subtitle?: string
  url: string
}

const TYPE_ICONS: Record<SearchResultItem['type'], React.ReactNode> = {
  customer: <Users size={18} className="text-indigo-500" />,
  teacher: <ChalkboardTeacher size={18} className="text-emerald-500" />,
  class: <Calendar size={18} className="text-amber-500" />,
  lead: <Funnel size={18} className="text-purple-500" />,
  invoice: <Receipt size={18} className="text-rose-500" />,
}

const TYPE_LABELS: Record<SearchResultItem['type'], { vi: string; en: string }> = {
  customer: { vi: 'Khách hàng', en: 'Customer' },
  teacher: { vi: 'Giáo viên', en: 'Instructor' },
  class: { vi: 'Lớp học', en: 'Class' },
  lead: { vi: 'Khách hàng tiềm năng', en: 'Lead' },
  invoice: { vi: 'Hóa đơn & Thanh toán', en: 'Invoice & Billing' },
}

export function GlobalSearchDialog() {
  const router = useRouter()
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResultItem[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [selectedIndex, setSelectedIndex] = useState(0)

  // Listen for Cmd+K / Ctrl+K shortcut and custom event
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        setIsOpen((prev) => !prev)
      }
      if (e.key === 'Escape') {
        setIsOpen(false)
      }
    }
    const handleOpenEvent = () => setIsOpen(true)

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('open-global-search', handleOpenEvent)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('open-global-search', handleOpenEvent)
    }
  }, [])

  // Debounced search query
  useEffect(() => {
    if (!query.trim()) {
      setResults([])
      return
    }

    const timer = setTimeout(async () => {
      setIsLoading(true)
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&limit=15`)
        if (res.ok) {
          const json = await res.json()
          setResults(json.data || [])
          setSelectedIndex(0)
        }
      } catch (err) {
        console.error('Search error:', err)
      } finally {
        setIsLoading(false)
      }
    }, 250)

    return () => clearTimeout(timer)
  }, [query])

  const handleSelect = useCallback(
    (item: SearchResultItem) => {
      setIsOpen(false)
      setQuery('')
      router.push(item.url)
    },
    [router]
  )

  const handleNavigationKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex((prev) => (prev + 1 < results.length ? prev + 1 : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex((prev) => (prev - 1 >= 0 ? prev - 1 : results.length - 1))
    } else if (e.key === 'Enter' && results[selectedIndex]) {
      e.preventDefault()
      handleSelect(results[selectedIndex]!)
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-black/50 backdrop-blur-xs p-4">
      <div
        className="w-full max-w-2xl bg-white dark:bg-zinc-900 rounded-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden flex flex-col max-h-[80vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input */}
        <div className="flex items-center px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 gap-3">
          <MagnifyingGlass size={20} className="text-zinc-400" />
          <input
            type="text"
            className="flex-1 bg-transparent text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 text-base focus:outline-hidden"
            placeholder={
              isVi
                ? 'Tìm kiếm học viên, khách hàng, lớp học, giáo viên... (Cmd+K)'
                : 'Search students, customers, classes, instructors... (Cmd+K)'
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleNavigationKeyDown}
            autoFocus
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 p-1"
            >
              <X size={16} />
            </button>
          )}
          <kbd className="px-2 py-0.5 text-xs font-semibold text-zinc-500 bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-md">
            ESC
          </kbd>
        </div>

        {/* Results List */}
        <div className="flex-1 overflow-y-auto p-2">
          {isLoading && (
            <div className="p-8 text-center text-sm text-zinc-400">
              {isVi ? 'Đang tìm kiếm...' : 'Searching...'}
            </div>
          )}

          {!isLoading && query && results.length === 0 && (
            <div className="p-8 text-center text-sm text-zinc-400">
              {isVi
                ? `Không tìm thấy kết quả phù hợp với “${query}”`
                : `No matching results found for “${query}”`}
            </div>
          )}

          {!isLoading && !query && (
            <div className="p-8 text-center text-sm text-zinc-400">
              {isVi
                ? 'Nhập từ khóa để bắt đầu tìm kiếm nhanh toàn hệ thống'
                : 'Type a keyword to search across your studio'}
            </div>
          )}

          {!isLoading && results.length > 0 && (
            <div className="space-y-1">
              {results.map((item, idx) => (
                <div
                  key={`${item.type}-${item.id}`}
                  onClick={() => handleSelect(item)}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer transition-colors ${
                    idx === selectedIndex
                      ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-900 dark:text-indigo-100'
                      : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50 text-zinc-700 dark:text-zinc-300'
                  }`}
                >
                  <div className="p-2 bg-zinc-100 dark:bg-zinc-800 rounded-lg shrink-0">
                    {TYPE_ICONS[item.type]}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm truncate text-zinc-900 dark:text-zinc-100">
                        {item.title}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 bg-zinc-100 dark:bg-zinc-800 text-zinc-500 rounded-md shrink-0">
                        {isVi ? TYPE_LABELS[item.type].vi : TYPE_LABELS[item.type].en}
                      </span>
                    </div>
                    {item.subtitle && (
                      <p className="text-xs text-zinc-400 truncate mt-0.5">{item.subtitle}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2 bg-zinc-50 dark:bg-zinc-900/50 border-t border-zinc-100 dark:border-zinc-800 text-xs text-zinc-400 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <span>{isVi ? '↑↓ Di chuyển' : '↑↓ Navigate'}</span>
            <span>{isVi ? '↵ Mở kết quả' : '↵ Open'}</span>
            <span>{isVi ? 'ESC Đóng' : 'ESC Close'}</span>
          </div>
          <span>{isVi ? 'Tìm kiếm nhanh STUVIN' : 'STUVIN Global Search'}</span>
        </div>
      </div>
    </div>
  )
}
