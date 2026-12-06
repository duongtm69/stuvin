'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import { localizeCategoryName } from '@/lib/blog-localization'

interface Category {
  id: string
  name: string
  slug: string
}

interface BlogCategoriesFilterProps {
  categories: Category[]
  activeCategorySlug?: string | null | undefined
}

export function BlogCategoriesFilter({
  categories,
  activeCategorySlug,
}: BlogCategoriesFilterProps) {
  const locale = useLocale()
  const isVi = locale === 'vi'

  const searchParams = useSearchParams()
  const q = searchParams?.get('q')

  const buildCategoryUrl = (slug?: string) => {
    const params = new URLSearchParams()
    if (slug) params.set('category', slug)
    if (q) params.set('q', q)
    const queryString = params.toString()
    return `/blog${queryString ? `?${queryString}` : ''}`
  }

  const cleanCategories = [...categories].filter(
    (c) => !c.name.includes('178893') && !c.name.includes('New Category')
  )

  return (
    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-2">
      {/* Title */}
      <h2
        style={{
          fontFamily: 'var(--font-manrope)',
          fontSize: 'clamp(28px, 3.5vw, 44px)',
          fontWeight: 800,
          color: '#0F172A',
          letterSpacing: '-0.02em',
          lineHeight: 1.1,
          flexShrink: 0,
        }}
      >
        {isVi ? (
          <>
            Bài viết<br className="hidden lg:inline" /> mới nhất
          </>
        ) : (
          <>
            Most<br className="hidden lg:inline" /> recent
          </>
        )}
      </h2>

      {/* Categories Pills - Fully visible, wrapping cleanly without clipping */}
      <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 max-w-4xl">
        {/* All Pill */}
        {(() => {
          const isAllActive = !activeCategorySlug
          return (
            <Link
              href={buildCategoryUrl(undefined)}
              style={{
                fontFamily: 'var(--font-inter)',
                backgroundColor: isAllActive ? '#2DD4BF' : '#FFFFFF',
                color: isAllActive ? '#0F172A' : '#1E293B',
                border: isAllActive ? '1px solid #2DD4BF' : '1px solid #E2E8F0',
                fontWeight: isAllActive ? 700 : 600,
                boxShadow: isAllActive ? '0 2px 10px rgba(45, 212, 191, 0.35)' : 'none',
                textDecoration: 'none',
              }}
              className={`px-4 py-2 rounded-full text-xs sm:text-sm whitespace-nowrap transition-all duration-150 shadow-sm ${
                isAllActive
                  ? 'hover:brightness-95'
                  : 'hover:border-[#CBD5E1] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
              }`}
            >
              {isVi ? 'Tất cả' : 'All'}
            </Link>
          )
        })()}

        {/* Individual Categories */}
        {cleanCategories.map((cat) => {
          const isActive = activeCategorySlug === cat.slug
          return (
            <Link
              key={cat.id}
              href={buildCategoryUrl(cat.slug)}
              style={{
                fontFamily: 'var(--font-inter)',
                backgroundColor: isActive ? '#2DD4BF' : '#FFFFFF',
                color: isActive ? '#0F172A' : '#1E293B',
                border: isActive ? '1px solid #2DD4BF' : '1px solid #E2E8F0',
                fontWeight: isActive ? 700 : 600,
                boxShadow: isActive ? '0 2px 10px rgba(45, 212, 191, 0.35)' : 'none',
                textDecoration: 'none',
              }}
              className={`px-4 py-2 rounded-full text-xs sm:text-sm whitespace-nowrap transition-all duration-150 shadow-sm ${
                isActive
                  ? 'hover:brightness-95'
                  : 'hover:border-[#CBD5E1] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
              }`}
            >
              {localizeCategoryName(cat.slug, cat.name, isVi)}
            </Link>
          )
        })}
      </div>
    </div>
  )
}
