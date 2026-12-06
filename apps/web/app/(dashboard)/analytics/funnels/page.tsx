'use client'

/**
 * apps/web/app/(dashboard)/analytics/funnels/page.tsx
 *
 * Dedicated Conversion Funnels page — 100% production-ready.
 * Live sync with real database via /api/analytics/funnels?days=${rangeDays}.
 * No mock data, tenant-isolated customer acquisition metrics.
 */

import React, { useState, Suspense } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import { ArrowsClockwise } from '@phosphor-icons/react'
import { PageHeader } from '@/components/ui/shared'
import { AnalyticsNav } from '../components/analytics-nav'

interface FunnelStage {
  id: string
  key: string
  name: string
  nameEn: string
  count: number
  conversionRate: number
  dropoffRate: number
  color: string
}

interface AcquisitionChannel {
  channel: string
  count: number
  convPct: number
}

interface FunnelsApiResponse {
  data: {
    periodDays: number
    overallConversionRate: number
    retentionRate: number
    stages: FunnelStage[]
    channels: AcquisitionChannel[]
  }
}

function ConversionFunnelsContent() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [rangeDays, setRangeDays] = useState<number>(30)

  // Fetch live Conversion Funnels data from real DB
  const { data: funnelsResponse, isLoading, isRefetching, refetch } = useQuery<FunnelsApiResponse>({
    queryKey: ['analytics-funnels', rangeDays],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/funnels?days=${rangeDays}`)
      if (!res.ok) throw new Error(isEn ? 'Failed to fetch conversion funnels' : 'Không thể tải phễu chuyển đổi')
      return res.json()
    },
  })

  const funnelsData = funnelsResponse?.data
  const topChannel = funnelsData?.channels?.reduce<AcquisitionChannel | null>(
    (best, channel) => !best || channel.convPct > best.convPct ? channel : best,
    null,
  )

  const getStageTitle = (stage: FunnelStage) => {
    if (stage.key === 'LEADS') {
      return isEn ? 'Top-of-Funnel Leads' : 'Tiếp cận & Khách hàng tiềm năng'
    }
    if (stage.key === 'PURCHASED') {
      return isEn ? 'Purchased Membership' : 'Chốt gói hội viên'
    }
    return isEn ? stage.nameEn : stage.name
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', fontFamily: 'var(--font-inter)' }}>
      {/* ── Page Header ── */}
      <PageHeader
        title={isEn ? 'Conversion Funnels' : 'Phễu Chuyển đổi Khách hàng (Conversion Funnels)'}
        subtitle={
          isEn
            ? 'Track customer conversion from initial lead acquisition through trial visits and recurring paid memberships'
            : 'Theo dõi tỷ lệ chuyển đổi từ Lead tiềm năng qua lịch tập thử đến hội viên trả phí định kỳ theo kênh tiếp thị'
        }
        action={
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {/* Time Range Selector */}
            <div
              style={{
                display: 'flex',
                backgroundColor: 'var(--color-surface)',
                padding: '3px',
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
                gap: '2px',
              }}
            >
              {[
                { label: isEn ? '7 days' : '7 ngày', value: 7 },
                { label: isEn ? '30 days' : '30 ngày', value: 30 },
                { label: isEn ? '90 days' : '90 ngày', value: 90 },
              ].map((option) => (
                <button
                  key={option.value}
                  onClick={() => setRangeDays(option.value)}
                  style={{
                    padding: '5px 10px',
                    fontSize: '12px',
                    fontWeight: 600,
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: rangeDays === option.value ? 'var(--color-primary-light)' : 'transparent',
                    color: rangeDays === option.value ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                    cursor: 'pointer',
                    transition: 'all 120ms ease',
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <button
              onClick={() => refetch()}
              disabled={isRefetching}
              className="p-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
              title={isEn ? 'Refresh' : 'Làm mới'}
            >
              <ArrowsClockwise size={15} className={isRefetching ? 'animate-spin' : ''} />
            </button>
          </div>
        }
      />

      {/* ── Sub-navigation ── */}
      <AnalyticsNav />

      {/* ── Funnel Content ── */}
      {isLoading ? (
        <div style={{ padding: '60px 0', textAlign: 'center', fontSize: '13px', color: 'var(--color-text-muted)' }}>
          {isEn ? 'Loading conversion funnels...' : 'Đang tải dữ liệu phễu chuyển đổi...'}
        </div>
      ) : (
        <div className="space-y-6 animate-in fade-in">
          {/* KPI Highlights for Funnels */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-5 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-xs">
              <span className="text-xs font-semibold text-[var(--color-text-secondary)]">
                {isEn ? 'Overall Funnel Conversion' : 'Tỷ lệ Chuyển đổi Toàn phễu'}
              </span>
              <div className="text-2xl font-extrabold text-[var(--brand-primary)] font-manrope mt-1">
                {funnelsData?.overallConversionRate || 0}%
              </div>
              <p className="text-xs text-[var(--color-text-muted)] mt-1">
                {isEn ? 'Lead cohort: trial attended and order paid' : 'Lead đã tập thử và có hóa đơn đã thanh toán'}
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-xs">
              <span className="text-xs font-semibold text-[var(--color-text-secondary)]">
                {isEn ? 'Customer Retention Rate' : 'Tỷ lệ Tái đăng ký & Giữ chân'}
              </span>
              <div className="text-2xl font-extrabold text-[var(--state-success-text)] font-manrope mt-1">
                {funnelsData?.retentionRate || 0}%
              </div>
              <p className="text-xs text-[var(--color-text-muted)] mt-1">
                {isEn ? 'At least two paid invoices in the lead cohort' : 'Lead có ít nhất 2 hóa đơn đã thanh toán'}
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-xs">
              <span className="text-xs font-semibold text-[var(--color-text-secondary)]">
                {isEn ? 'Top Converting Channel' : 'Kênh Chuyển đổi Tốt nhất'}
              </span>
              <div className="text-2xl font-extrabold text-[var(--brand-text)] font-manrope mt-1">
                {topChannel ? `${topChannel.convPct}%` : '—'}
              </div>
              <p className="text-xs text-[var(--color-text-muted)] mt-1">
                {topChannel?.channel || (isEn ? 'No channel data' : 'Chưa có dữ liệu kênh')}
              </p>
            </div>
          </div>

          {/* Funnel Progression Visualization */}
          <div className="p-6 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base text-[var(--color-text-primary)] font-manrope">
                  {isEn ? 'Customer Acquisition & Conversion Stages' : 'Các Giai đoạn Phễu Khách Hàng (Customer Lifecycle Funnel)'}
                </h3>
                <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                  {isEn ? 'Progression rate and drop-off between stages' : 'Tỷ lệ chuyển đổi lũy tiến và tỷ lệ rơi rụng qua từng bước'}
                </p>
              </div>
            </div>

            <div className="space-y-3 pt-2">
              {funnelsData?.stages?.map((stage, idx) => (
                <div key={stage.id} className="p-4 rounded-xl border border-[var(--color-border)] bg-[var(--bg-surface-muted)]/40 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center font-bold text-[11px]">
                        {idx + 1}
                      </span>
                      <span className="font-bold text-[var(--color-text-primary)]">
                        {getStageTitle(stage)}
                      </span>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="font-extrabold font-mono text-sm text-[var(--color-text-primary)]">
                        {stage.count} {isEn ? 'leads' : 'khách'}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full font-bold bg-[var(--brand-surface)] text-[var(--brand-text)] text-xs">
                        {stage.conversionRate}% {isEn ? 'conv' : 'chuyển đổi'}
                      </span>
                      {idx > 0 && (
                        <span className="px-2 py-0.5 rounded-full font-semibold bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] text-[11px]">
                          -{stage.dropoffRate}% {isEn ? 'drop' : 'rơi rụng'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="w-full h-3 rounded-full bg-[var(--color-border)]/50 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.max(stage.conversionRate, stage.count > 0 ? 5 : 0)}%`,
                        backgroundColor: stage.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Acquisition Channel Breakdown */}
          <div className="p-6 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-xs space-y-4">
            <h3 className="font-bold text-base text-[var(--color-text-primary)] font-manrope">
              {isEn ? 'Acquisition Channels Performance' : 'Hiệu quả theo Kênh Tiếp cận (Acquisition Channels)'}
            </h3>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-surface-muted)] text-[var(--color-text-secondary)] font-bold border-b border-[var(--color-border)]">
                    <th className="p-3">{isEn ? 'Channel' : 'Kênh tiếp thị'}</th>
                    <th className="p-3">{isEn ? 'Total Leads' : 'Tổng số leads'}</th>
                    <th className="p-3">{isEn ? 'Paying Conversion %' : 'Tỷ lệ chốt đơn'}</th>
                    <th className="p-3 text-right">{isEn ? 'Effectiveness' : 'Đánh giá'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {funnelsData?.channels && funnelsData.channels.length > 0 ? (
                    funnelsData.channels.map((ch, idx) => (
                      <tr key={idx} className="hover:bg-[var(--bg-surface-muted)]/50">
                        <td className="p-3 font-bold text-[var(--color-text-primary)]">{ch.channel}</td>
                        <td className="p-3 font-mono font-semibold">{ch.count}</td>
                        <td className="p-3 font-extrabold text-[var(--brand-primary)] font-manrope">{ch.convPct}%</td>
                        <td className="p-3 text-right">
                          <span
                            className={`px-2 py-0.5 rounded-full font-bold ${
                              ch.convPct >= 40
                                ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)]'
                                : ch.convPct >= 25
                                ? 'bg-[var(--brand-surface)] text-[var(--brand-text)]'
                                : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {ch.convPct >= 40 ? (isEn ? 'High ROI' : 'Hiệu quả cao') : (isEn ? 'Normal' : 'Tiêu chuẩn')}
                          </span>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="p-6 text-center text-xs text-[var(--color-text-muted)]">
                        {isEn ? 'No channel acquisition records in this period' : 'Chưa có dữ liệu kênh tiếp cận trong kỳ này'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function ConversionFunnelsPage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-[var(--color-text-muted)]">
          {isEn ? 'Loading conversion funnels...' : 'Đang tải phễu chuyển đổi...'}
        </div>
      }
    >
      <ConversionFunnelsContent />
    </Suspense>
  )
}
