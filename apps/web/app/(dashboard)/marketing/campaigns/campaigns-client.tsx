'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'

interface CampaignItem {
  id: string
  name: string
  channel: string
  status: 'DRAFT' | 'SCHEDULED' | 'SENDING' | 'SENT' | 'PARTIALLY_FAILED' | 'FAILED' | 'CANCELLED' | 'NEEDS_RECONCILIATION'
  expectedRecipientCount: number
  sentCount: number
  failedCount: number
  suppressedCount: number
  scheduleAt: string | null
  segment?: { id: string; name: string } | null
  template?: { id: string; name: string; subject: string } | null
  createdAt: string
}

interface SegmentOption {
  id: string
  name: string
}

interface TemplateOption {
  id: string
  name: string
  subject: string
}

export function CampaignsClient() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [campaigns, setCampaigns] = useState<CampaignItem[]>([])
  const [segments, setSegments] = useState<SegmentOption[]>([])
  const [templates, setTemplates] = useState<TemplateOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Create Campaign State
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [name, setName] = useState('')
  const [selectedSegmentId, setSelectedSegmentId] = useState('')
  const [selectedTemplateId, setSelectedTemplateId] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function loadData() {
    try {
      setLoading(true)
      const [campRes, segRes, tmplRes] = await Promise.all([
        fetch('/api/marketing/campaigns'),
        fetch('/api/marketing/segments?status=ACTIVE'),
        fetch('/api/marketing/templates?status=ACTIVE'),
      ])

      if (campRes.ok) {
        const campJson = await campRes.json()
        setCampaigns(campJson.data || [])
      }

      if (segRes.ok) {
        const segJson = await segRes.json()
        setSegments(segJson.data || [])
        if (segJson.data?.length > 0) setSelectedSegmentId(segJson.data[0].id)
      }

      if (tmplRes.ok) {
        const tmplJson = await tmplRes.json()
        setTemplates(tmplJson.data || [])
        if (tmplJson.data?.length > 0) setSelectedTemplateId(tmplJson.data[0].id)
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : (isEn ? 'Failed to load campaigns' : 'Không thể tải danh sách chiến dịch'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return

    try {
      setSaving(true)
      setFormError(null)

      const res = await fetch('/api/marketing/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          channel: 'EMAIL',
          segmentId: selectedSegmentId || undefined,
          templateId: selectedTemplateId || undefined,
        }),
      })

      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to create campaign' : 'Không thể tạo chiến dịch'))

      setShowCreateModal(false)
      setName('')
      await loadData()
    } catch (e: unknown) {
      setFormError(e instanceof Error ? e.message : (isEn ? 'Failed to create campaign' : 'Không thể tạo chiến dịch'))
    } finally {
      setSaving(false)
    }
  }

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'DRAFT':
        return 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
      case 'SCHEDULED':
        return 'bg-[var(--state-info-bg)] text-[var(--state-info-text)]'
      case 'SENDING':
        return 'bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] animate-pulse'
      case 'SENT':
        return 'bg-[var(--state-success-bg)] text-[var(--state-success-text)]'
      case 'PARTIALLY_FAILED':
      case 'NEEDS_RECONCILIATION':
        return 'bg-[var(--state-warning-bg)] text-[var(--state-warning-text)]'
      case 'FAILED':
        return 'bg-[var(--state-danger-bg)] text-[var(--state-danger-text)]'
      case 'CANCELLED':
        return 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
      default:
        return 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
    }
  }

  const getStatusLabel = (status: string) => {
    if (isEn) return status === 'NEEDS_RECONCILIATION' ? 'Needs reconciliation' : status
    switch (status) {
      case 'DRAFT':
        return 'Bản nháp'
      case 'SCHEDULED':
        return 'Đã lên lịch'
      case 'SENDING':
        return 'Đang gửi'
      case 'SENT':
        return 'Đã gửi'
      case 'PARTIALLY_FAILED':
        return 'Lỗi một phần'
      case 'NEEDS_RECONCILIATION':
        return 'Cần đối soát'
      case 'FAILED':
        return 'Thất bại'
      case 'CANCELLED':
        return 'Đã hủy'
      default:
        return status
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] font-manrope">
            {isEn ? 'Marketing Broadcast Campaigns' : 'Chiến Dịch Tiếp Thị (Broadcast Campaigns)'}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {isEn
              ? 'Design, schedule, and track consent-aware broadcast email campaigns to segmented audiences.'
              : 'Thiết kế, lên lịch và theo dõi chiến dịch email tiếp thị hàng loạt có đồng ý nhận tin.'}
          </p>
        </div>
        <button
          id="btn-new-campaign"
          onClick={() => setShowCreateModal(true)}
          className="inline-flex items-center justify-center rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-[var(--brand-primary-hover)] transition cursor-pointer"
        >
          {isEn ? '+ Create Campaign' : '+ Tạo chiến dịch mới'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 p-4 text-sm text-rose-600 dark:text-rose-400 border border-rose-500/20">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex h-48 items-center justify-center text-[var(--text-muted)] text-sm">
          {isEn ? 'Loading marketing campaigns...' : 'Đang tải danh sách chiến dịch...'}
        </div>
      ) : campaigns.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-default)] p-12 text-center text-[var(--text-secondary)]">
          <p className="text-base font-semibold text-[var(--text-primary)]">{isEn ? 'No campaigns created yet' : 'Chưa có chiến dịch nào được tạo'}</p>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            {isEn
              ? 'Create your first marketing campaign by linking a segment and template.'
              : 'Hãy tạo chiến dịch đầu tiên bằng cách liên kết phân khúc học viên và mẫu nội dung.'}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)]">
          <table className="min-w-full divide-y divide-[var(--border-subtle)] text-left text-xs">
            <thead className="bg-[var(--bg-surface-muted)] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              <tr>
                <th className="px-6 py-3.5">{isEn ? 'Campaign' : 'Chiến dịch'}</th>
                <th className="px-6 py-3.5">{isEn ? 'Status' : 'Trạng thái'}</th>
                <th className="px-6 py-3.5">{isEn ? 'Audience & Template' : 'Phân khúc & Mẫu'}</th>
                <th className="px-6 py-3.5 text-center">{isEn ? 'Recipients' : 'Người nhận'}</th>
                <th className="px-6 py-3.5 text-center">{isEn ? 'Delivery Progress' : 'Tiến độ gửi'}</th>
                <th className="px-6 py-3.5 text-right">{isEn ? 'Actions' : 'Thao tác'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
              {campaigns.map((camp) => (
                <tr key={camp.id} data-testid={`campaign-row-${camp.id}`} className="hover:bg-[var(--bg-surface-muted)]/50 transition-colors">
                  <td className="px-6 py-4">
                    <Link
                      href={`/marketing/campaigns/${camp.id}`}
                      className="font-bold text-[var(--text-primary)] hover:text-[var(--brand-primary)] transition"
                    >
                      {camp.name}
                    </Link>
                    <span className="block text-[11px] text-[var(--text-muted)] mt-0.5">
                      {isEn ? 'Created: ' : 'Tạo ngày: '}{new Date(camp.createdAt).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${getStatusBadge(camp.status)}`}>
                      {getStatusLabel(camp.status)}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <span className="block text-[var(--text-primary)] font-medium">
                      {isEn ? 'Audience: ' : 'Phân khúc: '}{camp.segment?.name || (isEn ? 'Unassigned' : 'Chưa chọn')}
                    </span>
                    <span className="block text-[11px] text-[var(--text-muted)]">
                      {isEn ? 'Template: ' : 'Mẫu: '}{camp.template?.name || (isEn ? 'Unassigned' : 'Chưa chọn')}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-center font-semibold text-[var(--text-primary)]">
                    {camp.expectedRecipientCount}
                  </td>
                  <td className="px-6 py-4 text-center">
                    <div className="flex items-center justify-center gap-2 text-[11px]">
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">{camp.sentCount} {isEn ? 'sent' : 'đã gửi'}</span>
                      <span>·</span>
                      <span className="text-[var(--text-secondary)]">{camp.suppressedCount} {isEn ? 'suppressed' : 'bỏ qua'}</span>
                      {camp.failedCount > 0 && (
                        <>
                          <span>·</span>
                          <span className="text-rose-600 dark:text-rose-400 font-bold">{camp.failedCount} {isEn ? 'failed' : 'lỗi'}</span>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <Link
                      href={`/marketing/campaigns/${camp.id}`}
                      className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 font-semibold text-[var(--brand-text)] hover:bg-[var(--bg-surface-hover)] transition"
                    >
                      {isEn ? 'Manage →' : 'Quản lý →'}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-md rounded-2xl bg-[var(--bg-surface)] p-6 shadow-2xl border border-[var(--border-default)] space-y-4">
            <h2 className="text-lg font-bold text-[var(--text-primary)] font-manrope">
              {isEn ? 'Create Marketing Campaign' : 'Tạo Chiến Dịch Tiếp Thị Mới'}
            </h2>
            <form onSubmit={handleCreate} className="space-y-4">
              {formError && (
                <div className="rounded-xl bg-rose-500/10 p-2.5 text-xs text-rose-600 dark:text-rose-400 border border-rose-500/20">
                  {formError}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Campaign Name' : 'Tên chiến dịch'}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={isEn ? 'e.g. Summer Free Trial Announcement' : 'VD: Thông báo lớp học thử miễn phí mùa hè'}
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Target Audience Segment' : 'Phân khúc học viên mục tiêu'}
                </label>
                <select
                  value={selectedSegmentId}
                  onChange={(e) => setSelectedSegmentId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
                >
                  <option value="">{isEn ? '-- Select Segment --' : '-- Chọn phân khúc --'}</option>
                  {segments.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Email Template' : 'Mẫu Email / Thông báo'}
                </label>
                <select
                  value={selectedTemplateId}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
                >
                  <option value="">{isEn ? '-- Select Template --' : '-- Chọn mẫu nội dung --'}</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.subject})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-xl border border-[var(--border-default)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] transition cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="submit"
                  disabled={saving || !name.trim()}
                  className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-bold text-white hover:bg-[var(--brand-primary-hover)] transition disabled:opacity-50 cursor-pointer shadow-xs"
                >
                  {saving ? (isEn ? 'Creating...' : 'Đang tạo...') : (isEn ? 'Create Draft' : 'Lưu bản nháp')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
