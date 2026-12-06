'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'

interface FeedItem {
  id: string
  title: string
  body: string
  bodyFormat: string
  publishedAt: string
  revisionNumber: number
  commentCount: number
  reactionCount: number
  myReaction: string | null
  audiences: Array<{ audienceType: string; tierName?: string }>
}

export default function MemberCommunityFeedPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [items, setItems] = useState<FeedItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    fetchFeed()
  }, [])

  async function fetchFeed() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/portal/community/feed')
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isVi ? 'Không thể tải bảng tin cộng đồng' : 'Failed to load member feed'))
      if (json.data) {
        setItems(json.data.items || [])
        setNextCursor(json.data.nextCursor)
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  async function loadMore() {
    if (!nextCursor || loadingMore) return
    setLoadingMore(true)
    try {
      const res = await fetch(`/api/portal/community/feed?cursor=${encodeURIComponent(nextCursor)}`)
      const json = await res.json()
      if (json.data) {
        setItems((prev) => [...prev, ...(json.data.items || [])])
        setNextCursor(json.data.nextCursor)
      }
    } catch (err) {
      console.error(err)
    } finally {
      setLoadingMore(false)
    }
  }

  async function handleToggleReaction(postId: string, currentReaction: string | null, newType: string) {
    const targetType = currentReaction === newType ? null : newType
    try {
      const res = await fetch(`/api/portal/community/${postId}/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: targetType }),
      })
      const json = await res.json()
      if (res.ok) {
        setItems((prev) =>
          prev.map((item) => {
            if (item.id === postId) {
              const diff = targetType ? (currentReaction ? 0 : 1) : -1
              return {
                ...item,
                myReaction: json.data.activeReaction,
                reactionCount: Math.max(0, item.reactionCount + diff),
              }
            }
            return item
          }),
        )
      }
    } catch (err) {
      console.error(err)
    }
  }

  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto space-y-6">
      <div className="border-b pb-4">
        <h1 className="text-2xl font-bold tracking-tight">
          {isVi ? 'Bảng tin cộng đồng Studio' : 'Studio Community Feed'}
        </h1>
        <p className="text-sm text-gray-500">
          {isVi
            ? 'Thông báo chính thức, workshop và bài viết dành riêng cho hạng hội viên của bạn'
            : 'Official updates, workshops, and articles curated for your membership tier'}
        </p>
      </div>

      {error && (
        <div className="p-4 bg-red-50 text-red-700 text-sm rounded-md border border-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-sm text-gray-500">
          {isVi ? 'Đang tải bảng tin...' : 'Loading your feed...'}
        </div>
      ) : items.length === 0 ? (
        <div className="py-12 text-center border rounded-lg p-8">
          <p className="text-gray-500">
            {isVi
              ? 'Hiện chưa có bài viết cộng đồng nào dành cho hạng hội viên của bạn.'
              : 'No community publications are currently available for your access tier.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {items.map((post) => (
            <article key={post.id} className="border rounded-xl p-6 bg-card space-y-4 shadow-sm hover:shadow transition-shadow">
              <div className="flex items-center justify-between text-xs text-gray-500">
                <span>
                  {new Date(post.publishedAt).toLocaleDateString(isVi ? 'vi-VN' : 'en-US', { dateStyle: 'long' })}
                </span>
                <span className="bg-primary/10 text-primary px-2 py-0.5 rounded font-medium">
                  {post.audiences[0]?.tierName || (isVi ? 'Dành cho hội viên' : 'Member Access')}
                </span>
              </div>

              <h2 className="text-xl font-bold tracking-tight">
                <Link href={`/portal/community/${post.id}`} className="hover:underline">
                  {post.title}
                </Link>
              </h2>

              <div className="text-sm text-gray-700 dark:text-gray-300 line-clamp-4">
                {post.bodyFormat === 'SANITIZED_HTML' ? (
                  <div dangerouslySetInnerHTML={{ __html: post.body }} />
                ) : (
                  <p className="whitespace-pre-wrap">{post.body}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between border-t pt-4 gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleReaction(post.id, post.myReaction, 'LIKE')}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] min-w-[44px] rounded-full border transition-colors ${
                      post.myReaction === 'LIKE' ? 'bg-blue-50 border-blue-300 text-blue-700 font-semibold' : 'hover:bg-gray-50'
                    }`}
                  >
                    👍 <span>{isVi ? 'Thích' : 'Like'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleReaction(post.id, post.myReaction, 'LOVE')}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] min-w-[44px] rounded-full border transition-colors ${
                      post.myReaction === 'LOVE' ? 'bg-red-50 border-red-300 text-red-700 font-semibold' : 'hover:bg-gray-50'
                    }`}
                  >
                    ❤️ <span>{isVi ? 'Yêu thích' : 'Love'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleReaction(post.id, post.myReaction, 'CELEBRATE')}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] min-w-[44px] rounded-full border transition-colors ${
                      post.myReaction === 'CELEBRATE' ? 'bg-amber-50 border-amber-300 text-amber-700 font-semibold' : 'hover:bg-gray-50'
                    }`}
                  >
                    🎉 <span>{isVi ? 'Chúc mừng' : 'Celebrate'}</span>
                  </button>
                  <span className="text-gray-500 py-1">
                    {isVi ? `${post.reactionCount} lượt tương tác` : `${post.reactionCount} reactions`}
                  </span>
                </div>

                <Link
                  href={`/portal/community/${post.id}`}
                  className="inline-flex items-center min-h-[44px] text-gray-600 hover:text-gray-900 font-medium py-2 px-1"
                >
                  💬 {isVi ? `${post.commentCount} bình luận` : `${post.commentCount} comments`}
                </Link>
              </div>
            </article>
          ))}

          {nextCursor && (
            <div className="text-center pt-4">
              <button
                type="button"
                onClick={loadMore}
                disabled={loadingMore}
                className="inline-flex items-center justify-center min-h-[44px] px-6 py-3 text-sm font-medium border rounded-xl hover:bg-gray-50 disabled:opacity-50 transition-colors shadow-sm"
              >
                {loadingMore
                  ? isVi ? 'Đang tải thêm...' : 'Loading more...'
                  : isVi ? 'Xem thêm bài cũ hơn' : 'Load Older Posts'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
