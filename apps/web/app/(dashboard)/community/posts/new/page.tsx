'use client'

import React, { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useLocale } from 'next-intl'

interface TierItem {
  id: string
  name: string
  status: string
}

export default function NewCommunityPostPage() {
  const router = useRouter()
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [bodyFormat, setBodyFormat] = useState<'TEXT' | 'SANITIZED_HTML'>('TEXT')
  const [audienceType, setAudienceType] = useState<'ALL_ACTIVE_CUSTOMERS' | 'ACCESS_TIER' | 'STAFF_ONLY'>('ALL_ACTIVE_CUSTOMERS')
  const [accessTierId, setAccessTierId] = useState<string>('')
  const [tiers, setTiers] = useState<TierItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchTiers()
  }, [])

  async function fetchTiers() {
    try {
      const res = await fetch('/api/community/tiers')
      const json = await res.json()
      if (json.data) {
        setTiers(json.data.filter((t: TierItem) => t.status === 'ACTIVE'))
      }
    } catch (err) {
      console.error(err)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)

    try {
      const payload = {
        title,
        body,
        bodyFormat,
        audiences: [
          {
            audienceType,
            accessTierId: audienceType === 'ACCESS_TIER' ? accessTierId : null,
          },
        ],
      }

      const res = await fetch('/api/community/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || (isVi ? 'Không thể tạo bản nháp bài viết' : 'Failed to create post draft'))
      }

      router.push(`/community/posts/${json.data.id}`)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">
            {isVi ? 'Tạo bài viết cộng đồng mới' : 'New Community Post'}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            {isVi ? 'Soạn bản nháp bài viết mới cho hội viên' : 'Draft a new post for members'}
          </p>
        </div>
        <Link href="/community/posts" className="text-sm text-[var(--text-secondary)] hover:underline">
          {isVi ? 'Quay lại danh sách bài viết' : 'Back to Posts'}
        </Link>
      </div>

      {error && (
        <div className="p-4 bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] text-sm rounded-md border border-[var(--state-danger-border)]">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="block text-sm font-medium mb-1 text-[var(--text-secondary)]">
            {isVi ? 'Tiêu đề bài viết' : 'Post Title'}
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              isVi
                ? 'Ví dụ: Lịch hội thảo & thông báo của Studio'
                : 'e.g. Studio Workshop Schedule & Announcements'
            }
            className="w-full border border-[var(--border-default)] rounded-md px-3 py-2 text-sm bg-[var(--bg-surface)] text-[var(--text-primary)]"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-1 text-[var(--text-secondary)]">
            {isVi ? 'Đối tượng xem bài' : 'Audience Target'}
          </label>
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="flex items-center gap-2 border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-3 rounded-md cursor-pointer">
              <input
                type="radio"
                name="audience"
                checked={audienceType === 'ALL_ACTIVE_CUSTOMERS'}
                onChange={() => setAudienceType('ALL_ACTIVE_CUSTOMERS')}
              />
              <span className="text-sm">{isVi ? 'Tất cả hội viên đang hoạt động' : 'All Active Members'}</span>
            </label>
            <label className="flex items-center gap-2 border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-3 rounded-md cursor-pointer">
              <input
                type="radio"
                name="audience"
                checked={audienceType === 'ACCESS_TIER'}
                onChange={() => setAudienceType('ACCESS_TIER')}
              />
              <span className="text-sm">{isVi ? 'Phân hạng truy cập cụ thể' : 'Specific Access Tier'}</span>
            </label>
            <label className="flex items-center gap-2 border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-3 rounded-md cursor-pointer">
              <input
                type="radio"
                name="audience"
                checked={audienceType === 'STAFF_ONLY'}
                onChange={() => setAudienceType('STAFF_ONLY')}
              />
              <span className="text-sm">{isVi ? 'Chỉ nhân sự' : 'Staff Only'}</span>
            </label>
          </div>
        </div>

        {audienceType === 'ACCESS_TIER' && (
          <div>
            <label className="block text-sm font-medium mb-1 text-[var(--text-secondary)]">
              {isVi ? 'Chọn phân hạng truy cập' : 'Select Access Tier'}
            </label>
            <select
              required
              value={accessTierId}
              onChange={(e) => setAccessTierId(e.target.value)}
              className="w-full border border-[var(--border-default)] rounded-md px-3 py-2 text-sm bg-[var(--bg-surface)] text-[var(--text-primary)]"
            >
              <option value="">{isVi ? '-- Chọn phân hạng truy cập --' : '-- Choose Access Tier --'}</option>
              {tiers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-sm font-medium text-[var(--text-secondary)]">
              {isVi ? 'Nội dung bài viết' : 'Content Body'}
            </label>
            <select
              value={bodyFormat}
              onChange={(e) => setBodyFormat(e.target.value as 'TEXT' | 'SANITIZED_HTML')}
              aria-label={isVi ? 'Định dạng nội dung' : 'Content format'}
              className="text-xs border border-[var(--border-default)] rounded px-2 py-1 bg-[var(--bg-surface)] text-[var(--text-primary)]"
            >
              <option value="TEXT">{isVi ? 'Văn bản thuần' : 'Plain Text'}</option>
              <option value="SANITIZED_HTML">{isVi ? 'HTML đã lọc an toàn' : 'Sanitized HTML'}</option>
            </select>
          </div>
          <textarea
            required
            rows={10}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={
              isVi
                ? 'Nhập nội dung thông báo hoặc bài viết tại đây...'
                : 'Write your announcement or article here...'
            }
            className="w-full border border-[var(--border-default)] rounded-md p-3 text-sm font-mono bg-[var(--bg-surface)] text-[var(--text-primary)]"
          />
        </div>

        <div className="flex items-center justify-end gap-3 pt-4 border-t border-[var(--border-subtle)]">
          <Link
            href="/community/posts"
            className="px-4 py-2 text-sm border border-[var(--border-default)] text-[var(--text-primary)] rounded-md hover:bg-[var(--bg-surface-hover)]"
          >
            {isVi ? 'Hủy' : 'Cancel'}
          </Link>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2 text-sm font-medium text-white bg-[var(--brand-primary)] rounded-md hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
          >
            {loading ? (isVi ? 'Đang tạo...' : 'Creating...') : isVi ? 'Tạo bản nháp' : 'Create Draft'}
          </button>
        </div>
      </form>
    </div>
  )
}
