'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'

interface CampaignDetail {
  id: string
  name: string
  channel: string
  status: 'DRAFT' | 'SCHEDULED' | 'SENDING' | 'SENT' | 'PARTIALLY_FAILED' | 'FAILED' | 'CANCELLED' | 'NEEDS_RECONCILIATION'
  expectedRecipientCount: number
  sentCount: number
  failedCount: number
  suppressedCount: number
  unknownCount: number
  scheduleAt: string | null
  timezone: string
  version: number
  templateSnapshot: Record<string, unknown> | null
  segmentSnapshot: Record<string, unknown> | null
  segment?: { id: string; name: string } | null
  template?: { id: string; name: string; subject: string; content: string } | null
  createdAt: string
  updatedAt: string
}

interface RecipientItem {
  id: string
  subjectType: string
  subjectId: string
  destination: string
  status: string
  deliveryStatus: string | null
  providerMessageId: string | null
  createdAt: string
  attempts: Array<{
    id: string
    attemptNumber: number
    provider: string
    status: string
    errorCode: string | null
    attemptedAt: string
  }>
}

export function CampaignDetailClient({ campaignId }: { campaignId: string }) {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [campaign, setCampaign] = useState<CampaignDetail | null>(null)
  const [recipients, setRecipients] = useState<RecipientItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Actions State
  const [scheduling, setScheduling] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [dispatching, setDispatching] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  async function loadData() {
    try {
      setLoading(true)
      const [campRes, recRes] = await Promise.all([
        fetch(`/api/marketing/campaigns/${campaignId}`),
        fetch(`/api/marketing/campaigns/${campaignId}/recipients`),
      ])

      if (campRes.ok) {
        const json = await campRes.json()
        setCampaign(json.data)
      } else {
        setError(isEn ? 'Campaign not found' : 'Không tìm thấy chiến dịch')
      }

      if (recRes.ok) {
        const json = await recRes.json()
        setRecipients(json.data || [])
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : (isEn ? 'Failed to load campaign' : 'Không thể tải chiến dịch'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [campaignId])

  async function handleSchedule() {
    if (!campaign) return
    try {
      setScheduling(true)
      setActionError(null)

      const res = await fetch(`/api/marketing/campaigns/${campaignId}/schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedVersion: campaign.version,
          idempotencyKey: `sched_ui_${campaignId}_${Date.now()}`,
        }),
      })

      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to schedule campaign' : 'Không thể lên lịch chiến dịch'))

      await loadData()
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : (isEn ? 'Scheduling error' : 'Lỗi khi lên lịch'))
    } finally {
      setScheduling(false)
    }
  }

  async function handleCancel() {
    if (!campaign) return
    if (!confirm(isEn ? 'Are you sure you want to cancel this campaign? Any unsent messages will be halted.' : 'Bạn có chắc chắn muốn hủy chiến dịch này? Các tin nhắn chưa gửi sẽ bị dừng lại.')) return

    try {
      setCancelling(true)
      setActionError(null)

      const res = await fetch(`/api/marketing/campaigns/${campaignId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedVersion: campaign.version,
        }),
      })

      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to cancel campaign' : 'Không thể hủy chiến dịch'))

      await loadData()
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : (isEn ? 'Cancellation error' : 'Lỗi khi hủy chiến dịch'))
    } finally {
      setCancelling(false)
    }
  }

  async function handleDispatchBatch() {
    try {
      setDispatching(true)
      setActionError(null)

      const res = await fetch(`/api/marketing/campaigns/${campaignId}/send-batch`, {
        method: 'POST',
      })

      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to dispatch batch' : 'Không thể phát đợt gửi tin'))

      await loadData()
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : (isEn ? 'Dispatch error' : 'Lỗi khi phát đợt gửi tin'))
    } finally {
      setDispatching(false)
    }
  }

  const getStatusLabel = (status: string) => {
    if (isEn) return ({ NEEDS_RECONCILIATION: 'Needs reconciliation', UNKNOWN_RECONCILIATION_REQUIRED: 'Unconfirmed', ACCEPTED: 'Accepted', DELIVERED: 'Delivered', BOUNCED: 'Bounced', COMPLAINED: 'Complaint', SOFT_BOUNCE: 'Delivery delayed' } as Record<string, string>)[status] ?? status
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
      case 'UNKNOWN_RECONCILIATION_REQUIRED':
        return 'Cần đối soát'
      case 'PROCESSING': return 'Đang gửi'
      case 'ACCEPTED': return 'Đã tiếp nhận'
      case 'DELIVERED': return 'Đã phát'
      case 'BOUNCED': return 'Bị trả lại'
      case 'COMPLAINED': return 'Khiếu nại'
      case 'SOFT_BOUNCE': return 'Phát chậm'
      case 'SUPPRESSED': return 'Bỏ qua'
      case 'PENDING':
      case 'QUEUED': return 'Đang chờ'
      case 'FAILED':
        return 'Thất bại'
      case 'CANCELLED':
        return 'Đã hủy'
      default:
        return status
    }
  }

  if (loading) {
    return <div className="flex h-64 items-center justify-center text-[var(--text-muted)] text-sm">{isEn ? 'Loading campaign details...' : 'Đang tải chi tiết chiến dịch...'}</div>
  }

  if (error || !campaign) {
    return (
      <div className="rounded-xl border border-[var(--state-danger-border)] bg-[var(--state-danger-bg)] p-6 text-center text-[var(--state-danger-text)]">
        <p className="font-bold">{error || (isEn ? 'Campaign not found' : 'Không tìm thấy chiến dịch')}</p>
        <Link href="/marketing/campaigns" className="mt-3 inline-block font-semibold text-[var(--brand-text)] hover:underline text-xs">
          {isEn ? '← Back to Campaigns' : '← Quay lại danh sách chiến dịch'}
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Link href="/marketing/campaigns" className="text-xs text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition">
              {isEn ? 'Campaigns' : 'Chiến dịch'}
            </Link>
            <span className="text-[var(--text-muted)]">/</span>
            <span className="text-xs text-[var(--text-secondary)] font-semibold">{campaign.name}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">{campaign.name}</h1>
        </div>

        <div className="flex items-center gap-2">
          {campaign.status === 'DRAFT' && (
            <button
              id="btn-schedule-campaign"
              onClick={handleSchedule}
              disabled={scheduling}
              className="rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-xs font-bold text-white hover:bg-[var(--brand-primary-hover)] transition shadow disabled:opacity-50"
            >
              {scheduling ? (isEn ? 'Scheduling...' : 'Đang lên lịch...') : (isEn ? '⚡ Schedule & Snapshot Audience' : '⚡ Lên lịch & Chốt danh sách nhận')}
            </button>
          )}

          {(campaign.status === 'SCHEDULED' || campaign.status === 'SENDING' || campaign.status === 'NEEDS_RECONCILIATION') && (
            <button
              id="btn-dispatch-batch"
              onClick={handleDispatchBatch}
              disabled={dispatching}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 transition shadow disabled:opacity-50"
            >
              {dispatching ? (isEn ? 'Sending...' : 'Đang gửi...') : (isEn ? '🚀 Dispatch Batch Now' : '🚀 Phát đợt gửi ngay')}
            </button>
          )}

          {(campaign.status === 'DRAFT' || campaign.status === 'SCHEDULED' || campaign.status === 'SENDING' || campaign.status === 'NEEDS_RECONCILIATION') && (
            <button
              id="btn-cancel-campaign"
              onClick={handleCancel}
              disabled={cancelling}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] transition disabled:opacity-50"
            >
              {cancelling ? (isEn ? 'Cancelling...' : 'Đang hủy...') : (isEn ? 'Cancel Campaign' : 'Hủy chiến dịch')}
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="rounded-lg bg-[var(--state-danger-bg)] p-4 text-xs text-[var(--state-danger-text)] border border-[var(--state-danger-border)]">
          {actionError}
        </div>
      )}

      {campaign.unknownCount > 0 && <div role="status" className="rounded-lg border border-[var(--state-warning-border)] bg-[var(--state-warning-bg)] p-4 text-sm text-[var(--state-warning-text)]">{isEn ? `${campaign.unknownCount} deliveries have an unconfirmed outcome. They will not be resent automatically.` : `${campaign.unknownCount} lượt gửi chưa xác nhận được kết quả. Hệ thống sẽ không tự gửi lại cho những người nhận này.`}</div>}
      {/* Metrics Row */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-sm">
          <span className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">{isEn ? 'Status' : 'Trạng thái'}</span>
          <span className="mt-1 block text-lg font-extrabold text-[var(--text-primary)]">{getStatusLabel(campaign.status)}</span>
        </div>
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-sm">
          <span className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">{isEn ? 'Total Audience' : 'Tổng người nhận'}</span>
          <span className="mt-1 block text-lg font-extrabold text-[var(--text-primary)]">{campaign.expectedRecipientCount}</span>
        </div>
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-sm">
          <span className="block text-xs font-bold uppercase tracking-wider text-[var(--state-success-text)]">{isEn ? 'Accepted' : 'Đã tiếp nhận'}</span>
          <span className="mt-1 block text-lg font-extrabold text-[var(--state-success-text)]">{campaign.sentCount}</span>
        </div>
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-sm">
          <span className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">{isEn ? 'Suppressed / Withdrawn' : 'Bỏ qua / Từ chối nhận'}</span>
          <span className="mt-1 block text-lg font-extrabold text-[var(--text-secondary)]">{campaign.suppressedCount}</span>
        </div>
      </div>

      {/* Snapshots & Content */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
          {/* Recipient Table */}
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">{isEn ? 'Audience Recipients Snapshot' : 'Danh Sách Người Nhận Đã Chốt'}</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {isEn ? 'Resolved members with pre-send consent validation.' : 'Danh sách học viên thỏa mãn điều kiện và đồng ý nhận thông báo.'}
                </p>
              </div>
              <span className="text-xs font-semibold text-[var(--text-muted)]">{recipients.length} {isEn ? 'members' : 'người nhận'}</span>
            </div>

            {recipients.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                {isEn ? 'Audience will be snapshot upon scheduling.' : 'Danh sách người nhận sẽ được chụp lại tự động khi lên lịch gửi.'}
              </div>
            ) : (
              <table className="min-w-full divide-y divide-[var(--border-subtle)] text-left text-xs">
                <thead className="bg-[var(--bg-surface-muted)] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-3">{isEn ? 'Recipient' : 'Người nhận'}</th>
                    <th className="px-4 py-3">{isEn ? 'Type' : 'Phân loại'}</th>
                    <th className="px-4 py-3 text-center">{isEn ? 'Status' : 'Trạng thái'}</th>
                    <th className="px-4 py-3">{isEn ? 'Message ID' : 'Mã tin nhắn'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-secondary)]">
                  {recipients.map((r) => (
                    <tr key={r.id} data-testid={`recipient-row-${r.id}`} className="hover:bg-[var(--bg-surface-hover)]">
                      <td className="px-4 py-3">
                        <span className="font-semibold text-[var(--text-primary)]">{r.destination}</span>
                        <span className="block text-[10px] text-[var(--text-muted)] font-mono">{r.subjectId}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[10px] font-bold text-[var(--text-secondary)]">
                          {r.subjectType}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            ['BOUNCED', 'COMPLAINED', 'FAILED'].includes(r.deliveryStatus ?? '')
                              ? 'bg-[var(--state-danger-bg)] text-[var(--state-danger-text)]'
                              : r.status === 'SENT'
                              ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)]'
                              : r.status === 'SUPPRESSED'
                              ? 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                              : r.status === 'FAILED'
                              ? 'bg-[var(--state-danger-bg)] text-[var(--state-danger-text)]'
                              : r.status === 'CANCELLED'
                              ? 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
                              : 'bg-[var(--state-info-bg)] text-[var(--state-info-text)]'
                          }`}
                        >
                          {getStatusLabel(r.deliveryStatus ?? r.status)}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[10px] text-[var(--text-muted)]">
                        {r.providerMessageId || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Snapshot Panel */}
        <div className="space-y-6">
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-sm space-y-4">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">{isEn ? 'Campaign Configuration' : 'Cấu Hình Chiến Dịch'}</h2>

            <div>
              <span className="block text-xs font-bold text-[var(--text-muted)]">{isEn ? 'Channel' : 'Kênh gửi'}</span>
              <span className="text-xs text-[var(--text-primary)] font-medium">{campaign.channel} ({isEn ? 'Email Only' : 'Chỉ Email'})</span>
            </div>

            <div>
              <span className="block text-xs font-bold text-[var(--text-muted)]">{isEn ? 'Timezone' : 'Múi giờ'}</span>
              <span className="text-xs text-[var(--text-primary)] font-medium">{campaign.timezone}</span>
            </div>

            {campaign.templateSnapshot && (
              <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                <span className="block text-xs font-bold text-[var(--text-primary)]">{isEn ? 'Template Snapshot' : 'Bản chụp mẫu nội dung'}</span>
                <div className="bg-[var(--bg-surface-muted)] p-3 rounded-lg border border-[var(--border-subtle)] text-xs space-y-1">
                  <p className="font-semibold text-[var(--text-primary)]">
                    {isEn ? 'Subject: ' : 'Tiêu đề: '}{String((campaign.templateSnapshot as Record<string, unknown>).subject || '')}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] line-clamp-3">
                    {String((campaign.templateSnapshot as Record<string, unknown>).content || '')}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
