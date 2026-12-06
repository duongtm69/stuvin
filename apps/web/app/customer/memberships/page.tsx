'use client'

import React, { useState, useMemo } from 'react'
import { useLocale } from 'next-intl'
import Image from 'next/image'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  CreditCard,
  Clock,
  Sparkle,
  SpinnerGap,
  Snowflake,
  Play,
  ArrowsClockwise,
  TrendUp,
  Gift,
  CheckCircle,
  Copy,
  QrCode,
  X,
  Buildings,
  ArrowClockwise,
  Tag,
  Check,
  WarningCircle,
  Lightning,
  Infinity as InfinityIcon,
} from '@phosphor-icons/react'

import { CustomerPlanChangeDialog } from '@/components/customer/customer-plan-change-dialog'
import { CustomerCreditPackPurchase, CustomerPackagePurchaseRecovery, type CustomerPurchaseScope } from '@/components/customer/customer-credit-pack-purchase'
import { formatMoney } from '@/lib/money'
import { authClient } from '@/lib/auth-client'

interface RecommendationItem {
  badge: string
  title: string
  description: string
  ctaText: string
  discountPercent?: number
  targetPlan?: string
}

interface ActiveMembershipItem {
  id: string
  memberSubscriptionId?: string | null
  name: string
  type?: string
  status: string
  initialCredits?: number | null
  remainingCredits?: number | null
  startDate?: string | null
  endDate?: string | null
  autoRenew?: boolean
  renewalInterval?: string | null
}

interface CatalogOfferingItem {
  id: string
  name: string
  type: string
  description?: string | null
  price: string
  version: number
  offeringPriceId: string
  currency: string
}

interface ReferralData {
  success?: boolean
  referralCode?: string | null
  referralLink?: string | null
  rewardPolicy?: string | null
  stats?: {
    totalReferred: number
    successfulReferrals: number
    earnedCredits: number
  } | null
}

interface PaymentModalData {
  offeringName: string
  amount: string
  currency: string
  qrUrl: string | null
  bankInfo: {
    bankCode?: string
    bankAccount?: string
    accountName?: string
  } | null
  paymentCode: string
  message: string
  isZeroAmount?: boolean
}

function formatDate(dateStr?: string | null, isVi = true) {
  if (!dateStr) return null
  const d = new Date(dateStr)
  return isNaN(d.getTime())
    ? null
    : d.toLocaleDateString(isVi ? 'vi-VN' : 'en-US', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
}

export default function CustomerMembershipsPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const { data: session, isPending } = authClient.useSession()
  if (isPending) return <p role="status" className="p-6 text-sm text-[var(--text-secondary)]">{isVi ? 'Đang kiểm tra phiên đăng nhập…' : 'Checking your session…'}</p>
  if (!session?.user.id || !session.session.id) return <p role="alert" className="p-6 text-sm text-[var(--text-secondary)]">{isVi ? <>Vui lòng <a href="/login" className="underline">đăng nhập lại</a> để xem gói của bạn.</> : <>Please <a href="/login" className="underline">sign in again</a> to view your memberships.</>}</p>
  const actorScope = JSON.stringify([session.user.id, session.session.id])
  return <CustomerMembershipsContent key={actorScope} actorScope={actorScope} isVi={isVi} />
}

function CustomerMembershipsContent({ actorScope, isVi }: { actorScope: string; isVi: boolean }) {
  const queryClient = useQueryClient()
  const [selectedStudioId, setSelectedStudioId] = useState<string>('all')
  const [catalogFilter, setCatalogFilter] = useState<'ALL' | 'MEMBERSHIP' | 'CREDIT_PACK'>('ALL')
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
  const [actioningId, setActioningId] = useState<string | null>(null)

  // Copy feedback states
  const [copiedRefCode, setCopiedRefCode] = useState(false)
  const [copiedRefLink, setCopiedRefLink] = useState(false)
  const [copiedBankAcc, setCopiedBankAcc] = useState(false)
  const [copiedPaymentCode, setCopiedPaymentCode] = useState(false)

  // Modals
  const [planChangeMembership, setPlanChangeMembership] = useState<ActiveMembershipItem | null>(null)
  const [paymentModal, setPaymentModal] = useState<PaymentModalData | null>(null)
  const [freezeModal, setFreezeModal] = useState<{
    item: ActiveMembershipItem
    action: 'FREEZE' | 'UNFREEZE'
  } | null>(null)

  // 0. Fetch enrolled studios
  const { data: studiosData } = useQuery<{ studios: Array<{ id: string; name: string; slug: string }> }>({
    queryKey: ['customer-membership-studios', actorScope],
    queryFn: async ({ signal }) => {
      try {
        const res = await fetch('/api/customer/studios?purpose=package-purchases', { signal })
        if (!res.ok) return { studios: [] }
        return await res.json()
      } catch {
        return { studios: [] }
      }
    },
    staleTime: 60000,
  })
  const studios = studiosData?.studios || []

  // 1. Fetch active memberships & catalog
  const {
    data,
    isLoading: loadingMemberships,
    error: membershipsError,
    refetch: refetchMemberships,
    isRefetching: refetchingMemberships,
  } = useQuery<{
    success?: boolean
    activeMemberships?: ActiveMembershipItem[]
    catalog?: CatalogOfferingItem[]
    purchaseScope?: CustomerPurchaseScope | null
    purchaseEnabled?: boolean
  }>({
    queryKey: ['customer-memberships', actorScope, selectedStudioId],
    queryFn: async ({ signal }) => {
      const url = selectedStudioId !== 'all'
        ? `/api/customer/memberships?organizationId=${encodeURIComponent(selectedStudioId)}`
        : '/api/customer/memberships'
      const res = await fetch(url, { cache: 'no-store', signal })
      const result = await res.json()
      if (!res.ok) throw new Error(result.error || (isVi ? 'Không thể tải thẻ hội viên. Vui lòng thử lại.' : 'Unable to load memberships. Please try again.'))
      return result
    },
    staleTime: 30000,
  })

  // 2. Fetch referral stats
  const { data: referralData } = useQuery<ReferralData | null>({
    queryKey: ['customer-referral', actorScope, selectedStudioId],
    queryFn: async ({ signal }) => {
      try {
        const url =
          selectedStudioId !== 'all'
            ? `/api/customer/referral?organizationId=${selectedStudioId}`
            : '/api/customer/referral'
        const res = await fetch(url, { signal })
        if (!res.ok) return null
        const json = await res.json()
        if (!json || !json.stats) return null
        return json
      } catch {
        return null
      }
    },
    staleTime: 60000,
  })

  // 3. Fetch personalized growth recommendations
  const { data: growthData } = useQuery<{
    success?: boolean
    recommendations?: RecommendationItem[]
  }>({
    queryKey: ['customer-growth-recommendations', actorScope, selectedStudioId],
    queryFn: async ({ signal }) => {
      try {
        const url =
          selectedStudioId !== 'all'
            ? `/api/customer/growth/recommendations?organizationId=${selectedStudioId}`
            : '/api/customer/growth/recommendations'
        const res = await fetch(url, { signal })
        if (!res.ok) return { recommendations: [] }
        return await res.json()
      } catch {
        return { recommendations: [] }
      }
    },
    staleTime: 60000,
  })

  // Mutations
  const buyMutation = useMutation({
    mutationFn: async ({ offeringId, offeringName, price }: { offeringId: string; offeringName: string; price: string }) => {
      const res = await fetch('/api/customer/memberships/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offeringId, autoRenew: true }),
      })
      if (!res.ok) throw new Error('Buy failed')
      const json = await res.json()
      return { ...json, offeringName, price }
    },
    onSuccess: (resData) => {
      queryClient.invalidateQueries({ queryKey: ['customer-memberships'] })
      queryClient.invalidateQueries({ queryKey: ['customer-growth-recommendations'] })

      if (resData.qrUrl) {
        // Open VietQR payment modal
        setPaymentModal({
          offeringName: resData.offeringName,
          amount: String(resData.totalAmount),
          currency: resData.currency,
          qrUrl: resData.qrUrl,
          bankInfo: resData.bankInfo,
          paymentCode: resData.paymentCode,
          message: resData.message || (isVi ? 'Vui lòng chuyển khoản quét mã VietQR để kích hoạt gói tập.' : 'Please transfer via VietQR to activate your membership.'),
          isZeroAmount: false,
        })
      } else {
        setToast({
          message: resData?.message || (isVi ? 'Đã kích hoạt gói tập thành công!' : 'Membership activated successfully!'),
          type: 'success',
        })
        setTimeout(() => setToast(null), 4000)
      }
    },
    onError: () => {
      setToast({ message: isVi ? 'Không thể xử lý yêu cầu mua gói. Vui lòng thử lại.' : 'Unable to process purchase request. Please try again.', type: 'error' })
      setTimeout(() => setToast(null), 4000)
    },
    onSettled: () => setActioningId(null),
  })

  const freezeMutation = useMutation({
    mutationFn: async ({ entitlementId, action }: { entitlementId: string; action: 'FREEZE' | 'UNFREEZE' }) => {
      const res = await fetch('/api/customer/memberships/freeze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entitlementId, action }),
      })
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        throw new Error(errJson.error || (isVi ? 'Thao tác bảo lưu thất bại' : 'Freeze action failed'))
      }
      return res.json()
    },
    onSuccess: (resData) => {
      setToast({ message: resData?.message || (isVi ? 'Thao tác bảo lưu thành công!' : 'Freeze status updated!'), type: 'success' })
      queryClient.invalidateQueries({ queryKey: ['customer-memberships'] })
      setFreezeModal(null)
      setTimeout(() => setToast(null), 4000)
    },
    onError: (err: Error) => {
      setToast({ message: err.message || (isVi ? 'Không thể thực hiện bảo lưu. Vui lòng thử lại.' : 'Could not update freeze status. Please try again.'), type: 'error' })
      setTimeout(() => setToast(null), 4000)
    },
    onSettled: () => setActioningId(null),
  })

  const autoRenewMutation = useMutation({
    mutationFn: async ({ entitlementId, autoRenew }: { entitlementId: string; autoRenew: boolean }) => {
      const res = await fetch('/api/customer/memberships/auto-renew', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entitlementId, autoRenew }),
      })
      const result = await res.json()
      if (!res.ok) {
        const messages: Record<string, string> = isVi
          ? {
              SUBSCRIPTION_MIGRATION_REQUIRED: 'Studio cần cập nhật thông tin hợp đồng trước khi bật gia hạn. Vui lòng liên hệ studio.',
              SUBSCRIPTION_TERMINAL: 'Gói này đã kết thúc. Vui lòng chọn mua gói mới.',
              PROVIDER_RENEWAL_MANAGEMENT_REQUIRED: 'Vui lòng liên hệ studio để cập nhật gia hạn qua nhà cung cấp thanh toán của gói.',
              SETTLED_PERIOD_REQUIRED: 'Chưa đủ thông tin thanh toán để mở lại gia hạn. Vui lòng liên hệ studio.',
              RENEWAL_REVIEW_REQUIRED: 'Thông tin hóa đơn hoặc giá gói đã thay đổi. Vui lòng liên hệ studio để kiểm tra trước khi bật gia hạn.',
            }
          : {
              SUBSCRIPTION_MIGRATION_REQUIRED: 'The studio needs to update your contract details before enabling auto-renew. Please contact the studio.',
              SUBSCRIPTION_TERMINAL: 'This plan has ended. Please purchase a new plan.',
              PROVIDER_RENEWAL_MANAGEMENT_REQUIRED: 'Please contact the studio to manage renewal through your payment provider.',
              SETTLED_PERIOD_REQUIRED: 'Payment records are incomplete to re-enable auto-renew. Please contact the studio.',
              RENEWAL_REVIEW_REQUIRED: 'Invoice or pricing details have changed. Please contact the studio to review before enabling auto-renew.',
            }
        throw new Error(messages[result.code] || (isVi ? 'Không thể cập nhật gia hạn. Vui lòng liên hệ studio.' : 'Unable to update auto-renew. Please contact the studio.'))
      }
      return result
    },
    onSuccess: (resData) => {
      const reconciliation = resData?.reconciliationInvoiceIds?.length
        ? (isVi ? ' Hóa đơn có giao dịch đang chờ studio đối soát.' : ' An invoice has a transaction pending studio reconciliation.') : ''
      setToast({ message: (resData?.message || (isVi ? 'Đã cập nhật tự động gia hạn!' : 'Auto-renew updated!')) + reconciliation, type: 'success' })
      queryClient.invalidateQueries({ queryKey: ['customer-memberships'] })
      setTimeout(() => setToast(null), 4000)
    },
    onError: (error: Error) => {
      setToast({ message: error.message || (isVi ? 'Không thể cập nhật tự động gia hạn. Vui lòng thử lại.' : 'Could not update auto-renew. Please try again.'), type: 'error' })
      setTimeout(() => setToast(null), 4000)
    },
    onSettled: () => setActioningId(null),
  })

  const activeMemberships = data?.activeMemberships || []
  const catalog = useMemo(() => data?.catalog ?? [], [data?.catalog])
  const recommendations = growthData?.recommendations || []
  const referral = referralData?.stats ? referralData : null

  // Filter catalog
  const filteredCatalog = useMemo(() => {
    if (catalogFilter === 'ALL') return catalog
    return catalog.filter((c) => c.type === catalogFilter)
  }, [catalog, catalogFilter])

  // Aggregate stats
  const activeCount = activeMemberships.filter((m) => m.status === 'ACTIVE').length
  const frozenCount = activeMemberships.filter((m) => m.status === 'FROZEN').length
  const totalRemainingCredits = activeMemberships.reduce((acc, m) => {
    return acc + (m.remainingCredits ?? 0)
  }, 0)

  // Copy helpers
  function copyToClipboard(text: string, setCopied: (v: boolean) => void) {
    if (typeof navigator !== 'undefined' && navigator?.clipboard) {
      navigator.clipboard
        .writeText(text)
        .then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 2500)
        })
        .catch(() => {})
    }
  }

  return (
    <div className="space-y-8 font-inter max-w-6xl mx-auto pb-16">
      {/* ── 1. HEADER & SUMMARY HERO BANNER ── */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 sm:p-8 shadow-[var(--shadow-card)] relative overflow-hidden transition-all">
        {/* Subtle brand glow accent */}
        <div className="absolute top-0 right-0 w-80 h-80 bg-[var(--brand-surface)] rounded-full blur-3xl opacity-50 pointer-events-none -mr-16 -mt-16" />

        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-[var(--text-primary)] font-manrope tracking-tight">
                {isVi ? 'Thẻ Tập & Gói Hội Viên' : 'Memberships & Credit Packs'}
              </h1>
              <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--border-subtle)]">
                <Sparkle size={13} weight="fill" />
                <span>{isVi ? 'Hội viên' : 'Member'}</span>
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed max-w-2xl">
              {isVi
                ? 'Quản lý thời hạn thẻ tập, tính năng bảo lưu, tự động gia hạn và ưu đãi giới thiệu bạn bè nhận thưởng.'
                : 'Manage your pass validity, membership freeze, auto-renewal, and referral rewards.'}
            </p>
          </div>

          {/* Right Controls: Studio Switcher & Refresh */}
          <div className="flex flex-wrap items-center gap-2.5 self-start md:self-center">
            {studios.length > 1 && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xs">
                <Buildings size={15} className="text-[var(--text-muted)]" />
                <select
                  value={selectedStudioId}
                  onChange={(e) => setSelectedStudioId(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-[var(--text-primary)] focus:outline-none cursor-pointer"
                >
                  <option value="all">{isVi ? 'Tất cả studio' : 'All studios'}</option>
                  {studios.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() => refetchMemberships()}
              disabled={refetchingMemberships}
              title={isVi ? 'Làm mới danh sách' : 'Refresh list'}
              className="px-3.5 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
            >
              <ArrowClockwise size={14} className={refetchingMemberships ? 'animate-spin' : ''} />
              <span>{isVi ? 'Đồng bộ' : 'Sync'}</span>
            </button>
          </div>
        </div>

        {/* ── 4 Key Metric Tiles ── */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 mt-6 pt-6 border-t border-[var(--border-subtle)]">
          {/* Tile 1: Active Passes */}
          <div className="p-3.5 rounded-xl bg-[var(--bg-surface-muted)]/50 border border-[var(--border-subtle)] space-y-1">
            <span className="text-[11px] font-medium text-[var(--text-muted)] block">{isVi ? 'Thẻ đang kích hoạt' : 'Active passes'}</span>
            <div className="text-base sm:text-lg font-bold text-[var(--text-primary)] font-manrope flex items-center gap-1.5">
              <span>{activeCount}</span>
              <span className="text-xs font-normal text-[var(--text-muted)]">{isVi ? 'gói hiệu lực' : 'active plans'}</span>
            </div>
          </div>

          {/* Tile 2: Remaining Credits */}
          <div className="p-3.5 rounded-xl bg-[var(--bg-surface-muted)]/50 border border-[var(--border-subtle)] space-y-1">
            <span className="text-[11px] font-medium text-[var(--text-muted)] block">{isVi ? 'Tổng lượt tập còn lại' : 'Remaining credits'}</span>
            <div className="text-base sm:text-lg font-bold text-[var(--brand-text)] font-manrope flex items-center gap-1.5">
              <span>{totalRemainingCredits}</span>
              <span className="text-xs font-normal text-[var(--text-muted)]">{isVi ? 'buổi' : 'credits'}</span>
            </div>
          </div>

          {/* Tile 3: Frozen Passes */}
          <div className="p-3.5 rounded-xl bg-[var(--bg-surface-muted)]/50 border border-[var(--border-subtle)] space-y-1">
            <span className="text-[11px] font-medium text-[var(--text-muted)] block">{isVi ? 'Đang bảo lưu' : 'Frozen'}</span>
            <div className="text-base sm:text-lg font-bold text-[var(--text-primary)] font-manrope flex items-center gap-1.5">
              <span>{frozenCount}</span>
              <span className="text-xs font-normal text-[var(--text-muted)]">{isVi ? 'thẻ tạm dừng' : 'paused passes'}</span>
            </div>
          </div>

          {/* Tile 4: Referral Rewards */}
          <div className="p-3.5 rounded-xl bg-[var(--bg-surface-muted)]/50 border border-[var(--border-subtle)] space-y-1">
            <span className="text-[11px] font-medium text-[var(--text-muted)] block">{isVi ? 'Thưởng giới thiệu' : 'Referral rewards'}</span>
            <div className="text-base sm:text-lg font-bold text-emerald-600 dark:text-emerald-400 font-manrope flex items-center gap-1.5">
              <span>+{referral?.stats?.earnedCredits ?? 0}</span>
              <span className="text-xs font-normal text-[var(--text-muted)]">{isVi ? 'buổi miễn phí' : 'free sessions'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Toast Alert */}
      {toast && (
        <div
          className={`p-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2.5 shadow-sm animate-in fade-in ${
            toast.type === 'success'
              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25'
              : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/25'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle size={18} weight="fill" className="text-emerald-500 shrink-0" />
          ) : (
            <WarningCircle size={18} weight="fill" className="text-rose-500 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* ── 2. PERSONALIZED GROWTH & RETENTION RECOMMENDATIONS ── */}
      {recommendations.length > 0 && (
        <div className="space-y-3.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
            <Sparkle size={15} weight="fill" />
            <span>{isVi ? 'Gợi Ý Dành Riêng Cho Bạn' : 'Recommended For You'}</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {recommendations.map((rec, idx: number) => {
              const matchedOffering = catalog[0]
              return (
                <div
                  key={idx}
                  className="p-5 rounded-2xl border border-amber-500/30 bg-[var(--bg-surface)] hover:border-amber-500/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[var(--shadow-card)] transition-all"
                >
                  <div className="space-y-1.5">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                      <Lightning size={12} weight="fill" />
                      <span>{rec.badge}</span>
                    </span>
                    <h4 className="font-bold text-[var(--text-primary)] text-sm font-manrope">{rec.title}</h4>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{rec.description}</p>
                  </div>

                  {matchedOffering && (
                    <button
                      type="button"
                      onClick={() => {
                        setActioningId('rec_' + idx)
                        buyMutation.mutate({
                          offeringId: matchedOffering.id,
                          offeringName: matchedOffering.name,
                          price: matchedOffering.price,
                        })
                      }}
                      disabled={actioningId === 'rec_' + idx}
                      className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shrink-0 transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                    >
                      {actioningId === 'rec_' + idx ? (
                        <SpinnerGap size={14} className="animate-spin" />
                      ) : (
                        <TrendUp size={14} weight="bold" />
                      )}
                      <span>{rec.ctaText}</span>
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {planChangeMembership ? (
        <CustomerPlanChangeDialog key={planChangeMembership.id} entitlementId={planChangeMembership.id}
          membershipName={planChangeMembership.name} onClose={() => setPlanChangeMembership(null)} />
      ) : null}

      {/* ── 3. ACTIVE MEMBERSHIPS & PASSES ── */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CreditCard size={18} className="text-[var(--brand-text)]" />
            <h2 className="text-base font-bold text-[var(--text-primary)] font-manrope">{isVi ? 'Thẻ và đơn mua gói' : 'Passes & Subscriptions'}</h2>
          </div>
          <span className="text-xs text-[var(--text-muted)] font-medium">
            {isVi ? `${activeMemberships.length} thẻ trong hồ sơ` : `${activeMemberships.length} passes on file`}
          </span>
        </div>

        {loadingMemberships ? (
          <div className="p-12 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col justify-center items-center gap-3 text-[var(--text-muted)]">
            <SpinnerGap size={24} className="animate-spin text-[var(--brand-primary)]" />
            <span className="text-xs">{isVi ? 'Đang tải thẻ tập...' : 'Loading passes...'}</span>
          </div>
        ) : membershipsError ? (
          <div role="alert" className="p-6 rounded-2xl border border-red-500/30 text-[var(--text-primary)]">
            <p>{membershipsError.message}</p>
            <button type="button" onClick={() => void refetchMemberships()} className="mt-3 underline">{isVi ? 'Tải lại danh sách thẻ' : 'Reload passes'}</button>
          </div>
        ) : activeMemberships.length === 0 ? (
          <div className="p-8 sm:p-12 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-center shadow-[var(--shadow-card)] space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center mx-auto border border-[var(--border-default)]">
              <CreditCard size={24} />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-[var(--text-primary)] font-manrope">
              {isVi ? 'Bạn chưa có thẻ hội viên hoặc gói tập đang hiệu lực' : 'You have no active memberships or credit packs'}
            </h3>
            <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto leading-relaxed">
              {isVi
                ? 'Khám phá danh sách các gói tập phổ biến bên dưới để đăng ký và bắt đầu tập luyện ngay hôm nay.'
                : 'Explore popular plans below to subscribe and start training today.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {activeMemberships.map((m) => {
              const isFrozen = m.status === 'FROZEN'
              const isActive = m.status === 'ACTIVE'
              const canManage = data?.purchaseEnabled !== false && (isActive || isFrozen)
              const statusMap: Record<string, string> = isVi
                ? { TRIAL: 'ĐANG DÙNG THỬ', PAUSED: 'TẠM DỪNG', ACTIVE: 'ĐANG HIỆU LỰC', FROZEN: 'ĐANG BẢO LƯU', PENDING: 'CHỜ KÍCH HOẠT', EXPIRED: 'ĐÃ HẾT HẠN', EXHAUSTED: 'ĐÃ HẾT LƯỢT', CANCELLED: 'ĐÃ HỦY', REVOKED: 'ĐÃ THU HỒI' }
                : { TRIAL: 'TRIAL', PAUSED: 'PAUSED', ACTIVE: 'ACTIVE', FROZEN: 'FROZEN', PENDING: 'PENDING', EXPIRED: 'EXPIRED', EXHAUSTED: 'EXHAUSTED', CANCELLED: 'CANCELLED', REVOKED: 'REVOKED' }
              const statusLabel = statusMap[m.status] ?? (isVi ? 'CẦN KIỂM TRA' : 'NEEDS REVIEW')
              const formattedStartDate = formatDate(m.startDate, isVi)
              const formattedEndDate = formatDate(m.endDate, isVi)
              const isUnlimited = m.remainingCredits === null || m.remainingCredits === undefined

              return (
                <div
                  key={m.id}
                  className={`p-6 rounded-2xl border flex flex-col justify-between space-y-5 transition-all shadow-[var(--shadow-card)] relative overflow-hidden ${
                    isFrozen
                      ? 'border-blue-500/40 bg-[var(--bg-surface)] hover:border-blue-500/60'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {/* Decorative corner pill accent */}
                  <div
                    className={`absolute top-0 right-0 w-32 h-32 rounded-full blur-2xl opacity-20 pointer-events-none -mr-10 -mt-10 ${
                      isFrozen ? 'bg-blue-500' : 'bg-[var(--brand-primary)]'
                    }`}
                  />

                  <div className="space-y-3 relative">
                    {/* Header Row: Status badge & Pass Type */}
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                          isFrozen
                            ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30'
                            : isActive ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25' : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-default)]'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${isFrozen ? 'bg-blue-500' : isActive ? 'bg-emerald-500' : 'bg-[var(--text-muted)]'}`}
                        />
                        <span>{statusLabel}</span>
                      </span>

                      <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                        {m.type === 'MEMBERSHIP'
                          ? (isVi ? 'Gói tháng' : 'Membership')
                          : m.type === 'CREDIT_PACK'
                            ? (isVi ? 'Gói lượt' : 'Credit Pack')
                            : (isVi ? 'Thẻ tập' : 'Pass')}
                      </span>
                    </div>

                    {/* Title */}
                    <h3 className="text-lg font-extrabold text-[var(--text-primary)] font-manrope tracking-tight">
                      {m.name}
                    </h3>

                    {/* Validity Period */}
                    <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                      <Clock size={14} className="text-[var(--text-muted)] shrink-0" />
                      <span>
                        {m.status === 'PENDING' ? (isVi ? 'Thời hạn bắt đầu khi gói được kích hoạt' : 'Validity begins upon activation') : <>
                          {formattedStartDate ? (isVi ? `Từ ${formattedStartDate}` : `From ${formattedStartDate}`) : (isVi ? 'Chưa có ngày bắt đầu' : 'No start date')}
                          {formattedEndDate ? (isVi ? ` đến ${formattedEndDate}` : ` to ${formattedEndDate}`) : formattedStartDate ? (isVi ? ' (Không thời hạn)' : ' (No expiry)') : ''}
                        </>}
                      </span>
                    </div>

                    {/* Credit Counter */}
                    <div className="p-3.5 rounded-xl bg-[var(--bg-surface-muted)]/60 border border-[var(--border-subtle)] space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[var(--text-secondary)] font-medium">{isVi ? 'Lượt tập khả dụng:' : 'Available credits:'}</span>
                        {isUnlimited ? (
                          <span className="font-bold text-[var(--brand-text)] flex items-center gap-1">
                            <InfinityIcon size={15} weight="bold" />
                            <span>{isVi ? 'Không giới hạn (Unlimited)' : 'Unlimited'}</span>
                          </span>
                        ) : (
                          <span className="font-bold text-[var(--text-primary)] font-manrope">
                            <span className="text-base text-[var(--brand-text)]">{m.remainingCredits}</span>
                            {m.initialCredits ? ` / ${m.initialCredits}` : ''} {isVi ? 'lượt' : 'credits'}
                          </span>
                        )}
                      </div>

                      {!isUnlimited && m.initialCredits && m.initialCredits > 0 && (
                        <div className="w-full bg-[var(--border-default)] h-1.5 rounded-full overflow-hidden">
                          <div
                            className="bg-[var(--brand-primary)] h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${Math.min(100, Math.max(0, ((m.remainingCredits ?? 0) / m.initialCredits) * 100))}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Actions & Auto-Renew Switch */}
                  <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs relative">
                    {/* Auto-renew button */}
                    {m.type === 'MEMBERSHIP' && m.memberSubscriptionId && canManage ? <button
                      type="button"
                      disabled={autoRenewMutation.isPending}
                      aria-pressed={!!m.autoRenew}
                      onClick={() =>
                        autoRenewMutation.mutate({ entitlementId: m.id, autoRenew: !m.autoRenew })
                      }
                      className={`px-3 py-1.5 rounded-xl font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                        m.autoRenew
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                          : 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-[var(--border-default)]'
                      }`}
                    >
                      <ArrowsClockwise size={13} weight="bold" />
                      <span>{isVi ? `Tự động gia hạn: ${m.autoRenew ? 'BẬT' : 'TẮT'}` : `Auto-renew: ${m.autoRenew ? 'ON' : 'OFF'}`}</span>
                    </button> : null}

                    {m.type === 'MEMBERSHIP' && canManage ? (
                      <button type="button" onClick={() => setPlanChangeMembership(m)}
                        className="px-3 py-1.5 rounded-xl border border-[var(--border-default)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] font-semibold">
                        {isVi ? 'Đổi gói / Xem lịch đổi' : 'Change plan / Schedule'}
                      </button>
                    ) : null}

                    {/* Freeze / Unfreeze Button */}
                    {canManage ? <div>
                      {isFrozen ? (
                        <button
                          type="button"
                          onClick={() => setFreezeModal({ item: m, action: 'UNFREEZE' })}
                          className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
                        >
                          <Play size={13} weight="fill" />
                          <span>{isVi ? 'Mở lại thẻ' : 'Unfreeze pass'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setFreezeModal({ item: m, action: 'FREEZE' })}
                          className="px-3.5 py-1.5 rounded-xl border border-blue-500/30 bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 font-semibold transition-all flex items-center gap-1.5 cursor-pointer"
                        >
                          <Snowflake size={13} weight="bold" />
                          <span>{isVi ? 'Bảo lưu' : 'Freeze'}</span>
                        </button>
                      )}
                    </div> : null}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* ── 4. REFERRAL REWARD CARD ── */}
      {referral && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 sm:p-7 shadow-[var(--shadow-card)] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--brand-text)] uppercase tracking-wider">
                <Gift size={16} weight="fill" />
                <span>{isVi ? 'Chương Trình Giới Thiệu Bạn Bè' : 'Refer a Friend Program'}</span>
              </div>
              <h3 className="text-base sm:text-lg font-bold text-[var(--text-primary)] font-manrope">
                {referral.rewardPolicy || (isVi ? 'Giới thiệu bạn bè cùng tập — Nhận thưởng 2 buổi miễn phí' : 'Invite friends to train — Earn 2 free sessions')}
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                {isVi ? 'Đã giới thiệu:' : 'Invited:'}{' '}
                <strong className="text-[var(--text-primary)] font-semibold">
                  {referral.stats?.totalReferred ?? 0}
                </strong>{' '}
                {isVi ? 'bạn bè' : 'friends'} &bull; {isVi ? 'Thành công:' : 'Successful:'}{' '}
                <strong className="text-[var(--text-primary)] font-semibold">
                  {referral.stats?.successfulReferrals ?? 0}
                </strong>{' '}
                &bull; {isVi ? 'Thưởng nhận được:' : 'Rewards earned:'}{' '}
                <strong className="text-emerald-600 dark:text-emerald-400 font-bold">
                  {referral.stats?.earnedCredits ?? 0} {isVi ? 'buổi tập' : 'sessions'}
                </strong>
              </p>
            </div>

            {/* Referral Code & Copy Actions */}
            {referral.referralCode && (
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--bg-surface-muted)] text-[var(--text-primary)] font-mono text-xs font-bold border border-[var(--border-default)]">
                  <span>{referral.referralCode}</span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(referral.referralCode!, setCopiedRefCode)}
                    title={isVi ? 'Sao chép mã' : 'Copy code'}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {copiedRefCode ? (
                      <Check size={14} className="text-emerald-500" />
                    ) : (
                      <Copy size={14} />
                    )}
                  </button>
                </div>

                {referral.referralLink && (
                  <button
                    type="button"
                    onClick={() => copyToClipboard(referral.referralLink!, setCopiedRefLink)}
                    className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm cursor-pointer"
                  >
                    {copiedRefLink ? <CheckCircle size={15} weight="fill" /> : <Copy size={15} />}
                    <span>{copiedRefLink ? (isVi ? 'Đã sao chép link!' : 'Link copied!') : (isVi ? 'Copy link mời' : 'Copy invite link')}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── 5. OFFERINGS CATALOG ── */}
      {data?.purchaseEnabled === false ? <p role="status" className="rounded-xl border border-[var(--border-default)] p-4 text-sm text-[var(--text-secondary)]">{isVi ? 'Studio đang tạm dừng mua gói trực tuyến. Bạn vẫn có thể xem thẻ và kiểm tra các đơn đã gửi.' : 'Online package purchases are currently paused by this studio. You can still view your passes and check submitted orders.'}</p> : null}
      {data?.purchaseScope ? <CustomerPackagePurchaseRecovery scope={data.purchaseScope} catalogIds={catalog.map(offering => offering.id)} /> : null}
      {catalog.length > 0 && (
        <div className="space-y-4 pt-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Tag size={18} className="text-[var(--brand-text)]" />
              <h2 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                {isVi ? 'Gói Tập & Thẻ Hội Viên Phổ Biến' : 'Popular Plans & Memberships'}
              </h2>
            </div>

            {/* Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              {(
                [
                  { id: 'ALL', label: isVi ? 'Tất cả gói' : 'All plans' },
                  { id: 'MEMBERSHIP', label: isVi ? 'Thẻ hội viên' : 'Memberships' },
                  { id: 'CREDIT_PACK', label: isVi ? 'Gói lượt tập' : 'Credit packs' },
                ] as const
              ).map((tab) => {
                const active = catalogFilter === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCatalogFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                      active
                        ? 'bg-[var(--brand-primary)] text-white font-semibold shadow-2xs'
                        : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
            {filteredCatalog.map((cat) => (
              <div
                key={cat.id}
                className="bg-[var(--bg-surface)] border border-[var(--border-default)] hover:border-[var(--brand-primary)] rounded-2xl p-6 flex flex-col justify-between space-y-5 transition-all shadow-[var(--shadow-card)] group"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--border-subtle)]">
                      {cat.type === 'MEMBERSHIP' ? (isVi ? 'Hội viên' : 'Membership') : (isVi ? 'Gói lượt' : 'Credit Pack')}
                    </span>
                    <Sparkle size={16} className="text-[var(--brand-text)] opacity-60 group-hover:opacity-100 transition-opacity" />
                  </div>

                  <div>
                    <h3 className="font-bold text-[var(--text-primary)] text-base font-manrope">{cat.name}</h3>
                    {cat.description && (
                      <p className="text-xs text-[var(--text-secondary)] mt-1 line-clamp-2 leading-relaxed">
                        {cat.description}
                      </p>
                    )}
                  </div>

                  <div className="pt-2">
                    <div className="text-2xl font-extrabold text-[var(--text-primary)] font-manrope tracking-tight">
                      {formatMoney(cat.price, cat.currency)}
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {cat.type === 'MEMBERSHIP' ? (isVi ? '/ chu kỳ thanh toán' : '/ billing cycle') : (isVi ? '/ trọn gói' : '/ package')}
                    </span>
                  </div>
                </div>

                {cat.type === 'CREDIT_PACK' ? data?.purchaseScope ? <CustomerCreditPackPurchase key={JSON.stringify([data.purchaseScope, cat.id])} scope={data.purchaseScope} offering={cat} /> : <p className="text-sm text-[var(--text-secondary)]">{isVi ? 'Vui lòng chọn hồ sơ tại studio để mua gói.' : 'Please select a studio profile to purchase this package.'}</p> : <button
                  type="button"
                  onClick={() => {
                    setActioningId(cat.id)
                    buyMutation.mutate({
                      offeringId: cat.id,
                      offeringName: cat.name,
                      price: cat.price,
                    })
                  }}
                  disabled={actioningId === cat.id}
                  className="w-full py-2.5 px-4 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-bold transition-all text-center flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
                >
                  {actioningId === cat.id ? (
                    <>
                      <SpinnerGap size={14} className="animate-spin" />
                      <span>{isVi ? 'Đang xử lý...' : 'Processing...'}</span>
                    </>
                  ) : (
                    <span>{isVi ? 'Đăng ký gói này' : 'Subscribe to this plan'}</span>
                  )}
                </button>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── 6. VIETQR PAYMENT MODAL ── */}
      {paymentModal && (
        <div className="fixed inset-y-0 inset-x-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl max-w-md w-full p-6 sm:p-7 shadow-[var(--shadow-floating)] space-y-5 animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center">
                  <QrCode size={18} weight="bold" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                    {isVi ? 'Thanh Toán Kích Hoạt Gói' : 'Activate Package Payment'}
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)]">{paymentModal.offeringName}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setPaymentModal(null)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* QR Image Box */}
            {paymentModal.qrUrl ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-white border border-[var(--border-default)] flex flex-col items-center justify-center shadow-xs">
                  <Image unoptimized width={224} height={224}
                    src={paymentModal.qrUrl}
                    alt="VietQR Code"
                    className="w-56 h-56 object-contain rounded-lg"
                  />
                  <span className="text-[11px] text-slate-500 mt-2 font-medium">
                    {isVi ? 'Quét mã bằng ứng dụng Ngân hàng hoặc Ví điện tử' : 'Scan with your Banking app or E-wallet'}
                  </span>
                </div>

                {/* Bank Transfer Details */}
                <div className="space-y-2.5 p-3.5 rounded-xl bg-[var(--bg-surface-muted)] text-xs border border-[var(--border-subtle)]">
                  {paymentModal.bankInfo?.bankCode && (
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-secondary)]">{isVi ? 'Ngân hàng:' : 'Bank:'}</span>
                      <span className="font-bold text-[var(--text-primary)]">{paymentModal.bankInfo.bankCode}</span>
                    </div>
                  )}

                  {paymentModal.bankInfo?.bankAccount && (
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-secondary)]">{isVi ? 'Số tài khoản:' : 'Account number:'}</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-[var(--text-primary)]">
                          {paymentModal.bankInfo.bankAccount}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(paymentModal.bankInfo!.bankAccount!, setCopiedBankAcc)}
                          className="text-[var(--brand-text)] hover:underline cursor-pointer"
                        >
                          {copiedBankAcc ? <Check size={13} /> : <Copy size={13} />}
                        </button>
                      </div>
                    </div>
                  )}

                  {paymentModal.bankInfo?.accountName && (
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-secondary)]">{isVi ? 'Chủ tài khoản:' : 'Account holder:'}</span>
                      <span className="font-semibold text-[var(--text-primary)] uppercase">
                        {paymentModal.bankInfo.accountName}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">{isVi ? 'Số tiền:' : 'Amount:'}</span>
                    <span className="font-extrabold text-emerald-600 dark:text-emerald-400 text-sm font-manrope">
                      {formatMoney(paymentModal.amount, paymentModal.currency)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-[var(--border-default)]">
                    <span className="text-[var(--text-secondary)]">{isVi ? 'Nội dung chuyển khoản:' : 'Transfer note:'}</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold text-[var(--brand-text)] bg-[var(--brand-surface)] px-2 py-0.5 rounded-md">
                        {paymentModal.paymentCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(paymentModal.paymentCode, setCopiedPaymentCode)}
                        className="text-[var(--brand-text)] hover:underline cursor-pointer"
                      >
                        {copiedPaymentCode ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs">
                {paymentModal.message}
              </div>
            )}

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPaymentModal(null)}
                className="w-full py-2.5 px-4 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-bold transition-all text-center cursor-pointer shadow-sm"
              >
                {isVi ? 'Tôi đã hoàn tất chuyển khoản' : 'I have completed the transfer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 7. FREEZE / UNFREEZE CONFIRMATION MODAL ── */}
      {freezeModal && (
        <div className="fixed inset-y-0 inset-x-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl max-w-sm w-full p-6 shadow-[var(--shadow-floating)] space-y-4 animate-in zoom-in-95">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                  freezeModal.action === 'FREEZE'
                    ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                    : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {freezeModal.action === 'FREEZE' ? (
                  <Snowflake size={22} weight="bold" />
                ) : (
                  <Play size={22} weight="fill" />
                )}
              </div>
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                  {freezeModal.action === 'FREEZE'
                    ? (isVi ? 'Xác Nhận Bảo Lưu Thẻ' : 'Confirm Pass Freeze')
                    : (isVi ? 'Xác Nhận Mở Lại Thẻ' : 'Confirm Unfreeze Pass')}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">{freezeModal.item.name}</p>
              </div>
            </div>

            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {freezeModal.action === 'FREEZE'
                ? (isVi
                    ? 'Khi bảo lưu, thời hạn thẻ tập sẽ tạm dừng. Ngày hết hạn của gói sẽ được tự động cộng thêm số ngày bảo lưu khi bạn mở lại thẻ.'
                    : 'When frozen, your membership validity is paused. Your expiry date will automatically extend by the frozen duration when you resume.')
                : (isVi
                    ? 'Thẻ tập sẽ được kích hoạt lại ngay lập tức. Hạn sử dụng sẽ được gia hạn thêm tương ứng với thời gian đã bảo lưu.'
                    : 'Your pass will be reactivated immediately, and its expiration date will be extended for the time it was frozen.')}
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setFreezeModal(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] text-xs font-semibold cursor-pointer"
              >
                {isVi ? 'Hủy bỏ' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActioningId(freezeModal.item.id)
                  freezeMutation.mutate({
                    entitlementId: freezeModal.item.id,
                    action: freezeModal.action,
                  })
                }}
                disabled={actioningId === freezeModal.item.id}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white transition-all cursor-pointer shadow-sm flex items-center gap-1.5 ${
                  freezeModal.action === 'FREEZE'
                    ? 'bg-blue-600 hover:bg-blue-500'
                    : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                {actioningId === freezeModal.item.id && (
                  <SpinnerGap size={14} className="animate-spin" />
                )}
                <span>
                  {freezeModal.action === 'FREEZE'
                    ? (isVi ? 'Xác nhận bảo lưu' : 'Confirm freeze')
                    : (isVi ? 'Mở lại thẻ ngay' : 'Unfreeze now')}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
