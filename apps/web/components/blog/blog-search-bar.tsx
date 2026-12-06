'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import { MagnifyingGlass, SpinnerGap, CaretRight } from '@phosphor-icons/react'

interface SearchResultItem {
  id: string
  title: string
  slug: string
  category?: {
    name: string
    slug: string
  } | null
}

interface BlogSearchBarProps {
  initialQuery?: string | undefined
  onSelectQuery?: (query: string) => void
}

export function BlogSearchBar({ initialQuery = '', onSelectQuery }: BlogSearchBarProps) {
  const locale = useLocale()
  const isVi = locale === 'vi'

  const [query, setQuery] = useState(initialQuery)
  const [results, setResults] = useState<SearchResultItem[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const router = useRouter()
  const searchParams = useSearchParams()

  // Close dropdown on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Close dropdown on Escape
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Debounced search query
  useEffect(() => {
    const trimmed = query.trim()
    if (!trimmed) {
      setResults([])
      setIsLoading(false)
      return
    }

    setIsLoading(true)
    const timeoutId = setTimeout(async () => {
      try {
        const res = await fetch(`/api/blog/posts?search=${encodeURIComponent(trimmed)}&limit=8`)
        if (!res.ok) throw new Error('Search failed')
        const data = await res.json()
        setResults(data.posts || [])
        setIsOpen(true)
      } catch (err) {
        console.error('Error during search:', err)
        setResults([])
      } finally {
        setIsLoading(false)
      }
    }, 250)

    return () => clearTimeout(timeoutId)
  }, [query])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setIsOpen(false)
    if (onSelectQuery) {
      onSelectQuery(query.trim())
      return
    }
    const params = new URLSearchParams(searchParams?.toString() || '')
    if (query.trim()) {
      params.set('q', query.trim())
    } else {
      params.delete('q')
    }
    params.delete('page')
    router.push(`/blog?${params.toString()}`)
  }

  const handleSelectArticle = () => {
    setIsOpen(false)
  }

  return (
    <div ref={containerRef} className="w-full max-w-xl mx-auto relative">
      <form onSubmit={handleSubmit} className="relative">
        <div className="relative flex items-center">
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              if (e.target.value.trim().length > 0) {
                setIsOpen(true)
              }
            }}
            onFocus={() => {
              if (query.trim().length > 0 && results.length > 0) {
                setIsOpen(true)
              }
            }}
            placeholder={isVi ? 'Tìm kiếm bài viết trên blog...' : 'Search on the blog...'}
            style={{
              fontFamily: 'var(--font-inter)',
              backgroundColor: '#F1F5F9',
              color: '#0F172A',
              border: '1px solid #E2E8F0',
            }}
            className="w-full pl-6 pr-12 py-3.5 sm:py-4 rounded-full placeholder-[#94A3B8] focus:bg-white focus:border-[#CBD5E1] focus:ring-2 focus:ring-teal-500/20 focus:outline-none transition text-sm sm:text-base shadow-sm"
          />
          <button
            type="submit"
            aria-label={isVi ? 'Tìm kiếm' : 'Search'}
            className="absolute right-4 p-1.5 text-gray-400 hover:text-gray-700 transition"
          >
            {isLoading ? (
              <SpinnerGap className="w-4 h-4 animate-spin text-teal-600" />
            ) : (
              <MagnifyingGlass className="w-4 h-4" weight="bold" />
            )}
          </button>
        </div>
      </form>

      {/* Floating Instant Search Results Dropdown (as in reference image 2) */}
      {isOpen && query.trim().length > 0 && (
        <div
          style={{
            backgroundColor: '#F8FAFC',
            border: '1px solid #E2E8F0',
            borderRadius: '28px',
            boxShadow: '0 24px 48px -12px rgba(15, 23, 42, 0.18)',
            padding: '4px',
            overflow: 'hidden',
          }}
          className="absolute top-full mt-2 left-0 right-0 z-50 transition-all duration-200"
        >
          <div
            style={{
              maxHeight: '380px',
              overflowY: 'auto',
              borderRadius: '24px',
              scrollbarWidth: 'thin',
              scrollbarColor: '#CBD5E1 transparent',
            }}
            className="divide-y divide-[#E2E8F0]"
          >
            {isLoading && results.length === 0 ? (
              <div className="px-6 py-6 text-center text-sm text-[#64748B] flex items-center justify-center gap-2">
                <SpinnerGap className="w-4 h-4 animate-spin text-teal-600" />
                <span>{isVi ? 'Đang tìm kiếm...' : 'Searching...'}</span>
              </div>
            ) : results.length === 0 ? (
              <div className="px-6 py-6 text-center text-sm text-[#64748B]">
                {isVi
                  ? `Không tìm thấy bài viết nào phù hợp với "${query}"`
                  : `No articles found matching "${query}"`}
              </div>
            ) : (
              results.map((post) => (
                <Link
                  key={post.id}
                  href={`/blog/${post.slug}`}
                  onClick={handleSelectArticle}
                  className="group flex items-center justify-between px-6 py-4 hover:bg-white transition-colors text-left"
                >
                  <div className="pr-4">
                    <p
                      style={{ fontFamily: 'var(--font-inter)' }}
                      className="text-sm sm:text-[14.5px] font-medium text-[#1E293B] group-hover:text-teal-700 transition-colors line-clamp-1"
                    >
                      {post.title}
                    </p>
                  </div>
                  <CaretRight
                    className="w-4 h-4 text-[#94A3B8] group-hover:text-[#0F172A] transition-transform duration-150 group-hover:translate-x-0.5 flex-shrink-0"
                    weight="bold"
                  />
                </Link>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
