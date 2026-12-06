'use client'

import React, { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { useLocale } from 'next-intl'

interface PostDetail {
  id: string
  status: string
  version: number
  publishedAt: string | null
  publishAt: string | null
  timezone: string
  revisions: Array<{
    id: string
    revisionNumber: number
    title: string
    body: string
    bodyFormat: string
    checksum: string
    createdAt: string
  }>
  audiences: Array<{
    id: string
    audienceType: string
    accessTierId: string | null
    accessTier?: { name: string } | null
  }>
}

export default function ManageCommunityPostPage() {
  const params = useParams()
  const postId = params.id as string
  const locale = useLocale()
  const isVi = locale !== 'en'

  const [post, setPost] = useState<PostDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionLoading, setActionLoading] = useState(false)

  // Edit revision form state
  const [isEditing, setIsEditing] = useState(false)
  const [editTitle, setEditTitle] = useState('')
  const [editBody, setEditBody] = useState('')
  const [editFormat, setEditFormat] = useState<'TEXT' | 'SANITIZED_HTML'>('TEXT')

  // Schedule form state
  const [isScheduling, setIsScheduling] = useState(false)
  const [scheduleDate, setScheduleDate] = useState('')

  useEffect(() => {
    fetchPost()
  }, [postId])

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

  function getAudienceLabel(audienceType: string) {
    switch (audienceType) {
      case 'ALL_ACTIVE_CUSTOMERS':
        return isVi ? 'Tất cả hội viên đang hoạt động' : 'All Active Members'
      case 'ACCESS_TIER':
        return isVi ? 'Phân hạng truy cập' : 'Access Tier'
      case 'STAFF_ONLY':
        return isVi ? 'Chỉ nhân sự' : 'Staff Only'
      default:
        return audienceType
    }
  }

  async function fetchPost() {
    setLoading(true)
    try {
      const res = await fetch(`/api/community/posts/${postId}`)
      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || (isVi ? 'Không thể tải bài viết' : 'Failed to load post'))
      }
      setPost(json.data)
      if (json.data.revisions && json.data.revisions.length > 0) {
        const rev = json.data.revisions[0]
        setEditTitle(rev.title)
        setEditBody(rev.body)
        setEditFormat(rev.bodyFormat)
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  async function handlePublish() {
    if (!post) return
    setActionLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/community/posts/${postId}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: post.version }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isVi ? 'Xuất bản bài viết thất bại' : 'Publish failed'))
      fetchPost()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setActionLoading(false)
    }
  }

  async function handleArchive() {
    if (!post) return
    if (!confirm(isVi ? 'Bạn có chắc chắn muốn lưu trữ bài viết này không?' : 'Are you sure you want to archive this post?')) return
    setActionLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/community/posts/${postId}/archive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: post.version }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isVi ? 'Lưu trữ bài viết thất bại' : 'Archive failed'))
      fetchPost()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setActionLoading(false)
    }
  }

  async function handleScheduleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!post) return
    setActionLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/community/posts/${postId}/schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedVersion: post.version,
          publishAt: new Date(scheduleDate).toISOString(),
          timezone: 'UTC',
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isVi ? 'Lên lịch xuất bản thất bại' : 'Scheduling failed'))
      setIsScheduling(false)
      fetchPost()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setActionLoading(false)
    }
  }

  async function handleUnschedule() {
    if (!post) return
    setActionLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/community/posts/${postId}/unschedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: post.version }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isVi ? 'Hủy lịch xuất bản thất bại' : 'Unschedule failed'))
      fetchPost()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setActionLoading(false)
    }
  }

  async function handleCreateRevision(e: React.FormEvent) {
    e.preventDefault()
    if (!post) return
    setActionLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/community/posts/${postId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedVersion: post.version,
          title: editTitle,
          body: editBody,
          bodyFormat: editFormat,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isVi ? 'Không thể tạo phiên bản mới' : 'Failed to create revision'))
      setIsEditing(false)
      fetchPost()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setActionLoading(false)
    }
  }

  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-[var(--text-muted)]">
        {isVi ? 'Đang tải chi tiết bài viết...' : 'Loading post details...'}
      </div>
    )
  }
  if (!post) {
    return (
      <div className="p-8 text-center text-sm text-[var(--state-danger-text)]">
        {error || (isVi ? 'Không tìm thấy bài viết' : 'Post not found')}
      </div>
    )
  }

  const currentRev = post.revisions[0]

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className={`text-xs px-2 py-0.5 font-medium rounded ${
              post.status === 'PUBLISHED' ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)]' :
              post.status === 'SCHEDULED' ? 'bg-[var(--state-warning-bg)] text-[var(--state-warning-text)]' :
              post.status === 'DRAFT' ? 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]' : 'bg-[var(--state-danger-bg)] text-[var(--state-danger-text)]'
            }`}>
              {getStatusLabel(post.status)}
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              {isVi ? `Phiên bản OCC v${post.version}` : `OCC Version v${post.version}`}
            </span>
          </div>
          <h1 className="text-2xl font-bold mt-1 text-[var(--text-primary)]">{currentRev?.title}</h1>
        </div>
        <div className="flex items-center gap-2">
          {post.status === 'DRAFT' && (
            <>
              <button
                onClick={() => setIsScheduling(true)}
                disabled={actionLoading}
                className="px-3 py-1.5 text-xs font-medium border border-[var(--border-default)] text-[var(--text-primary)] rounded hover:bg-[var(--bg-surface-hover)]"
              >
                {isVi ? 'Lên lịch' : 'Schedule'}
              </button>
              <button
                onClick={handlePublish}
                disabled={actionLoading}
                className="px-4 py-1.5 text-xs font-medium text-white bg-green-600 rounded hover:bg-green-700 disabled:opacity-50"
              >
                {isVi ? 'Xuất bản ngay' : 'Publish Now'}
              </button>
            </>
          )}

          {post.status === 'SCHEDULED' && (
            <>
              <button
                onClick={handleUnschedule}
                disabled={actionLoading}
                className="px-3 py-1.5 text-xs font-medium border border-[var(--border-default)] text-[var(--text-primary)] rounded hover:bg-[var(--bg-surface-hover)]"
              >
                {isVi ? 'Hủy lịch về bản nháp' : 'Unschedule to Draft'}
              </button>
              <button
                onClick={handlePublish}
                disabled={actionLoading}
                className="px-4 py-1.5 text-xs font-medium text-white bg-green-600 rounded hover:bg-green-700"
              >
                {isVi ? 'Xuất bản ngay lập tức' : 'Publish Immediately'}
              </button>
            </>
          )}

          {post.status !== 'ARCHIVED' && (
            <button
              onClick={handleArchive}
              disabled={actionLoading}
              className="px-3 py-1.5 text-xs font-medium text-[var(--state-danger-text)] border border-[var(--state-danger-border)] rounded hover:bg-[var(--state-danger-bg)]"
            >
              {isVi ? 'Lưu trữ' : 'Archive'}
            </button>
          )}

          <Link href="/community/posts" className="px-3 py-1.5 text-xs border border-[var(--border-default)] text-[var(--text-primary)] rounded hover:bg-[var(--bg-surface-hover)]">
            {isVi ? 'Quay lại' : 'Back'}
          </Link>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] text-sm rounded-md border border-[var(--state-danger-border)]">
          {error}
        </div>
      )}

      {isScheduling && (
        <form onSubmit={handleScheduleSubmit} className="p-4 border border-[var(--state-warning-border)] rounded-lg bg-[var(--state-warning-bg)] space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            {isVi ? 'Lên lịch xuất bản bài viết' : 'Schedule Post Publication'}
          </h3>
          <div>
            <label className="block text-xs font-medium mb-1 text-[var(--text-secondary)]">
              {isVi ? 'Thời gian xuất bản (Giờ địa phương / UTC)' : 'Publish Time (Local / UTC)'}
            </label>
            <input
              type="datetime-local"
              required
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
              className="border border-[var(--border-default)] rounded p-2 text-sm bg-[var(--bg-surface)] text-[var(--text-primary)]"
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={actionLoading} className="px-3 py-1 text-xs font-medium bg-amber-600 text-white rounded">
              {isVi ? 'Xác nhận lịch' : 'Confirm Schedule'}
            </button>
            <button type="button" onClick={() => setIsScheduling(false)} className="px-3 py-1 text-xs border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded">
              {isVi ? 'Hủy' : 'Cancel'}
            </button>
          </div>
        </form>
      )}

      <div className="grid md:grid-cols-3 gap-6">
        <div className="md:col-span-2 space-y-6">
          <div className="border border-[var(--border-default)] bg-[var(--bg-surface)] rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {isVi ? 'Nội dung phiên bản hiện tại' : 'Active Revision Content'}
              </h2>
              {post.status !== 'ARCHIVED' && (
                <button
                  onClick={() => setIsEditing(!isEditing)}
                  className="text-xs text-[var(--brand-text)] hover:underline"
                >
                  {isEditing
                    ? isVi
                      ? 'Hủy chỉnh sửa'
                      : 'Cancel Edit'
                    : isVi
                      ? 'Tạo phiên bản mới'
                      : 'New Revision'}
                </button>
              )}
            </div>

            {isEditing ? (
              <form onSubmit={handleCreateRevision} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium mb-1 text-[var(--text-secondary)]">
                    {isVi ? 'Tiêu đề' : 'Title'}
                  </label>
                  <input
                    type="text"
                    required
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded p-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1 text-[var(--text-secondary)]">
                    {isVi ? 'Định dạng' : 'Format'}
                  </label>
                  <select
                    value={editFormat}
                    onChange={(e) => setEditFormat(e.target.value as 'TEXT' | 'SANITIZED_HTML')}
                    className="text-xs border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded p-1"
                  >
                    <option value="TEXT">{isVi ? 'Văn bản thuần' : 'Plain Text'}</option>
                    <option value="SANITIZED_HTML">{isVi ? 'HTML đã lọc an toàn' : 'Sanitized HTML'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1 text-[var(--text-secondary)]">
                    {isVi ? 'Nội dung' : 'Body'}
                  </label>
                  <textarea
                    rows={8}
                    required
                    value={editBody}
                    onChange={(e) => setEditBody(e.target.value)}
                    className="w-full border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded p-2 text-sm font-mono"
                  />
                </div>
                <button type="submit" disabled={actionLoading} className="px-4 py-1.5 text-xs text-white bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] rounded">
                  {isVi ? 'Lưu phiên bản mới' : 'Save New Revision'}
                </button>
              </form>
            ) : (
              <div className="prose dark:prose-invert max-w-none text-sm text-[var(--text-primary)]">
                {currentRev?.bodyFormat === 'SANITIZED_HTML' ? (
                  <div dangerouslySetInnerHTML={{ __html: currentRev.body }} />
                ) : (
                  <p className="whitespace-pre-wrap">{currentRev?.body}</p>
                )}
              </div>
            )}
          </div>

          <div className="border border-[var(--border-default)] bg-[var(--bg-surface)] rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {isVi ? 'Lịch sử phiên bản (Bất biến)' : 'Revision History (Immutable)'}
            </h3>
            <div className="divide-y divide-[var(--border-subtle)] text-xs">
              {post.revisions.map((rev) => (
                <div key={rev.id} className="py-2.5 flex items-center justify-between">
                  <div className="text-[var(--text-primary)]">
                    <span className="font-semibold">
                      {isVi ? `Phiên bản #${rev.revisionNumber}` : `Revision #${rev.revisionNumber}`}
                    </span>: {rev.title}
                    <div className="text-[var(--text-muted)] font-mono text-[10px]">SHA-256: {rev.checksum.slice(0, 16)}...</div>
                  </div>
                  <span className="text-[var(--text-muted)]">{new Date(rev.createdAt).toLocaleString(isVi ? 'vi-VN' : 'en-US')}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <div className="border border-[var(--border-default)] bg-[var(--bg-surface)] rounded-lg p-5 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {isVi ? 'Thiết lập đối tượng xem' : 'Audience Settings'}
            </h3>
            <div className="space-y-2">
              {post.audiences.map((aud) => (
                <div key={aud.id} className="p-2 border border-[var(--border-default)] rounded bg-[var(--bg-surface-muted)]">
                  <span className="font-medium text-[var(--text-primary)]">{getAudienceLabel(aud.audienceType)}</span>
                  {aud.accessTier && (
                    <div className="text-[var(--text-muted)]">
                      {isVi ? 'Phân hạng' : 'Tier'}: {aud.accessTier.name}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
