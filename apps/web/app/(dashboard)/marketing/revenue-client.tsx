'use client'

import React from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import { formatMoney } from '@/lib/money'
import {
  CurrencyCircleDollar,
  TrendUp,
  Trophy,
  ChartLineUp,
  Sparkle,
  SpinnerGap,
} from '@phosphor-icons/react'

interface TopCustomerItem {
  customerId: string
  name: string
  activePlan: string | null
  attendanceCount: number
  totalSpent: string
  segment: string | null
  healthScore: number | null
}

interface SalesOpportunityItem {
  id: string
  customerId: string
  customerName: string
  type: string
  triggerReason: string
  suggestedPitch: string
  ctaText: string
}

export function RevenueIntelligenceDashboard() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const { data: revData, isLoading: loadingRev, isError: revenueError } = useQuery({
    queryKey: ['revenue-intelligence'],
    queryFn: async () => {
      const res = await fetch('/api/revenue/intelligence')
      if (!res.ok) throw new Error(isEn ? 'Could not load revenue data' : 'Không thể tải dữ liệu doanh thu')
      return res.json()
    },
  })

  const { data: aiSummaryData, isLoading: loadingAI, isError: aiSummaryError } = useQuery({
    queryKey: ['ai-customer-success-summary'],
    queryFn: async () => {
      const res = await fetch('/api/ai/customer-success/daily-summary')
      if (!res.ok) throw new Error(isEn ? 'Could not load customer success data' : 'Không thể tải dữ liệu chăm sóc học viên')
      return res.json()
    },
  })

  const money = (value: string | null | undefined) =>
    value == null || !revData?.currency
      ? '—'
      : formatMoney(value, revData.currency, locale)
  const topCustomers = revData?.topCustomers || []
  const salesOpportunities = aiSummaryData?.salesOpportunities || []

  return (
    <div className="space-y-6">
      {/* AI Daily Executive Briefing Header Banner */}
      <div className="p-6 rounded-2xl border border-[var(--brand-primary)]/30 bg-gradient-to-r from-[var(--brand-primary)]/10 via-[var(--bg-surface)] to-[var(--bg-surface)] space-y-3">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-[var(--brand-primary)]/20 text-[var(--brand-primary)]">
            <Sparkle size={18} weight="fill" />
          </div>
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--brand-primary)]">Customer Success & Revenue Pulse</span>
        </div>
        <h3 className="text-lg font-bold text-[var(--text-primary)]">
          {aiSummaryError
            ? (isEn ? 'Could not load customer success data.' : 'Không thể tải dữ liệu chăm sóc học viên.')
            : aiSummaryData?.executiveHeadline || (isEn ? 'No customer success summary yet.' : 'Chưa có dữ liệu tổng hợp chăm sóc học viên.')}
        </h3>
        <p className="text-xs text-[var(--text-secondary)]">
          {isEn
            ? 'Computed from recorded payments, active member rights, attendance, and recent customer health scores.'
            : 'Tổng hợp từ thanh toán, quyền lợi hội viên, điểm danh và điểm sức khỏe khách hàng đã lưu.'}
        </p>
      </div>

      {revenueError && (
        <p role="alert" className="text-sm text-rose-600">
          {isEn ? 'Could not load revenue metrics.' : 'Không thể tải chỉ số doanh thu.'}
        </p>
      )}

      {(revData?.lifetimeCashReviewCount ?? 0) > 0 && (
        <p role="status" className="text-sm text-amber-600">
          {isEn ? 'Customer spending rankings are unavailable while historical receipts and refunds need reconciliation.' : 'Chưa thể xếp hạng chi tiêu khách hàng khi lịch sử thu và hoàn tiền còn cần đối soát.'}
        </p>
      )}

      {/* Recorded revenue and membership counts */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">{isEn ? 'Monthly Recurring Revenue (MRR)' : 'Doanh Thu Định Kỳ Tháng (MRR)'}</p>
            <p className="text-2xl font-extrabold text-teal-500 mt-1">
              {money(revData?.mrr)}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              ARR: {money(revData?.arr)}
              {(revData?.unpricedSubscriptionCount ?? 0) > 0 && (
                <span className="block text-amber-600">
                  {isEn ? `${revData.unpricedSubscriptionCount} contracts missing prices` : `${revData.unpricedSubscriptionCount} hợp đồng thiếu giá`}
                </span>
              )}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-teal-500/10 text-teal-500 flex items-center justify-center">
            <CurrencyCircleDollar size={22} weight="duotone" />
          </div>
        </div>

        <div className="p-5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">{isEn ? 'Net receipts · last 30 days' : 'Tiền thực thu · 30 ngày qua'}</p>
            <p className="text-2xl font-extrabold text-indigo-500 mt-1">
              {loadingRev || revenueError ? '—' : money(revData?.totalRevenueLast30Days)}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {isEn ? 'Receipts minus refunds, plus returned refunds, at their recorded times' : 'Khoản thu trừ hoàn tiền, cộng khoản hoàn được trả lại theo thời điểm ghi nhận'}
              {(revData?.cashReportReviewCount ?? 0) > 0 && (
                <span role="status" className="block text-amber-600">
                  {isEn ? `${revData.cashReportReviewCount} records need reconciliation before net receipts can be confirmed` : `${revData.cashReportReviewCount} bản ghi cần đối soát trước khi xác nhận thu ròng`}
                </span>
              )}
              {(revData?.excludedNonCashPaymentsLast30DaysCount ?? 0) > 0 && (
                <span className="block text-[var(--text-secondary)]">
                  {isEn ? 'Gift card spending is excluded from new cash receipts.' : 'Lượt chi từ thẻ quà tặng không tính vào tiền mới thu.'}
                </span>
              )}
              {(revData?.excludedPaymentsLast30DaysCount ?? 0) > 0 && (
                <span className="block text-amber-600">
                  {isEn ? `${revData.excludedPaymentsLast30DaysCount} payments in another or unknown currency were excluded` : `${revData.excludedPaymentsLast30DaysCount} giao dịch khác hoặc thiếu đơn vị tiền đã loại trừ`}
                </span>
              )}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center">
            <ChartLineUp size={22} weight="duotone" />
          </div>
        </div>

        <div className="p-5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">{isEn ? 'Active members' : 'Hội viên đang hoạt động'}</p>
            <p className="text-2xl font-extrabold text-rose-500 mt-1">{loadingRev || revenueError ? '—' : revData?.activeMembersCount}</p>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {isEn ? 'Unique customers with a valid active entitlement' : 'Số khách hàng riêng biệt có quyền lợi còn hiệu lực'}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center">
            <Trophy size={22} weight="duotone" />
          </div>
        </div>

        <div className="p-5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">{isEn ? 'New customer profiles · 30 days' : 'Hồ sơ khách hàng mới · 30 ngày'}</p>
            <p className="text-2xl font-extrabold text-emerald-500 mt-1">{loadingRev || revenueError ? '—' : revData?.newCustomersLast30DaysCount}</p>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {isEn ? 'Created customer profiles, excluding deleted records' : 'Hồ sơ được tạo, không tính hồ sơ đã xóa'}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
            <TrendUp size={22} weight="duotone" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top High-LTV Customers */}
        <div className="p-6 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Trophy size={18} className="text-amber-500" weight="fill" />
              <span>{isEn ? 'Top LTV & Highest Contributing Clients' : 'Top Khách Hàng Đóng Góp Doanh Thu & Gắn Kết'}</span>
            </h3>
            <span className="text-xs text-[var(--text-secondary)]">{isEn ? 'Ranked by lifetime value' : 'Xếp hạng theo LTV'}</span>
          </div>

          {loadingRev ? (
            <div className="p-8 flex justify-center text-xs text-[var(--text-secondary)] gap-2">
              <SpinnerGap size={16} className="animate-spin text-teal-500" />
              <span>{isEn ? 'Loading ranking roster...' : 'Đang tải bảng xếp hạng...'}</span>
            </div>
          ) : revenueError ? (
            <div className="p-8 text-center text-xs text-rose-600">{isEn ? 'Could not load customer ranking.' : 'Không thể tải xếp hạng khách hàng.'}</div>
          ) : topCustomers.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--text-secondary)]">{isEn ? 'No transaction records found.' : 'Chưa có dữ liệu giao dịch.'}</div>
          ) : (
            <div className="divide-y divide-[var(--border-default)]">
              {(topCustomers as TopCustomerItem[]).slice(0, 5).map((c, idx: number) => (
                <div key={c.customerId} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-7 h-7 rounded-full bg-[var(--bg-surface-muted)] text-[var(--text-primary)] text-xs font-bold flex items-center justify-center">
                      #{idx + 1}
                    </div>
                    <div>
                      <p className="font-bold text-xs text-[var(--text-primary)]">{c.name}</p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {c.activePlan ?? (isEn ? 'No active plan' : 'Chưa có gói hiệu lực')} &bull; {c.attendanceCount} {isEn ? 'visits completed' : 'buổi đã tập'}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-xs text-teal-500">{money(c.totalSpent)}</p>
                    {c.segment && c.healthScore != null && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-teal-500/10 text-teal-500">
                        {c.segment} ({c.healthScore} pts)
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* AI Sales & Upsell Opportunities */}
        <div className="p-6 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Sparkle size={18} className="text-indigo-500" weight="fill" />
              <span>{isEn ? 'Customer Follow-up Opportunities' : 'Cơ hội tư vấn từ dữ liệu học viên'}</span>
            </h3>
            <span className="text-xs text-emerald-500 font-semibold">{salesOpportunities.length} {isEn ? 'opportunities' : 'cơ hội'}</span>
          </div>

          {loadingAI ? (
            <div className="p-8 flex justify-center text-xs text-[var(--text-secondary)] gap-2">
              <SpinnerGap size={16} className="animate-spin text-indigo-500" />
              <span>{isEn ? 'Loading follow-up opportunities...' : 'Đang tải cơ hội tư vấn...'}</span>
            </div>
          ) : aiSummaryError ? (
            <div className="p-8 text-center text-xs text-rose-600">{isEn ? 'Could not load opportunities.' : 'Không thể tải cơ hội tư vấn.'}</div>
          ) : salesOpportunities.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--text-secondary)]">{isEn ? 'No new sales opportunities detected.' : 'Không có cơ hội mới.'}</div>
          ) : (
            <div className="space-y-3">
              {(salesOpportunities as SalesOpportunityItem[]).slice(0, 4).map((opp) => (
                <div
                  key={opp.id}
                  className="p-3.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)] flex items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xs text-[var(--text-primary)]">{opp.customerName}</span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-500/15 text-indigo-400">
                        {opp.type === 'PASS_UPSELL' ? (isEn ? 'Pass renewal' : 'Gia hạn gói') : (isEn ? 'Trial follow-up' : 'Sau buổi tập thử')}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">{opp.triggerReason}</p>
                    <p className="text-[11px] text-teal-500 font-medium">{opp.suggestedPitch}</p>
                  </div>
                  <Link href={`/customers/${opp.customerId}`} className="shrink-0 px-2.5 py-1 rounded-lg bg-[var(--brand-primary)] text-white text-[11px] font-semibold hover:opacity-90 transition-opacity">
                    {isEn ? 'Open profile' : opp.ctaText}
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
