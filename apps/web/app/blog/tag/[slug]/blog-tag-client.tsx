'use client'

import { useState } from 'react'
import { useLocale } from 'next-intl'
import Link from 'next/link'
import { Plus, SpinnerGap } from '@phosphor-icons/react'
import { BlogCard, type BlogCardPost } from '@/components/blog/blog-card'

interface BlogTagClientProps {
  tagSlug: string
  initialPosts: BlogCardPost[]
  initialPagination: {
    page: number
    limit: number
    total: number
    totalPages: number
    hasMore: boolean
  }
}

export function BlogTagClient({
  tagSlug,
  initialPosts,
  initialPagination,
}: BlogTagClientProps) {
  const locale = useLocale()
  const isVi = locale === 'vi'

  const [posts, setPosts] = useState<BlogCardPost[]>(initialPosts)
  const [page, setPage] = useState<number>(initialPagination.page || 1)
  const [hasMore, setHasMore] = useState<boolean>(initialPagination.hasMore)
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false)

  // In-place append, NO navigation (identical to /blog)
  const handleLoadMore = async () => {
    if (isLoadingMore || !hasMore) return

    setIsLoadingMore(true)
    const nextPage = page + 1

    try {
      const params = new URLSearchParams()
      params.set('tag', tagSlug)
      params.set('page', String(nextPage))
      params.set('limit', String(initialPagination.limit || 9))

      const res = await fetch(`/api/blog/posts?${params.toString()}`)
      if (!res.ok) throw new Error('Failed to load more posts')
      const data = await res.json()

      const newPosts: BlogCardPost[] = data.posts || []
      setPosts((prev) => {
        // Deduplicate by post ID
        const existingIds = new Set(prev.map((p) => p.id))
        const filteredNew = newPosts.filter((p) => !existingIds.has(p.id))
        return [...prev, ...filteredNew]
      })

      setPage(nextPage)
      setHasMore(data.pagination?.hasMore ?? false)
    } catch (err) {
      console.error('Error loading more tag posts:', err)
    } finally {
      setIsLoadingMore(false)
    }
  }

  if (posts.length === 0) {
    return (
      <div
        style={{
          backgroundColor: '#F8FAFC',
          border: '1px solid #E2E8F0',
          borderRadius: '24px',
          padding: '60px 20px',
          textAlign: 'center',
        }}
      >
        <p style={{ fontSize: '18px', fontWeight: 700, color: '#1E293B', marginBottom: '8px' }}>
          {isVi ? 'Chưa có bài viết nào với thẻ này.' : 'No articles found with this tag yet.'}
        </p>
        <p style={{ fontSize: '14px', color: '#64748B', marginBottom: '20px' }}>
          {isVi
            ? 'Hãy khám phá các bài viết hữu ích khác trên blog STUVIN.'
            : 'Explore other insightful articles on STUVIN Blog.'}
        </p>
        <Link
          href="/blog"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '10px 24px',
            backgroundColor: '#0F172A',
            color: '#FFFFFF',
            borderRadius: '9999px',
            fontSize: '14px',
            fontWeight: 600,
            textDecoration: 'none',
          }}
        >
          {isVi ? 'Xem tất cả bài viết' : 'View all articles'}
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-10">
      {/* Posts Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 sm:gap-10">
        {posts.map((post) => (
          <BlogCard key={post.id} post={post} locale={locale} />
        ))}
      </div>

      {/* In-place Load More Button (matching /blog) */}
      {hasMore && (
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
    </div>
  )
}
