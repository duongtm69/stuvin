'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'

interface PostItem {
  id: string
  status: string
  version: number
  title?: string
  publishedAt: string | null
  publishAt?: string | null
  reactionsCount?: number
  commentsCount?: number
  revisions?: Array<{ title: string; revisionNumber: number; body: string }>
  audiences?: Array<{ audienceType: string; accessTier?: { name: string } | null }>
  _count?: { comments: number; reactions: number }
  createdAt: string
}

export default function CommunityPostsPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [posts, setPosts] = useState<PostItem[]>([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('')

  useEffect(() => {
    fetchPosts()
  }, [statusFilter])

  async function fetchPosts() {
    setLoading(true)
    try {
      const url = statusFilter ? `/api/community/posts?status=${statusFilter}` : '/api/community/posts'
      const res = await fetch(url)
      const json = await res.json()
      if (json.data) {
        setPosts(json.data)
      }
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  function getStatusLabel(status: string) {
    switch (status) {
      case 'PUBLISHED':
        return isVi ? 'Đã xuất bản' : 'Published'
      case 'SCHEDULED':
        return isVi ? 'Đã lên lịch' : 'Scheduled'
      case 'DRAFT':
        return isVi ? 'Bản nháp' : 'Draft'
      case 'ARCHIVED':
        return isVi ? 'Đã lưu trữ' : 'Archived'
      default:
        return status
    }
  }

  function getAudienceLabel(audience: { audienceType: string; accessTier?: { name: string } | null }) {
    if (audience.accessTier?.name) return audience.accessTier.name
    switch (audience.audienceType) {
      case 'ALL_ACTIVE_CUSTOMERS':
        return isVi ? 'Tất cả hội viên đang hoạt động' : 'All Active Members'
      case 'ACCESS_TIER':
        return isVi ? 'Phân hạng truy cập' : 'Access Tier'
      case 'STAFF_ONLY':
        return isVi ? 'Chỉ nhân sự' : 'Staff Only'
      default:
        return audience.audienceType
    }
  }

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            {isVi ? 'Bài viết cộng đồng' : 'Community Posts'}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            {isVi
              ? 'Soạn thảo và quản lý thông báo hội viên, bài viết và nội dung theo phân hạng truy cập'
              : 'Author and manage member updates, articles, and access-tier publications'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/community/tiers"
            className="px-4 py-2 text-sm font-medium border border-[var(--border-default)] rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
          >
            {isVi ? 'Phân hạng truy cập' : 'Access Tiers'}
          </Link>
          <Link
            href="/community/posts/new"
            className="px-4 py-2 text-sm font-medium text-white bg-[var(--brand-primary)] rounded-md hover:bg-[var(--brand-primary-hover)]"
          >
            {isVi ? 'Bài viết mới' : 'New Post'}
          </Link>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label={isVi ? 'Lọc theo trạng thái' : 'Filter by status'}
          className="border border-[var(--border-default)] rounded-md px-3 py-1.5 text-sm bg-[var(--bg-surface)] text-[var(--text-primary)]"
        >
          <option value="">{isVi ? 'Tất cả trạng thái' : 'All Statuses'}</option>
          <option value="DRAFT">{isVi ? 'Bản nháp' : 'Draft'}</option>
          <option value="SCHEDULED">{isVi ? 'Đã lên lịch' : 'Scheduled'}</option>
          <option value="PUBLISHED">{isVi ? 'Đã xuất bản' : 'Published'}</option>
          <option value="ARCHIVED">{isVi ? 'Đã lưu trữ' : 'Archived'}</option>
        </select>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-[var(--text-muted)]">
          {isVi ? 'Đang tải bài viết cộng đồng...' : 'Loading community posts...'}
        </div>
      ) : posts.length === 0 ? (
        <div className="py-12 text-center border border-[var(--border-default)] bg-[var(--bg-surface)] rounded-lg p-8">
          <p className="text-[var(--text-muted)] mb-4">
            {isVi ? 'Chưa có bài viết cộng đồng nào.' : 'No community posts found.'}
          </p>
          <Link
            href="/community/posts/new"
            className="px-4 py-2 text-sm font-medium text-white bg-[var(--brand-primary)] rounded-md hover:bg-[var(--brand-primary-hover)]"
          >
            {isVi ? 'Tạo bài viết đầu tiên' : 'Create your first post'}
          </Link>
        </div>
      ) : (
        <div className="grid gap-4">
          {posts.map((post) => {
            const rev = post.revisions?.[0]
            const postTitle = rev?.title || post.title || (isVi ? 'Bài viết chưa đặt tiêu đề' : 'Untitled Post')
            const commentCount = post._count?.comments ?? post.commentsCount ?? 0
            const reactionCount = post._count?.reactions ?? post.reactionsCount ?? 0
            const audiences = post.audiences ?? []
            return (
              <div key={post.id} className="border border-[var(--border-default)] bg-[var(--bg-surface)] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className={`text-xs px-2 py-0.5 font-medium rounded ${
                      post.status === 'PUBLISHED' ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)]' :
                      post.status === 'SCHEDULED' ? 'bg-[var(--state-warning-bg)] text-[var(--state-warning-text)]' :
                      post.status === 'DRAFT' ? 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]' : 'bg-[var(--state-danger-bg)] text-[var(--state-danger-text)]'
                    }`}>
                      {getStatusLabel(post.status)}
                    </span>
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">{postTitle}</h2>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-[var(--text-muted)]">
                    <span>{isVi ? `Phiên bản v${rev?.revisionNumber || 1}` : `Revision v${rev?.revisionNumber || 1}`}</span>
                    <span>•</span>
                    <span>{commentCount} {isVi ? 'bình luận' : 'comments'}</span>
                    <span>•</span>
                    <span>{reactionCount} {isVi ? 'lượt tương tác' : 'reactions'}</span>
                    {audiences.length > 0 && (
                      <>
                        <span>•</span>
                        <span>{isVi ? 'Đối tượng' : 'Audiences'}: {audiences.map(getAudienceLabel).join(', ')}</span>
                      </>
                    )}
                  </div>
                </div>
                <div>
                  <Link
                    href={`/community/posts/${post.id}`}
                    className="px-3 py-1.5 text-xs font-medium border border-[var(--border-default)] text-[var(--text-primary)] rounded hover:bg-[var(--bg-surface-hover)]"
                  >
                    {isVi ? 'Quản lý bài viết' : 'Manage Post'}
                  </Link>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
