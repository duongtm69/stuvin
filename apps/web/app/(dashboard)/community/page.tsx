'use client'

import React, { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  UsersThree,
  Plus,
  MagnifyingGlass,
  ChatCircle,
  ThumbsUp,
  CheckCircle,
  WarningCircle,
  SpinnerGap,
  X,
  Megaphone,
} from '@phosphor-icons/react'
import { CommunitySubnav } from './components/community-subnav'

export interface CommunityPostItem {
  id: string
  organizationId: string
  title: string
  content: string
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'
  authorId?: string
  authorName?: string
  tierId?: string | null
  version: number
  reactionsCount?: number
  commentsCount?: number
  createdAt: string
  updatedAt: string
  publishedAt?: string | null
}

interface CommunityApiResponse {
  data: CommunityPostItem[]
}

function CommunityContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isEn = locale === 'en'

  // Backward compatibility: redirect any legacy ?tab=tiers to dedicated page
  useEffect(() => {
    if (searchParams.get('tab') === 'tiers') {
      router.replace('/community/tiers')
    }
  }, [searchParams, router])

  const [activeTab, setActiveTab] = useState<'ALL' | 'PUBLISHED' | 'DRAFT' | 'ARCHIVED'>('ALL')
  const [searchTerm, setSearchTerm] = useState('')
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Auto clear toast
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 4000)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [toastMessage])

  // Fetch Community Posts
  const { data: response, isLoading } = useQuery<CommunityApiResponse>({
    queryKey: ['admin-community-posts', activeTab],
    queryFn: async () => {
      const url = activeTab === 'ALL' ? '/api/community/posts' : `/api/community/posts?status=${activeTab}`
      const res = await fetch(url)
      const text = await res.text()
      let json: any = {}
      try { json = JSON.parse(text) } catch {}
      if (!res.ok) throw new Error(json.message || json.error || (isEn ? 'Failed to fetch community posts' : 'Không thể tải bài đăng cộng đồng'))
      return json
    },
    staleTime: 30_000,
  })

  const posts = response?.data || []

  // Publish Post Mutation
  const publishMutation = useMutation({
    mutationFn: async (post: CommunityPostItem) => {
      const res = await fetch(`/api/community/posts/${post.id}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: post.version }),
      })
      const text = await res.text()
      let errJson: any = {}
      try { errJson = JSON.parse(text) } catch {}
      if (!res.ok) {
        throw new Error(errJson.message || errJson.error || (isEn ? 'Failed to publish post' : 'Xuất bản bài viết thất bại'))
      }
      return errJson
    },
    onSuccess: () => {
      setToastMessage({ type: 'success', message: isEn ? 'Post published to community!' : 'Đã xuất bản bài viết lên cộng đồng!' })
      queryClient.invalidateQueries({ queryKey: ['admin-community-posts'] })
    },
    onError: (err: unknown) => {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : (isEn ? 'Error publishing post' : 'Có lỗi khi xuất bản bài viết'),
      })
    },
  })

  // Archive Post Mutation
  const archiveMutation = useMutation({
    mutationFn: async (post: CommunityPostItem) => {
      const res = await fetch(`/api/community/posts/${post.id}/archive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: post.version }),
      })
      const text = await res.text()
      let errJson: any = {}
      try { errJson = JSON.parse(text) } catch {}
      if (!res.ok) {
        throw new Error(errJson.message || errJson.error || (isEn ? 'Failed to archive post' : 'Lưu trữ bài viết thất bại'))
      }
      return errJson
    },
    onSuccess: () => {
      setToastMessage({ type: 'success', message: isEn ? 'Post archived successfully' : 'Đã lưu trữ bài viết thành công' })
      queryClient.invalidateQueries({ queryKey: ['admin-community-posts'] })
    },
    onError: (err: unknown) => {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : (isEn ? 'Error archiving post' : 'Có lỗi khi lưu trữ bài viết'),
      })
    },
  })

  // Filter posts by search
  const filteredPosts = posts.filter((p) => {
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase()
      return p.title.toLowerCase().includes(term) || p.content.toLowerCase().includes(term)
    }
    return true
  })

  return (
    <div style={{ padding: '28px 32px', maxWidth: '1100px', margin: '0 auto', fontFamily: 'var(--font-inter)' }}>
      {/* Toast Notification */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            top: '24px',
            right: '24px',
            zIndex: 10000,
            padding: '12px 18px',
            borderRadius: '10px',
            backgroundColor: toastMessage.type === 'success' ? '#166534' : '#991B1B',
            color: '#FFFFFF',
            fontSize: '13.5px',
            fontWeight: 600,
            boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            animation: 'fadeIn 0.2s ease-out',
          }}
        >
          {toastMessage.type === 'success' ? <CheckCircle size={18} weight="bold" /> : <WarningCircle size={18} weight="bold" />}
          <span>{toastMessage.message}</span>
        </div>
      )}

      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '24px',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div>
          <h1
            style={{
              fontFamily: 'var(--font-manrope)',
              fontSize: '24px',
              fontWeight: 800,
              color: 'var(--text-primary)',
              margin: '0 0 4px 0',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <UsersThree size={28} weight="duotone" style={{ color: 'var(--brand-text)' }} />
            <span>{isEn ? 'Studio Community Feed' : 'Cộng đồng Studio'}</span>
          </h1>
          <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-muted)' }}>
            {isEn
              ? 'Manage shared posts, member discussions and announcement bulletins for members/customers'
              : 'Quản lý bài viết chia sẻ, thảo luận nội bộ và bảng tin thông báo cho hội viên / khách hàng'}
          </p>
        </div>

        <button
          id="btn-open-create-post"
          onClick={() => setIsCreateModalOpen(true)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            backgroundColor: 'var(--brand-primary)',
            color: '#FFFFFF',
            border: 'none',
            borderRadius: '8px',
            padding: '10px 18px',
            fontSize: '13.5px',
            fontWeight: 600,
            cursor: 'pointer',
            boxShadow: '0 1px 2px rgba(79, 70, 229, 0.2)',
          }}
        >
          <Plus size={16} weight="bold" />
          <span>{isEn ? 'Create Post' : 'Đăng bài mới'}</span>
        </button>
      </div>

      {/* Community Subnav */}
      <CommunitySubnav />

      {/* Status Tabs */}
      <div
        style={{
          display: 'flex',
          borderBottom: '1px solid var(--border-default)',
          marginBottom: '20px',
          gap: '24px',
          overflowX: 'auto',
        }}
      >
        {[
          { key: 'ALL', label: isEn ? 'All Posts' : 'Tất cả bài đăng' },
          { key: 'PUBLISHED', label: isEn ? 'Published' : 'Đã xuất bản' },
          { key: 'DRAFT', label: isEn ? 'Draft / Pending' : 'Bản nháp / Chờ duyệt' },
          { key: 'ARCHIVED', label: isEn ? 'Archived' : 'Đã lưu trữ' },
        ].map((tab) => {
          const isActive = activeTab === tab.key
          return (
            <button
              key={tab.key}
              id={`tab-${tab.key.toLowerCase()}`}
              onClick={() => setActiveTab(tab.key as 'ALL' | 'PUBLISHED' | 'DRAFT' | 'ARCHIVED')}
              style={{
                borderTop: 'none',
                borderLeft: 'none',
                borderRight: 'none',
                background: 'none',
                padding: '12px 4px',
                fontSize: '14px',
                fontWeight: isActive ? 700 : 500,
                color: isActive ? 'var(--brand-text)' : 'var(--text-muted)',
                borderBottom: isActive ? '2px solid var(--brand-primary)' : '2px solid transparent',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                whiteSpace: 'nowrap',
              }}
            >
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      {/* Toolbar Search */}
      <div style={{ marginBottom: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ position: 'relative', width: '340px', maxWidth: '100%' }}>
          <MagnifyingGlass size={16} style={{ position: 'absolute', left: '12px', top: '12px', color: 'var(--text-muted)' }} />
          <input
            id="input-search-community"
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={isEn ? 'Search posts by title or content...' : 'Tìm kiếm theo tiêu đề hoặc nội dung...'}
            style={{
              width: '100%',
              padding: '9px 12px 9px 36px',
              borderRadius: '8px',
              border: '1px solid var(--border-strong)',
              fontSize: '13px',
              outline: 'none',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
            }}
          />
        </div>
      </div>

      {/* Community Feed / List */}
      {isLoading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderRadius: '12px',
                border: '1px solid var(--border-default)',
                padding: '24px',
                height: '160px',
              }}
            >
              <div style={{ width: '200px', height: '18px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px', marginBottom: '12px' }} />
              <div style={{ width: '400px', height: '14px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px', marginBottom: '8px' }} />
              <div style={{ width: '300px', height: '14px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px' }} />
            </div>
          ))}
        </div>
      ) : filteredPosts.length === 0 ? (
        <div
          style={{
            padding: '80px 20px',
            textAlign: 'center',
            backgroundColor: 'var(--bg-surface)',
            borderRadius: '12px',
            border: '1px solid var(--border-default)',
          }}
        >
          <Megaphone size={48} weight="duotone" style={{ color: 'var(--text-muted)', margin: '0 auto 16px auto' }} />
          <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 6px 0' }}>
            {isEn ? 'No community posts found' : 'Chưa có bài đăng nào trong cộng đồng'}
          </h3>
          <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', margin: '0 0 20px 0' }}>
            {isEn
              ? 'Publish your first post to share announcements, workshops, or fitness tips with students'
              : 'Hãy đăng bài viết đầu tiên để chia sẻ thông báo, sự kiện hoặc kiến thức tập luyện với học viên'}
          </p>
          <button
            onClick={() => setIsCreateModalOpen(true)}
            style={{
              padding: '10px 20px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'var(--brand-primary)',
              color: '#FFFFFF',
              fontSize: '13.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {isEn ? '+ Create First Post' : '+ Đăng bài viết mới'}
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {filteredPosts.map((post) => {
            const isPublished = post.status === 'PUBLISHED'
            const isDraft = post.status === 'DRAFT'

            return (
              <div
                key={post.id}
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderRadius: '14px',
                  border: '1px solid var(--border-default)',
                  padding: '24px',
                  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
                  transition: 'all 0.15s ease',
                }}
              >
                {/* Post Author & Meta */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div
                      style={{
                        width: '38px',
                        height: '38px',
                        borderRadius: '50%',
                        backgroundColor: 'var(--brand-surface)',
                        color: 'var(--brand-text)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 700,
                        fontSize: '14px',
                      }}
                    >
                      {post.authorName ? post.authorName.charAt(0).toUpperCase() : 'A'}
                    </div>
                    <div>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {post.authorName || (isEn ? 'Studio Management' : 'Ban Quản Trị Studio')}
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        {new Date(post.createdAt).toLocaleString(isEn ? 'en-US' : 'vi-VN')}
                      </div>
                    </div>
                  </div>

                  {/* Status Badge */}
                  <span
                    style={{
                      padding: '3px 10px',
                      borderRadius: '999px',
                      fontSize: '12px',
                      fontWeight: 700,
                      backgroundColor: isPublished ? 'var(--state-success-bg)' : isDraft ? 'var(--state-warning-bg)' : 'var(--bg-surface-muted)',
                      color: isPublished ? 'var(--state-success-text)' : isDraft ? 'var(--state-warning-text)' : 'var(--text-secondary)',
                    }}
                  >
                    {isPublished ? (isEn ? 'Published' : 'Đã xuất bản') : isDraft ? (isEn ? 'Draft' : 'Bản nháp') : (isEn ? 'Archived' : 'Đã lưu trữ')}
                  </span>
                </div>

                {/* Post Title */}
                <h3
                  style={{
                    fontSize: '17px',
                    fontWeight: 800,
                    color: 'var(--text-primary)',
                    margin: '0 0 8px 0',
                    fontFamily: 'var(--font-manrope)',
                  }}
                >
                  {post.title}
                </h3>

                {/* Post Content Preview */}
                <p
                  style={{
                    fontSize: '13.5px',
                    color: 'var(--text-secondary)',
                    margin: '0 0 16px 0',
                    lineHeight: 1.6,
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {post.content}
                </p>

                {/* Post Footer Actions */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingTop: '14px',
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px', color: 'var(--text-muted)', fontSize: '13px' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <ThumbsUp size={16} />
                      <span>{post.reactionsCount || 0}</span>
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <ChatCircle size={16} />
                      <span>{post.commentsCount || 0} {isEn ? 'replies' : 'phản hồi'}</span>
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: '8px' }}>
                    {isDraft && (
                      <button
                        type="button"
                        data-testid={`btn-publish-post-${post.id}`}
                        disabled={publishMutation.isPending}
                        onClick={() => publishMutation.mutate(post)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '6px 14px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: '#16A34A',
                          color: '#FFFFFF',
                          fontSize: '12.5px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <CheckCircle size={14} weight="bold" />
                        <span>{isEn ? 'Publish Now' : 'Xuất bản ngay'}</span>
                      </button>
                    )}

                    {isPublished && (
                      <button
                        type="button"
                        data-testid={`btn-archive-post-${post.id}`}
                        disabled={archiveMutation.isPending}
                        onClick={() => archiveMutation.mutate(post)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '6px 14px',
                          borderRadius: '6px',
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-secondary)',
                          fontSize: '12.5px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <span>{isEn ? 'Archive' : 'Lưu trữ'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Create Post Modal */}
      {isCreateModalOpen && (
        <CreatePostModal
          isEn={isEn}
          onClose={() => setIsCreateModalOpen(false)}
          onSuccess={() => {
            setToastMessage({ type: 'success', message: isEn ? 'Post created successfully!' : 'Tạo bài viết mới thành công!' })
            queryClient.invalidateQueries({ queryKey: ['admin-community-posts'] })
          }}
        />
      )}
    </div>
  )
}

export default function CommunityPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  return (
    <Suspense fallback={<div style={{ padding: '28px 32px', color: 'var(--text-muted)' }}>{isVi ? 'Đang tải...' : 'Loading...'}</div>}>
      <CommunityContent />
    </Suspense>
  )
}

// ─── Sub-Component: CreatePostModal ─────────────────────────────────────────

function CreatePostModal({ isEn, onClose, onSuccess }: { isEn: boolean; onClose: () => void; onSuccess: () => void }) {
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [publishImmediately, setPublishImmediately] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !content.trim()) {
      setError(isEn ? 'Please fill in both title and content' : 'Vui lòng điền tiêu đề và nội dung bài viết')
      return
    }

    setLoading(true)
    setError(null)

    try {
      // 1. Create draft post (passing publishImmediately for atomic execution)
      const createRes = await fetch('/api/community/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          body: content.trim(),
          content: content.trim(),
          bodyFormat: 'TEXT',
          audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }],
          publishImmediately,
        }),
      })

      const rawText = await createRes.text()
      let createJson: any = {}
      try {
        createJson = JSON.parse(rawText)
      } catch {
        throw new Error(rawText && !rawText.startsWith('<') ? rawText : isEn ? `System error (${createRes.status})` : `Lỗi hệ thống (${createRes.status})`)
      }

      if (!createRes.ok) {
        throw new Error(createJson.message || createJson.error || (isEn ? 'Failed to create post' : 'Tạo bài viết thất bại'))
      }

      const post = createJson.data

      // 2. If publishImmediately was requested and post is still draft (fallback)
      if (publishImmediately && post?.id && post.status !== 'PUBLISHED') {
        const pubRes = await fetch(`/api/community/posts/${post.id}/publish`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expectedVersion: post.version || 1 }),
        })
        const pubText = await pubRes.text()
        let pubJson: any = {}
        try { pubJson = JSON.parse(pubText) } catch {}
        if (!pubRes.ok) {
          throw new Error(pubJson.message || pubJson.error || (isEn ? 'Failed to publish post' : 'Xuất bản bài viết thất bại'))
        }
      }

      onSuccess()
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isEn ? 'Error creating post' : 'Có lỗi xảy ra khi tạo bài viết'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '16px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '580px',
          backgroundColor: 'var(--bg-surface)',
          borderRadius: '16px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border-default)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'var(--bg-surface-muted)' }}>
          <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-manrope)' }}>
            {isEn ? 'Create New Community Post' : 'Đăng bài viết mới lên Cộng đồng'}
          </h2>
          <button onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '24px' }}>
          {error && (
            <div
              style={{
                backgroundColor: 'var(--state-danger-bg)',
                border: '1px solid var(--state-danger-border)',
                color: 'var(--state-danger-text)',
                padding: '10px 14px',
                borderRadius: '8px',
                fontSize: '13px',
                marginBottom: '16px',
              }}
            >
              {error}
            </div>
          )}

          <div style={{ marginBottom: '14px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
              {isEn ? 'Post Title' : 'Tiêu đề bài viết'} <span style={{ color: 'var(--state-danger-text)' }}>*</span>
            </label>
            <input
              id="input-post-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isEn ? 'e.g. Holiday Schedule Announcement & Makeup Classes...' : 'Ví dụ: Thông báo lịch nghỉ lễ và các lớp tập bù...'}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '13.5px',
                outline: 'none',
              }}
            />
          </div>

          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
              {isEn ? 'Post Content' : 'Nội dung bài viết'} <span style={{ color: 'var(--state-danger-text)' }}>*</span>
            </label>
            <textarea
              id="input-post-content"
              rows={6}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={isEn ? 'Enter announcement details, fitness tips, or message to members/customers...' : 'Nhập nội dung chia sẻ, thông báo chi tiết hoặc lời nhắn gửi tới hội viên...'}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '13.5px',
                outline: 'none',
                resize: 'vertical',
              }}
            />
          </div>

          <div style={{ marginBottom: '24px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              id="publishImmediately"
              checked={publishImmediately}
              onChange={(e) => setPublishImmediately(e.target.checked)}
              style={{ width: '16px', height: '16px', accentColor: '#4F46E5' }}
            />
            <label htmlFor="publishImmediately" style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', cursor: 'pointer' }}>
              {isEn ? 'Publish immediately to community feed (uncheck to save as draft)' : 'Xuất bản ngay lên bảng tin cộng đồng (nếu bỏ chọn sẽ lưu bản nháp)'}
            </label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              style={{
                padding: '9px 16px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isEn ? 'Cancel' : 'Hủy'}
            </button>
            <button
              id="btn-submit-post"
              type="submit"
              disabled={loading}
              style={{
                padding: '9px 20px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: 'var(--brand-primary)',
                color: '#FFFFFF',
                fontSize: '13px',
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              {loading && <SpinnerGap size={15} className="animate-spin" />}
              <span>{loading ? (isEn ? 'Saving...' : 'Đang lưu...') : publishImmediately ? (isEn ? 'Publish Now' : 'Đăng bài ngay') : (isEn ? 'Save Draft' : 'Lưu bản nháp')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
