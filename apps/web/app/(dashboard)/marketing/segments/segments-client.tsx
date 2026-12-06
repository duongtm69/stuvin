'use client'

import { useState, useEffect } from 'react'
import { useLocale } from 'next-intl'

interface SegmentItem {
  id: string
  name: string
  subjectType: 'LEAD' | 'CUSTOMER'
  filterDefinition: Record<string, unknown>
  status: 'ACTIVE' | 'ARCHIVED'
  version: number
  createdAt: string
}

export function SegmentsClient() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [segments, setSegments] = useState<SegmentItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // New Segment Modal
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [name, setName] = useState('')
  const [subjectType, setSubjectType] = useState<'LEAD' | 'CUSTOMER'>('LEAD')
  const [lifecycleStatus, setLifecycleStatus] = useState<string[]>(['OPEN'])
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Preview Modal
  const [previewSegment, setPreviewSegment] = useState<SegmentItem | null>(null)
  const [previewList, setPreviewList] = useState<Array<{ subjectId: string; displayName: string; email: string | null }>>([])
  const [loadingPreview, setLoadingPreview] = useState(false)

  async function fetchSegments() {
    try {
      setLoading(true)
      const res = await fetch('/api/marketing/segments')
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to load segments' : 'Không thể tải danh sách phân khúc'))
      setSegments(json.data || [])
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : (isEn ? 'Failed to load segments' : 'Không thể tải danh sách phân khúc'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchSegments()
  }, [])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return

    try {
      setSaving(true)
      setFormError(null)
      const filterDefinition: Record<string, unknown> =
        subjectType === 'LEAD'
          ? { lifecycleStatus }
          : { createdAfter: new Date(Date.now() - 90 * 86400000).toISOString() }

      const res = await fetch('/api/marketing/segments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          subjectType,
          filterDefinition,
        }),
      })

      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to create segment' : 'Không thể tạo phân khúc'))

      setShowCreateModal(false)
      setName('')
      await fetchSegments()
    } catch (e: unknown) {
      setFormError(e instanceof Error ? e.message : (isEn ? 'Failed to create segment' : 'Không thể tạo phân khúc'))
    } finally {
      setSaving(false)
    }
  }

  async function handlePreview(seg: SegmentItem) {
    setPreviewSegment(seg)
    setLoadingPreview(true)
    try {
      const res = await fetch(`/api/marketing/segments/${seg.id}/preview`, { method: 'POST' })
      const json = await res.json()
      if (res.ok) {
        setPreviewList(json.data || [])
      }
    } catch {
      setPreviewList([])
    } finally {
      setLoadingPreview(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            {isEn ? 'Audience Segments' : 'Phân Khúc Học Viên (Audience Segments)'}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            {isEn
              ? 'Define dynamic target audience groups using attributes and behavioral filters.'
              : 'Thiết lập danh sách học viên động theo điều kiện gói tập, trạng thái và tần suất tập luyện.'}
          </p>
        </div>
        <button
          id="btn-new-segment"
          onClick={() => setShowCreateModal(true)}
          className="inline-flex items-center justify-center rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white shadow hover:bg-[var(--brand-primary-hover)] transition"
        >
          {isEn ? '+ Create Segment' : '+ Tạo phân khúc mới'}
        </button>
      </div>

      {error && (
        <div className="rounded-lg bg-[var(--state-danger-bg)] p-4 text-sm text-[var(--state-danger-text)] border border-[var(--state-danger-border)]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex h-48 items-center justify-center text-[var(--text-muted)] text-sm">
          {isEn ? 'Loading audience segments...' : 'Đang tải phân khúc học viên...'}
        </div>
      ) : segments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-12 text-center text-[var(--text-muted)]">
          <p className="text-base font-semibold text-[var(--text-secondary)]">{isEn ? 'No audience segments created yet' : 'Chưa có phân khúc nào được tạo'}</p>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            {isEn ? 'Create your first segment to target leads or customers.' : 'Tạo phân khúc đầu tiên để lọc khách tiềm năng hoặc hội viên.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {segments.map((seg) => (
            <div
              key={seg.id}
              data-testid={`segment-card-${seg.id}`}
              className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-sm space-y-3"
            >
              <div className="flex items-start justify-between">
                <div>
                  <span className="inline-block rounded px-2 py-0.5 text-xs font-bold uppercase tracking-wider bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] mb-1">
                    {seg.subjectType === 'LEAD' ? (isEn ? 'LEAD' : 'KHÁCH TIỀM NĂNG') : (isEn ? 'CUSTOMER' : 'HỘI VIÊN')}
                  </span>
                  <h2 className="text-base font-bold text-[var(--text-primary)]">{seg.name}</h2>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    seg.status === 'ACTIVE'
                      ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                  }`}
                >
                  {seg.status === 'ACTIVE' ? (isEn ? 'Active' : 'Đang hoạt động') : (isEn ? 'Archived' : 'Đã lưu trữ')}
                </span>
              </div>

              <div className="text-xs text-[var(--text-secondary)] bg-[var(--bg-surface-muted)] p-2.5 rounded-lg border border-[var(--border-subtle)] font-mono">
                {JSON.stringify(seg.filterDefinition)}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)] text-xs">
                <span className="text-[var(--text-muted)]">
                  {isEn ? 'Created: ' : 'Tạo ngày: '}{new Date(seg.createdAt).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}
                </span>
                <button
                  onClick={() => handlePreview(seg)}
                  className="font-bold text-[var(--brand-text)] hover:opacity-80 transition"
                >
                  {isEn ? 'Preview Audience →' : 'Xem danh sách →'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-[var(--bg-surface)] p-6 shadow-xl border border-[var(--border-default)]">
            <h2 className="text-lg font-bold text-[var(--text-primary)] mb-2">
              {isEn ? 'Create Audience Segment' : 'Tạo Phân Khúc Học Viên Mới'}
            </h2>
            <form onSubmit={handleCreate} className="space-y-4">
              {formError && (
                <div className="rounded bg-[var(--state-danger-bg)] p-2 text-xs text-[var(--state-danger-text)] border border-[var(--state-danger-border)]">
                  {formError}
                </div>
              )}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Segment Name' : 'Tên phân khúc'}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={isEn ? 'e.g. Active Open Web Leads' : 'VD: Khách mới từ Website trong 30 ngày'}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2 text-sm focus:outline-none focus:border-[var(--focus-ring)]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Audience Subject Type' : 'Đối tượng phân khúc'}
                </label>
                <select
                  value={subjectType}
                  onChange={(e) => setSubjectType(e.target.value as 'LEAD' | 'CUSTOMER')}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2 text-sm focus:outline-none focus:border-[var(--focus-ring)]"
                >
                  <option value="LEAD">{isEn ? 'Leads (Sales Pipeline)' : 'Khách tiềm năng (Leads CRM)'}</option>
                  <option value="CUSTOMER">{isEn ? 'Customers (CRM Profiles)' : 'Hội viên đã có hồ sơ (Customers)'}</option>
                </select>
              </div>

              {subjectType === 'LEAD' && (
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-1">
                    {isEn ? 'Lifecycle Status Filter' : 'Lọc trạng thái phễu'}
                  </label>
                  <select
                    value={lifecycleStatus[0]}
                    onChange={(e) => setLifecycleStatus([e.target.value])}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2 text-sm focus:outline-none focus:border-[var(--focus-ring)]"
                  >
                    <option value="OPEN">{isEn ? 'OPEN Leads Only' : 'Chỉ khách đang mở (OPEN)'}</option>
                    <option value="CONVERTED">{isEn ? 'CONVERTED Leads' : 'Khách đã chuyển đổi (CONVERTED)'}</option>
                    <option value="LOST">{isEn ? 'LOST Leads' : 'Khách thất bại (LOST)'}</option>
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-4 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-[var(--border-strong)] px-4 py-2 text-xs font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] transition"
                >
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="submit"
                  disabled={saving || !name.trim()}
                  className="rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-xs font-bold text-white hover:bg-[var(--brand-primary-hover)] transition disabled:opacity-50"
                >
                  {saving ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save Segment' : 'Lưu phân khúc')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewSegment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-[var(--bg-surface)] p-6 shadow-xl border border-[var(--border-default)] space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-[var(--text-primary)]">{isEn ? 'Audience Preview' : 'Xem Trước Danh Sách'}</h2>
                <p className="text-xs text-[var(--text-muted)]">{isEn ? 'Segment: ' : 'Phân khúc: '}{previewSegment.name}</p>
              </div>
              <button
                onClick={() => setPreviewSegment(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-secondary)] text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto border border-[var(--border-default)] rounded-lg p-2 divide-y divide-[var(--border-subtle)] text-xs">
              {loadingPreview ? (
                <div className="p-4 text-center text-[var(--text-muted)]">{isEn ? 'Resolving audience members...' : 'Đang tải danh sách học viên...'}</div>
              ) : previewList.length === 0 ? (
                <div className="p-4 text-center text-[var(--text-muted)]">{isEn ? 'No matching subjects found' : 'Không tìm thấy học viên nào phù hợp'}</div>
              ) : (
                previewList.map((sub) => (
                  <div key={sub.subjectId} className="p-2.5 flex items-center justify-between">
                    <div>
                      <span className="font-bold text-[var(--text-primary)]">{sub.displayName}</span>
                      <span className="block text-[var(--text-muted)] text-[11px]">{sub.email || (isEn ? 'No email' : 'Không có email')}</span>
                    </div>
                    <span className="text-[10px] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] px-2 py-0.5 rounded font-mono">
                      {sub.subjectId}
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setPreviewSegment(null)}
                className="rounded-lg bg-[var(--bg-surface-muted)] px-4 py-2 text-xs font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] transition"
              >
                {isEn ? 'Close' : 'Đóng'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
