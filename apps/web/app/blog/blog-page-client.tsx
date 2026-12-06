'use client'

import { useState } from 'react'
import { useLocale } from 'next-intl'
import { Plus, SpinnerGap } from '@phosphor-icons/react'
import { BlogCard, type BlogCardPost } from '@/components/blog/blog-card'
import { localizeCategoryName } from '@/lib/blog-localization'

interface Category {
  id: string
  name: string
  slug: string
}

interface BlogPageClientProps {
  initialPosts: BlogCardPost[]
  initialPagination: {
    page: number
    limit: number
    total: number
    totalPages: number
    hasMore: boolean
  }
  categories: Category[]
  initialCategorySlug?: string | null
  initialSearchQuery?: string
}

export function BlogPageClient({
  initialPosts,
  initialPagination,
  categories,
  initialCategorySlug = null,
  initialSearchQuery = '',
}: BlogPageClientProps) {
  const locale = useLocale()
  const isVi = locale === 'vi'

  const [posts, setPosts] = useState<BlogCardPost[]>(initialPosts)
  const [selectedCategory, setSelectedCategory] = useState<string | null>(initialCategorySlug)
  const [page, setPage] = useState<number>(initialPagination.page || 1)
  const [hasMore, setHasMore] = useState<boolean>(initialPagination.hasMore)
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false)
  const [isFiltering, setIsFiltering] = useState<boolean>(false)

  // Handle Category Filter Selection (in-place)
  const handleSelectCategory = async (slug: string | null) => {
    setSelectedCategory(slug)
    setIsFiltering(true)

    try {
      const params = new URLSearchParams()
      if (slug) params.set('category', slug)
      if (initialSearchQuery) params.set('search', initialSearchQuery)
      params.set('page', '1')
      params.set('limit', '9')

      const res = await fetch(`/api/blog/posts?${params.toString()}`)
      if (!res.ok) throw new Error('Failed to fetch posts')
      const data = await res.json()

      setPosts(data.posts || [])
      setPage(1)
      setHasMore(data.pagination?.hasMore ?? false)

      // Update URL silently without reload
      const newUrl = slug
        ? `/blog?category=${slug}${initialSearchQuery ? `&q=${initialSearchQuery}` : ''}`
        : `/blog${initialSearchQuery ? `?q=${initialSearchQuery}` : ''}`
      window.history.replaceState(null, '', newUrl)
    } catch (err) {
      console.error('Error filtering category:', err)
    } finally {
      setIsFiltering(false)
    }
  }

  // Handle Load More (in-place append, NO navigation)
  const handleLoadMore = async () => {
    if (isLoadingMore || !hasMore) return

    setIsLoadingMore(true)
    const nextPage = page + 1

    try {
      const params = new URLSearchParams()
      if (selectedCategory) params.set('category', selectedCategory)
      if (initialSearchQuery) params.set('search', initialSearchQuery)
      params.set('page', String(nextPage))
      params.set('limit', '9')

      const res = await fetch(`/api/blog/posts?${params.toString()}`)
      if (!res.ok) throw new Error('Failed to load more posts')
      const data = await res.json()

      const newPosts: BlogCardPost[] = data.posts || []
      setPosts((prev) => {
        // Deduplicate in case overlapping IDs
        const existingIds = new Set(prev.map((p) => p.id))
        const filteredNew = newPosts.filter((p) => !existingIds.has(p.id))
        return [...prev, ...filteredNew]
      })

      setPage(nextPage)
      setHasMore(data.pagination?.hasMore ?? false)
    } catch (err) {
      console.error('Error loading more posts:', err)
    } finally {
      setIsLoadingMore(false)
    }
  }

  // Filter and sort categories
  const cleanCategories = [...categories]
    .filter((c) => !c.name.includes('178893') && !c.name.includes('New Category'))

  return (
    <section className="pt-6 sm:pt-8 space-y-8 md:space-y-10">
      {/* Most Recent Header + Category Filter Pills */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-2">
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
          {/* "All" Pill */}
          {(() => {
            const isAllActive = selectedCategory === null
            return (
              <button
                type="button"
                onClick={() => handleSelectCategory(null)}
                style={{
                  fontFamily: 'var(--font-inter)',
                  backgroundColor: isAllActive ? '#2DD4BF' : '#FFFFFF',
                  color: isAllActive ? '#0F172A' : '#1E293B',
                  border: isAllActive ? '1px solid #2DD4BF' : '1px solid #E2E8F0',
                  fontWeight: isAllActive ? 700 : 600,
                  boxShadow: isAllActive ? '0 2px 10px rgba(45, 212, 191, 0.35)' : 'none',
                }}
                className={`px-4 py-2 rounded-full text-xs sm:text-sm whitespace-nowrap transition-all duration-150 cursor-pointer shadow-sm ${
                  isAllActive
                    ? 'hover:brightness-95'
                    : 'hover:border-[#CBD5E1] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                }`}
              >
                {isVi ? 'Tất cả' : 'All'}
              </button>
            )
          })()}

          {/* Individual Categories */}
          {cleanCategories.map((cat) => {
            const isActive = selectedCategory === cat.slug
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleSelectCategory(cat.slug)}
                style={{
                  fontFamily: 'var(--font-inter)',
                  backgroundColor: isActive ? '#2DD4BF' : '#FFFFFF',
                  color: isActive ? '#0F172A' : '#1E293B',
                  border: isActive ? '1px solid #2DD4BF' : '1px solid #E2E8F0',
                  fontWeight: isActive ? 700 : 600,
                  boxShadow: isActive ? '0 2px 10px rgba(45, 212, 191, 0.35)' : 'none',
                }}
                className={`px-4 py-2 rounded-full text-xs sm:text-sm whitespace-nowrap transition-all duration-150 cursor-pointer shadow-sm ${
                  isActive
                    ? 'hover:brightness-95'
                    : 'hover:border-[#CBD5E1] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                }`}
              >
                {localizeCategoryName(cat.slug, cat.name, isVi)}
              </button>
            )
          })}
        </div>
      </div>

      {/* Posts Grid Container */}
      {isFiltering ? (
        <div className="py-24 text-center flex flex-col items-center justify-center gap-3">
          <SpinnerGap className="w-8 h-8 animate-spin text-teal-600" />
          <span className="text-sm text-[#64748B] font-medium">
            {isVi ? 'Đang tải bài viết...' : 'Loading articles...'}
          </span>
        </div>
      ) : posts.length === 0 ? (
        <div
          style={{
            backgroundColor: '#F8FAFC',
            border: '1px solid #E2E8F0',
          }}
          className="text-center py-20 rounded-3xl"
        >
          <p className="text-lg font-semibold text-[#1E293B]">
            {isVi ? 'Không tìm thấy bài viết nào phù hợp.' : 'No articles found matching your criteria.'}
          </p>
          <p className="text-sm text-[#64748B] mt-1">
            {isVi
              ? 'Hãy thử chọn danh mục khác hoặc quay lại xem tất cả bài viết.'
              : 'Try selecting another category or return to view all articles.'}
          </p>
          <button
            type="button"
            onClick={() => handleSelectCategory(null)}
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-full text-sm font-semibold transition cursor-pointer"
          >
            {isVi ? 'Xem tất cả bài viết' : 'View all articles'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 sm:gap-10">
          {posts.map((post) => (
            <BlogCard key={post.id} post={post} />
          ))}
        </div>
      )}

      {/* Load More Button (in-place append, NO navigation) */}
      {hasMore && !isFiltering && (
        <div className="pt-10 flex justify-center items-center">
          <button
            type="button"
            onClick={handleLoadMore}
            disabled={isLoadingMore}
            style={{
              fontFamily: 'var(--font-inter)',
              backgroundColor: '#F1F5F9',
              color: '#1E293B',
              border: '1px solid #E2E8F0',
            }}
            className="inline-flex items-center gap-2 px-7 py-3 rounded-full hover:bg-[#E2E8F0] hover:text-[#0F172A] text-sm font-semibold transition-all duration-200 shadow-sm disabled:opacity-60 cursor-pointer"
          >
            {isLoadingMore ? (
              <>
                <SpinnerGap className="w-4 h-4 animate-spin text-teal-600" />
                <span>{isVi ? 'Đang tải thêm...' : 'Loading more...'}</span>
              </>
            ) : (
              <>
                <span>{isVi ? 'Xem thêm bài viết' : 'Load more'}</span>
                <Plus className="w-3.5 h-3.5" weight="bold" />
              </>
            )}
          </button>
        </div>
      )}
    </section>
  )
}
