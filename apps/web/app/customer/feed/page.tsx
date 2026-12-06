'use client'

import React, { useState, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  MagnifyingGlass,
  Heart,
  ChatCircle,
  PaperPlaneRight,
  Sparkle,
  X,
  SealCheck,
  Megaphone,
  Tag,
  CalendarDots,
  Funnel,
  SpinnerGap,
  ArrowsClockwise,
} from '@phosphor-icons/react'
import { useTranslations, useLocale } from 'next-intl'

interface PostComment {
  id: string
  content: string
  createdAt: string
  authorName?: string
}

interface FeedPost {
  id: string
  title: string
  content: string
  publishedAt: string
  studioName: string
  studioLogo: string | null
  likesCount: number
  commentsCount: number
  comments: PostComment[]
  imageUrl: string | null
  likedByMe: boolean
  category?: 'all' | 'announcements' | 'promotions' | 'events'
}

export default function CustomerFeedPage() {
  const t = useTranslations('customerFeed')
  const locale = useLocale()
  const queryClient = useQueryClient()

  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<'all' | 'announcements' | 'promotions' | 'events'>('all')
  const [likedPosts, setLikedPosts] = useState<Record<string, { liked: boolean; count: number }>>({})
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({})
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({})
  const [submittingComment, setSubmittingComment] = useState<Record<string, boolean>>({})
  const [submittingLike, setSubmittingLike] = useState<Record<string, boolean>>({})

  const { data: branding } = useQuery<{ welcomeMessage: string }>({
    queryKey: ['portal-branding'],
    queryFn: async () => {
      const response = await fetch('/api/portal/branding')
      if (!response.ok) throw new Error('Unable to load portal branding')
      return response.json()
    },
    staleTime: 60_000,
  })

  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; posts: FeedPost[] }>({
    queryKey: ['customer-feed'],
    queryFn: async () => {
      const res = await fetch('/api/customer/feed', {
        headers: { 'Cache-Control': 'no-cache' },
      })
      if (!res.ok) {
        throw new Error('Failed to fetch feed')
      }
      return res.json()
    },
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })

  const posts = data?.posts ?? []

  const categories = [
    { id: 'all', label: t('allPosts'), icon: <Funnel size={14} /> },
    { id: 'announcements', label: t('announcements'), icon: <Megaphone size={14} /> },
    { id: 'promotions', label: t('promotions'), icon: <Tag size={14} /> },
    { id: 'events', label: t('events'), icon: <CalendarDots size={14} /> },
  ] as const

  const filteredPosts = useMemo(() => {
    return posts.filter((p) => {
      const query = searchQuery.trim().toLowerCase()
      const matchesSearch =
        !query ||
        p.title.toLowerCase().includes(query) ||
        p.content.toLowerCase().includes(query) ||
        p.studioName.toLowerCase().includes(query)

      if (!matchesSearch) return false

      if (selectedCategory === 'all') return true

      if (p.category === selectedCategory) return true

      if (selectedCategory === 'announcements') {
        return (
          p.title.toLowerCase().includes('notice') ||
          p.title.toLowerCase().includes('thông báo') ||
          p.title.toLowerCase().includes('khai giảng') ||
          p.title.toLowerCase().includes('lịch') ||
          p.title.toLowerCase().includes('schedule')
        )
      }
      if (selectedCategory === 'promotions') {
        return (
          p.title.toLowerCase().includes('raffle') ||
          p.title.toLowerCase().includes('ưu đãi') ||
          p.title.toLowerCase().includes('discount') ||
          p.title.toLowerCase().includes('giảm') ||
          p.title.toLowerCase().includes('khuyến mãi')
        )
      }
      if (selectedCategory === 'events') {
        return (
          p.title.toLowerCase().includes('event') ||
          p.title.toLowerCase().includes('sự kiện') ||
          p.title.toLowerCase().includes('workshop') ||
          p.title.toLowerCase().includes('masterclass') ||
          p.title.toLowerCase().includes('giao lưu')
        )
      }
      return true
    })
  }, [posts, searchQuery, selectedCategory])

  const toggleLike = async (post: FeedPost) => {
    if (submittingLike[post.id]) return

    const current = likedPosts[post.id] ?? { liked: post.likedByMe, count: post.likesCount }
    const newLiked = !current.liked
    const newCount = newLiked ? current.count + 1 : Math.max(0, current.count - 1)

    // Optimistic UI update
    setLikedPosts((prev) => ({
      ...prev,
      [post.id]: { liked: newLiked, count: newCount },
    }))

    setSubmittingLike((prev) => ({ ...prev, [post.id]: true }))

    try {
      const res = await fetch(`/api/customer/feed/${post.id}/react`, {
        method: 'POST',
      })
      if (res.ok) {
        const json = await res.json()
        if (json.success) {
          setLikedPosts((prev) => ({
            ...prev,
            [post.id]: { liked: json.liked, count: json.likesCount },
          }))
          queryClient.invalidateQueries({ queryKey: ['customer-feed'] })
        }
      } else {
        // Revert on error
        setLikedPosts((prev) => ({ ...prev, [post.id]: current }))
      }
    } catch {
      setLikedPosts((prev) => ({ ...prev, [post.id]: current }))
    } finally {
      setSubmittingLike((prev) => ({ ...prev, [post.id]: false }))
    }
  }

  const toggleCommentBox = (postId: string) => {
    setOpenComments((prev) => ({
      ...prev,
      [postId]: !prev[postId],
    }))
  }

  const handleAddComment = async (postId: string) => {
    const text = commentInputs[postId]?.trim()
    if (!text || submittingComment[postId]) return

    setSubmittingComment((prev) => ({ ...prev, [postId]: true }))

    try {
      const res = await fetch(`/api/customer/feed/${postId}/comment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: text }),
      })

      if (res.ok) {
        const json = await res.json()
        if (json.success && json.comment) {
          // Clear input and refresh feed cache
          setCommentInputs((prev) => ({ ...prev, [postId]: '' }))
          await queryClient.invalidateQueries({ queryKey: ['customer-feed'] })
        }
      }
    } catch (err) {
      console.error('Failed to post comment:', err)
    } finally {
      setSubmittingComment((prev) => ({ ...prev, [postId]: false }))
    }
  }

  const formatDate = (isoString: string) => {
    try {
      const date = new Date(isoString)
      return date.toLocaleDateString(locale === 'vi' ? 'vi-VN' : 'en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    } catch {
      return isoString
    }
  }

  return (
    <div className="space-y-6 font-inter max-w-3xl mx-auto pb-12">
      {/* ── 1. HEADER TITLE & SUBTITLE ── */}
      <div className="flex flex-col gap-1.5">
        <h1 className="text-2xl md:text-3xl font-extrabold text-[var(--text-primary)] tracking-tight font-manrope">
          {t('title')}
        </h1>
        <p className="text-xs md:text-sm text-[var(--text-secondary)] leading-relaxed">
          {branding?.welcomeMessage || t('subtitle')}
        </p>
      </div>

      {/* ── 2. SEARCH BAR & CATEGORY TABS ── */}
      <div className="space-y-3">
        <div className="relative">
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[var(--text-muted)]">
            <MagnifyingGlass size={16} />
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs md:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)] shadow-sm transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X size={15} weight="bold" />
            </button>
          )}
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          {categories.map((cat) => {
            const isSelected = selectedCategory === cat.id
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-all whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'bg-[var(--brand-primary)] text-white shadow-xs font-semibold'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {cat.icon}
                <span>{cat.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* ── 3. FEED POSTS LIST ── */}
      {isLoading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 animate-pulse space-y-4 shadow-sm"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[var(--bg-surface-muted)]" />
                <div className="space-y-2 flex-1">
                  <div className="h-4 bg-[var(--bg-surface-muted)] rounded w-1/4" />
                  <div className="h-3 bg-[var(--bg-surface-muted)] rounded w-1/6" />
                </div>
              </div>
              <div className="h-4 bg-[var(--bg-surface-muted)] rounded w-1/2" />
              <div className="space-y-2">
                <div className="h-3 bg-[var(--bg-surface-muted)] rounded w-full" />
                <div className="h-3 bg-[var(--bg-surface-muted)] rounded w-5/6" />
              </div>
            </div>
          ))}
        </div>
      ) : isError ? (
        <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-8 text-center shadow-[var(--shadow-card)] space-y-3">
          <p className="text-sm font-semibold text-[var(--text-primary)] font-manrope">
            {locale === 'vi' ? 'Không thể tải bản tin từ Studio. Vui lòng thử lại.' : 'Could not load studio feed. Please try again.'}
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-primary)] text-white hover:opacity-90 transition-all cursor-pointer shadow-xs"
          >
            <ArrowsClockwise size={14} />
            <span>{locale === 'vi' ? 'Tải lại' : 'Retry'}</span>
          </button>
        </div>
      ) : filteredPosts.length === 0 ? (
        <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-12 text-center shadow-[var(--shadow-card)] space-y-3">
          <div className="w-12 h-12 rounded-full bg-[var(--brand-surface)] text-[var(--brand-primary)] flex items-center justify-center mx-auto">
            <Sparkle size={24} weight="duotone" />
          </div>
          <h3 className="text-sm md:text-base font-bold text-[var(--text-primary)] font-manrope">
            {searchQuery ? t('noMatches') : t('noPosts')}
          </h3>
          <p className="text-xs md:text-sm text-[var(--text-muted)] max-w-sm mx-auto leading-relaxed">
            {searchQuery ? t('noMatchesDesc') : t('noPostsDesc')}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {filteredPosts.map((post) => {
            const studioInitial = post.studioName.charAt(0).toUpperCase()
            const postLikeInfo = likedPosts[post.id] ?? {
              liked: post.likedByMe,
              count: post.likesCount,
            }
            const isCommentsOpen = !!openComments[post.id]
            const postCommentsList = post.comments || []
            const totalComments = post.commentsCount

            return (
              <article
                key={post.id}
                className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] overflow-hidden shadow-[var(--shadow-card)] transition-all hover:border-[var(--border-strong)]"
              >
                {/* Header: Studio Info & Timestamp */}
                <div className="p-5 pb-3 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center font-bold text-sm shrink-0 font-manrope border border-[var(--border-strong)]">
                    {studioInitial}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-sm font-bold text-[var(--text-primary)] font-manrope truncate">
                        {post.studioName}
                      </h2>
                      <SealCheck size={14} weight="fill" className="text-[var(--brand-primary)] shrink-0" />
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {formatDate(post.publishedAt)}
                    </p>
                  </div>
                </div>

                {/* Body: Title & Content */}
                <div className="px-5 py-2 space-y-2">
                  <h3 className="text-base md:text-lg font-bold text-[var(--text-primary)] font-manrope tracking-tight">
                    {post.title}
                  </h3>
                  <p className="text-xs md:text-sm text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                    {post.content}
                  </p>

                  {post.imageUrl && (
                    <div className="mt-3 rounded-xl overflow-hidden border border-[var(--border-default)]">
                      <img
                        src={post.imageUrl}
                        alt={post.title}
                        className="w-full max-h-96 object-cover"
                      />
                    </div>
                  )}
                </div>

                {/* Actions: Likes & Comments count */}
                <div className="px-5 py-3 mt-2 border-t border-[var(--border-subtle)] flex items-center gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => toggleLike(post)}
                    disabled={submittingLike[post.id]}
                    style={{ backgroundColor: 'transparent' }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition-all cursor-pointer font-medium !bg-transparent ${
                      postLikeInfo.liked
                        ? 'border-rose-200 text-rose-600 dark:border-rose-800 dark:text-rose-400 font-semibold'
                        : 'border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Heart
                      size={16}
                      weight={postLikeInfo.liked ? 'fill' : 'regular'}
                      className={postLikeInfo.liked ? 'text-rose-500' : ''}
                    />
                    <span>
                      {postLikeInfo.count} {postLikeInfo.liked ? t('liked') : t('like')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleCommentBox(post.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-default)] bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] transition-all cursor-pointer font-medium"
                  >
                    <ChatCircle size={16} />
                    <span>
                      {totalComments} {t('comment')}
                    </span>
                  </button>
                </div>

                {/* Comments Section */}
                {isCommentsOpen && (
                  <div className="bg-[var(--bg-surface-muted)]/50 p-5 border-t border-[var(--border-subtle)] space-y-4">
                    {/* Add Comment Input */}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={commentInputs[post.id] || ''}
                        disabled={submittingComment[post.id]}
                        onChange={(e) =>
                          setCommentInputs((prev) => ({
                            ...prev,
                            [post.id]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddComment(post.id)
                        }}
                        placeholder={t('writeComment')}
                        className="flex-1 px-3.5 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] shadow-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddComment(post.id)}
                        disabled={submittingComment[post.id] || !commentInputs[post.id]?.trim()}
                        title={t('postComment')}
                        className="px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-50 transition-all cursor-pointer flex items-center justify-center border-none shadow-xs"
                      >
                        {submittingComment[post.id] ? (
                          <SpinnerGap size={14} className="animate-spin" />
                        ) : (
                          <PaperPlaneRight size={14} weight="bold" />
                        )}
                      </button>
                    </div>

                    {/* Existing Comments */}
                    {totalComments > postCommentsList.length && (
                      <p className="text-xs text-[var(--text-muted)]">
                        {locale === 'vi'
                          ? `Hiển thị ${postCommentsList.length} bình luận gần nhất trong tổng số ${totalComments}.`
                          : `Showing the ${postCommentsList.length} most recent comments out of ${totalComments}.`}
                      </p>
                    )}
                    {postCommentsList.length > 0 && (
                      <div className="space-y-2.5 pt-1">
                        {postCommentsList.map((c) => (
                          <div
                            key={c.id}
                            className="bg-[var(--bg-surface)] p-3 rounded-xl border border-[var(--border-subtle)] text-xs space-y-1 shadow-xs"
                          >
                            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                              <span className="font-semibold text-[var(--text-primary)] font-manrope">
                                {c.authorName || 'Member'}
                              </span>
                              <span>{formatDate(c.createdAt)}</span>
                            </div>
                            <p className="text-[var(--text-secondary)] leading-relaxed">{c.content}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
