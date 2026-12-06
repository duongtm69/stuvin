'use client'

import React, { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import Link from 'next/link'
import {
  ShareNetwork,
  Copy,
  Check,
  ArrowSquareOut,
  Users,
  Gift,
  Gear,
  CircleNotch,
  Sparkle,
  CalendarCheck,
  UserCheck,
  Tag,
  Lightning,
} from '@phosphor-icons/react'

interface ReferralEventItem {
  id: string
  code: string
  referrerName: string
  referrerEmail: string
  referrerAvatar: string | null
  refereeName: string
  refereeEmail: string
  refereePhone: string
  status: 'PENDING' | 'QUALIFIED' | 'REWARDED' | 'EXPIRED' | 'CANCELLED'
  rewardFormatted: string
  qualifiedAt: string | null
  rewardGrantedAt: string | null
  createdAt: string
}

interface MemberReferrerItem {
  id: string
  code: string
  customerId: string
  memberName: string
  memberEmail: string
  memberPhone: string
  memberAvatar: string | null
  totalUses: number
  status: string
  earnedRewardFormatted: string
  createdAt: string
}

interface ReferralPlanConfig {
  enabled: boolean
  referrerRewardType: 'MONEY_CREDIT' | 'CLASS_CREDIT'
  referrerRewardAmount: number
  referrerRewardFormatted: string
  refereeRewardType: 'MONEY_CREDIT' | 'CLASS_CREDIT'
  refereeRewardAmount: number
  refereeRewardFormatted: string
  qualifyCondition: 'FIRST_CLASS_ATTENDED' | 'FIRST_PURCHASE'
  autoDeductRenewal: boolean
  nurtureSequenceEnabled: boolean
  description: string
}

interface CustomerReferralsResponse {
  success: boolean
  data: {
    organization: {
      id: string
      name: string
      slug: string
      currency: string
    }
    plan: ReferralPlanConfig
    urls: {
      eventsUrl: string
      portalReferralUrl: string
    }
    stats: {
      totalCodes: number
      totalFriendsReferred: number
      qualifiedReferrals: number
      rewardsGranted: number
      totalRewardValueIssued: number
      rewardFormatted: string
    }
    events: ReferralEventItem[]
    memberReferrers: MemberReferrerItem[]
  }
}

export default function CustomerReferralsPage() {
  const locale = useLocale()
  const isVi = locale === 'vi'

  const queryClient = useQueryClient()
  const [copiedLink, setCopiedLink] = useState(false)
  const [activeTab, setActiveTab] = useState<'events' | 'referrers'>('events')
  const [isEditingPlan, setIsEditingPlan] = useState(false)

  // Plan Edit Form State (STUVIN Standard)
  const [planForm, setPlanForm] = useState<{
    referrerRewardType: 'MONEY_CREDIT' | 'CLASS_CREDIT'
    referrerRewardAmount: number
    refereeRewardType: 'MONEY_CREDIT' | 'CLASS_CREDIT'
    refereeRewardAmount: number
    qualifyCondition: 'FIRST_CLASS_ATTENDED' | 'FIRST_PURCHASE'
    autoDeductRenewal: boolean
    nurtureSequenceEnabled: boolean
  }>({
    referrerRewardType: 'MONEY_CREDIT',
    referrerRewardAmount: 100000,
    refereeRewardType: 'MONEY_CREDIT',
    refereeRewardAmount: 100000,
    qualifyCondition: 'FIRST_CLASS_ATTENDED',
    autoDeductRenewal: true,
    nurtureSequenceEnabled: true,
  })

  // Real Database Query (Zero Mock Data)
  const { data: apiResponse, isLoading } = useQuery<CustomerReferralsResponse>({
    queryKey: ['customer-referrals-dashboard'],
    queryFn: async () => {
      const res = await fetch('/api/customer-referrals')
      if (!res.ok) throw new Error('Failed to load customer referrals')
      const json = await res.json()
      if (json.data?.plan) {
        setPlanForm({
          referrerRewardType: json.data.plan.referrerRewardType || 'MONEY_CREDIT',
          referrerRewardAmount: json.data.plan.referrerRewardAmount || 100000,
          refereeRewardType: json.data.plan.refereeRewardType || 'MONEY_CREDIT',
          refereeRewardAmount: json.data.plan.refereeRewardAmount || 100000,
          qualifyCondition: json.data.plan.qualifyCondition || 'FIRST_CLASS_ATTENDED',
          autoDeductRenewal: json.data.plan.autoDeductRenewal !== false,
          nurtureSequenceEnabled: json.data.plan.nurtureSequenceEnabled !== false,
        })
      }
      return json
    },
  })

  const hostData = apiResponse?.data
  const stats = hostData?.stats || {
    totalCodes: 0,
    totalFriendsReferred: 0,
    qualifiedReferrals: 0,
    rewardsGranted: 0,
    totalRewardValueIssued: 0,
    rewardFormatted: '0 ₫',
  }
  const events = hostData?.events || []
  const memberReferrers = hostData?.memberReferrers || []
  const plan = hostData?.plan || {
    enabled: true,
    referrerRewardType: 'MONEY_CREDIT',
    referrerRewardAmount: 100000,
    referrerRewardFormatted: '100.000 ₫ credit',
    refereeRewardType: 'MONEY_CREDIT',
    refereeRewardAmount: 100000,
    refereeRewardFormatted: '100.000 ₫ credit',
    qualifyCondition: 'FIRST_CLASS_ATTENDED',
    autoDeductRenewal: true,
    nurtureSequenceEnabled: true,
    description: 'Tặng 100.000 ₫ credit khi bạn mới đăng ký. Người giới thiệu nhận ngay 100.000 ₫ credit khi bạn bè hoàn thành buổi tập đầu tiên.',
  }

  // Canonical Events & Portal URLs (avoid SSR/client window mismatch on initial hydration)
  const [clientOrigin, setClientOrigin] = useState('')
  useEffect(() => {
    setClientOrigin(`${window.location.protocol}//${window.location.host}`)
  }, [])

  const eventsUrl = hostData?.urls?.eventsUrl || (clientOrigin ? `${clientOrigin}/schedule` : '/schedule')
  const portalUrl = hostData?.urls?.portalReferralUrl || (clientOrigin ? `${clientOrigin}/customer/referral` : '/customer/referral')

  const handleCopyEventsLink = () => {
    if (typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(eventsUrl)
      setCopiedLink(true)
      setTimeout(() => setCopiedLink(false), 2500)
    }
  }

  // Update Plan Mutation
  const updatePlanMutation = useMutation({
    mutationFn: async (input: typeof planForm) => {
      const res = await fetch('/api/customer-referrals', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })
      if (!res.ok) throw new Error('Update failed')
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customer-referrals-dashboard'] })
      setIsEditingPlan(false)
    },
  })

  const getStatusBadge = (status: ReferralEventItem['status']) => {
    switch (status) {
      case 'PENDING':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border)]">
            {isVi ? 'Chờ kích hoạt' : 'Pending'}
          </span>
        )
      case 'QUALIFIED':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/30">
            {isVi ? 'Đạt điều kiện' : 'Qualified'}
          </span>
        )
      case 'REWARDED':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)]">
            {isVi ? 'Đã tặng thưởng' : 'Rewarded'}
          </span>
        )
      case 'CANCELLED':
      case 'EXPIRED':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] border border-[var(--state-danger-border)]">
            {isVi ? 'Hết hạn / Hủy' : 'Expired'}
          </span>
        )
      default:
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
            {status}
          </span>
        )
    }
  }

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto font-inter space-y-8">
      {/* ── 1. HEADER (STUVIN PARITY) ── */}
      <div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[var(--brand-surface)] text-[var(--brand-text)] uppercase tracking-wider mb-2">
          {isVi ? 'HỌC VIÊN GIỚI THIỆU BẠN BÈ' : 'CUSTOMER REFERRALS'}
        </div>
        <h1 className="text-2xl md:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
          {isVi ? 'Giới thiệu studio tới bạn bè của bạn' : 'Recommend a host to your friends'}
        </h1>
        <p className="text-sm md:text-base text-[var(--text-secondary)] mt-1 max-w-3xl leading-relaxed">
          {isVi
            ? 'Chia sẻ đường dẫn lịch học của studio và nhận ưu đãi theo chính sách giới thiệu của studio.'
            : "Share a link to the host's events list and get rewarded according to the host's referral plan."}
        </p>
      </div>

      {/* ── 2. HOST'S PUBLIC EVENTS LIST & SHARE BANNER ── */}
      <div className="bg-[var(--brand-surface)] border border-[var(--brand-primary)]/30 rounded-2xl p-6 md:p-8 flex flex-col md:flex-row items-center justify-between gap-6 shadow-xs">
        <div className="w-16 h-16 rounded-2xl bg-[#4F46E5] text-white flex items-center justify-center shrink-0 shadow-sm">
          <CalendarCheck size={32} weight="duotone" />
        </div>

        <div className="flex-1 text-center md:text-left space-y-2">
          <div className="text-base font-bold text-[var(--text-primary)]">
            {isVi ? 'Đường dẫn lịch học & sự kiện công khai của Studio' : "Host's events and schedule public link"}
          </div>
          <p className="text-xs md:text-sm text-[var(--text-secondary)] leading-relaxed">
            {isVi
              ? 'Hội viên có thể chia sẻ đường dẫn này cùng mã giới thiệu cá nhân để mời bạn bè tham gia buổi tập hoặc đăng ký gói mới.'
              : 'Members can share this link along with their personal code to invite friends to join events and classes.'}
          </p>
          <div className="pt-1">
            <span className="font-mono text-xs text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-default)] px-3 py-1.5 rounded-lg select-all">
              {eventsUrl}
            </span>
          </div>
        </div>

        <div className="shrink-0 flex items-center gap-3">
          <button
            type="button"
            onClick={handleCopyEventsLink}
            className="inline-flex items-center gap-2 bg-[#4F46E5] hover:bg-[#4338CA] text-white px-5 py-2.5 rounded-xl font-semibold text-xs md:text-sm transition-all shadow-sm active:scale-95"
          >
            {copiedLink ? <Check size={16} weight="bold" /> : <Copy size={16} />}
            <span>{copiedLink ? (isVi ? 'Đã sao chép link!' : 'Copied link!') : (isVi ? 'Sao chép link sự kiện' : 'Copy events link')}</span>
          </button>
          <a
            href={eventsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-strong)] px-4 py-2.5 rounded-xl font-medium text-xs md:text-sm transition-colors shadow-2xs"
          >
            <span>{isVi ? 'Xem lịch học' : 'View events list'}</span>
            <ArrowSquareOut size={16} />
          </a>
        </div>
      </div>

      {/* ── 3. HOST'S REFERRAL PLAN CONFIGURATION CARD (STUVIN STANDARD: MONEY CREDITS & CLASS CREDITS) ── */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/15 text-purple-700 dark:text-purple-300 flex items-center justify-center">
              <Gift size={22} weight="regular" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  {isVi ? 'Chính sách trả thưởng giới thiệu của Studio' : "Host's Referral Plan"}
                </h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)] uppercase">
                  {isVi ? 'Chuẩn STUVIN' : 'STUVIN Standard'}
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">{plan.description}</p>
            </div>
          </div>

          <div>
            {!isEditingPlan ? (
              <button
                type="button"
                onClick={() => setIsEditingPlan(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-default)] rounded-lg transition-colors cursor-pointer"
              >
                <Gear size={14} />
                <span>{isVi ? 'Chỉnh sửa chính sách' : 'Edit Referral Plan'}</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditingPlan(false)}
                  className="px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {isVi ? 'Hủy' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={() => updatePlanMutation.mutate(planForm)}
                  disabled={updatePlanMutation.isPending}
                  className="px-4 py-1.5 bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  {updatePlanMutation.isPending && <CircleNotch size={14} className="animate-spin" />}
                  <span>{isVi ? 'Lưu chính sách' : 'Save Plan'}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Plan Form Fields */}
        {isEditingPlan ? (
          <div className="pt-2 space-y-4 text-xs bg-[var(--bg-surface-muted)] p-5 rounded-xl border border-[var(--border-default)]">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Referrer Reward Configuration */}
              <div className="p-4 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-default)] space-y-3">
                <div className="font-bold text-[var(--text-primary)] flex items-center gap-1.5 text-sm">
                  <Gift size={16} className="text-[var(--brand-text)]" />
                  <span>{isVi ? '1. Phần thưởng cho Người giới thiệu (Referrer)' : '1. Reward for Referrer'}</span>
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">
                    {isVi ? 'Hình thức trả thưởng:' : 'Reward Type:'}
                  </label>
                  <select
                    value={planForm.referrerRewardType}
                    onChange={(e) => setPlanForm({
                      ...planForm,
                      referrerRewardType: e.target.value as 'MONEY_CREDIT' | 'CLASS_CREDIT',
                      referrerRewardAmount: e.target.value === 'CLASS_CREDIT' ? 1 : 100000,
                    })}
                    className="w-full border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs bg-[var(--bg-surface)] text-[var(--text-primary)] focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value="MONEY_CREDIT">{isVi ? 'Money Credit (Tín dụng ví tiền mặt)' : 'Money Credit (Store balance)'}</option>
                    <option value="CLASS_CREDIT">{isVi ? 'Class Credit (Buổi tập miễn phí)' : 'Class Credit (Free class)'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">
                    {planForm.referrerRewardType === 'MONEY_CREDIT'
                      ? (isVi ? 'Số tiền thưởng (VNĐ):' : 'Reward amount ($/₫):')
                      : (isVi ? 'Số buổi tập miễn phí:' : 'Number of free classes:')}
                  </label>
                  <input
                    type="number"
                    min="1"
                    step={planForm.referrerRewardType === 'MONEY_CREDIT' ? 10000 : 1}
                    value={planForm.referrerRewardAmount}
                    onChange={(e) => setPlanForm({ ...planForm, referrerRewardAmount: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                    className="w-full border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs bg-[var(--bg-surface)] text-[var(--text-primary)] focus:ring-1 focus:ring-indigo-500"
                  />
                  <p className="text-[11px] text-[var(--text-muted)] mt-1">
                    {planForm.referrerRewardType === 'MONEY_CREDIT'
                      ? (isVi ? 'Tiền sẽ được cộng trực tiếp vào ví tín dụng của hội viên để thanh toán dịch vụ hoặc gia hạn gói.' : 'Amount will be credited to member balance.')
                      : (isVi ? 'Hội viên nhận được số buổi tập miễn phí thêm vào thẻ tập.' : 'Free class credits will be added to member pass.')}
                  </p>
                </div>
              </div>

              {/* Referee Incentive Configuration (STUVIN Chat Mockup Parity: "$30 in credits") */}
              <div className="p-4 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-default)] space-y-3">
                <div className="font-bold text-[var(--text-primary)] flex items-center gap-1.5 text-sm">
                  <Sparkle size={16} className="text-[var(--state-warning-text)]" />
                  <span>{isVi ? '2. Ưu đãi cho Bạn mới (Referee Incentive)' : '2. Incentive for New Friend'}</span>
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">
                    {isVi ? 'Hình thức ưu đãi:' : 'Incentive Type:'}
                  </label>
                  <select
                    value={planForm.refereeRewardType}
                    onChange={(e) => setPlanForm({
                      ...planForm,
                      refereeRewardType: e.target.value as 'MONEY_CREDIT' | 'CLASS_CREDIT',
                      refereeRewardAmount: e.target.value === 'CLASS_CREDIT' ? 1 : 100000,
                    })}
                    className="w-full border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs bg-[var(--bg-surface)] text-[var(--text-primary)] focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value="MONEY_CREDIT">{isVi ? 'Money Credit (Tín dụng ví khi đăng ký - ví dụ 100.000 ₫)' : 'Money Credit (Signup credit - e.g. $30)'}</option>
                    <option value="CLASS_CREDIT">{isVi ? 'Class Credit (1 Buổi tập trải nghiệm miễn phí)' : 'Class Credit (1 Free trial class)'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">
                    {planForm.refereeRewardType === 'MONEY_CREDIT'
                      ? (isVi ? 'Số tiền ưu đãi đăng ký (VNĐ):' : 'Incentive amount ($/₫):')
                      : (isVi ? 'Số buổi tập trải nghiệm:' : 'Free trial passes:')}
                  </label>
                  <input
                    type="number"
                    min="1"
                    step={planForm.refereeRewardType === 'MONEY_CREDIT' ? 10000 : 1}
                    value={planForm.refereeRewardAmount}
                    onChange={(e) => setPlanForm({ ...planForm, refereeRewardAmount: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                    className="w-full border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs bg-[var(--bg-surface)] text-[var(--text-primary)] focus:ring-1 focus:ring-indigo-500"
                  />
                  <p className="text-[11px] text-[var(--text-muted)] mt-1">
                    {isVi
                      ? 'Xuất hiện trong câu chào mời khi hội viên gửi link cho bạn bè ("Đăng ký qua link của mình nhận ngay 100.000 ₫ credit!").'
                      : 'Appears in referral invitation text ("Sign up with my link, you get $30 in credits!").'}
                  </p>
                </div>
              </div>
            </div>

            {/* Qualifying Milestone & STUVIN Options (Bullets 3 & 4) */}
            <div className="p-4 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-default)] space-y-3">
              <div className="font-bold text-[var(--text-primary)] text-sm">
                {isVi ? '3. Điều kiện trao thưởng & Tự động hoá gia hạn (STUVIN Standard)' : '3. Qualification & Renewal Automation'}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">
                    {isVi ? 'Thời điểm trao thưởng cho người giới thiệu:' : 'Reward trigger milestone:'}
                  </label>
                  <select
                    value={planForm.qualifyCondition}
                    onChange={(e) => setPlanForm({ ...planForm, qualifyCondition: e.target.value as 'FIRST_CLASS_ATTENDED' | 'FIRST_PURCHASE' })}
                    className="w-full border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs bg-[var(--bg-surface)] text-[var(--text-primary)] focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value="FIRST_CLASS_ATTENDED">{isVi ? 'Sau khi bạn bè hoàn thành buổi tập đầu tiên' : 'After friend attends first class'}</option>
                    <option value="FIRST_PURCHASE">{isVi ? 'Sau khi bạn bè mua gói tập đầu tiên' : 'After friend makes first purchase'}</option>
                  </select>
                </div>

                <div className="space-y-2 pt-1">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={planForm.autoDeductRenewal}
                      onChange={(e) => setPlanForm({ ...planForm, autoDeductRenewal: e.target.checked })}
                      className="mt-0.5 rounded bg-[var(--bg-surface)] text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                    />
                    <div className="text-xs">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {isVi ? 'Tự động trừ tiền thưởng vào kỳ gia hạn gói tiếp theo (Auto-deduct upcoming renewal)' : 'Automatically deduct customer reward from upcoming renewal'}
                      </span>
                      <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        {isVi
                          ? 'Nếu hội viên đang có gói định kỳ (recurring subscription), khoản thưởng referral sẽ được tự động cấn trừ vào hóa đơn kỳ gia hạn tháng tới.'
                          : 'If customer has an active recurring membership, reward credit will automatically deduct from their upcoming billing invoice.'}
                      </p>
                    </div>
                  </label>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1 text-xs">
            <div className="p-3.5 bg-[var(--bg-surface-muted)] rounded-xl border border-[var(--border-subtle)] flex flex-col justify-between space-y-1">
              <span className="text-[var(--text-muted)]">{isVi ? 'Thưởng người giới thiệu:' : 'Referrer reward:'}</span>
              <span className="font-bold text-[var(--text-primary)] text-sm">+{plan.referrerRewardFormatted}</span>
              <span className="text-[11px] text-[var(--text-muted)]">
                {plan.referrerRewardType === 'MONEY_CREDIT' ? (isVi ? 'Cộng vào số dư ví' : 'Added to credit wallet') : (isVi ? 'Cộng buổi tập miễn phí' : 'Added to class passes')}
              </span>
            </div>

            <div className="p-3.5 bg-[var(--bg-surface-muted)] rounded-xl border border-[var(--border-subtle)] flex flex-col justify-between space-y-1">
              <span className="text-[var(--text-muted)]">{isVi ? 'Ưu đãi cho bạn mới:' : 'Friend trial perk:'}</span>
              <span className="font-bold text-[var(--state-success-text)] text-sm">{plan.refereeRewardFormatted}</span>
              <span className="text-[11px] text-[var(--text-muted)]">
                {isVi ? 'Kèm theo link mời của hội viên' : 'Included in member share link'}
              </span>
            </div>

            <div className="p-3.5 bg-[var(--bg-surface-muted)] rounded-xl border border-[var(--border-subtle)] flex flex-col justify-between space-y-1">
              <span className="text-[var(--text-muted)]">{isVi ? 'Điều kiện trao thưởng:' : 'Milestone condition:'}</span>
              <span className="font-semibold text-[var(--text-primary)] text-xs">
                {plan.qualifyCondition === 'FIRST_PURCHASE'
                  ? (isVi ? 'Mua gói tập đầu tiên' : 'First purchase made')
                  : (isVi ? 'Hoàn thành buổi tập đầu tiên' : 'First class completed')}
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                {isVi ? 'Tự động kiểm tra sau check-in' : 'Auto verified on attendance'}
              </span>
            </div>

            <div className="p-3.5 bg-[var(--bg-surface-muted)] rounded-xl border border-[var(--border-subtle)] flex flex-col justify-between space-y-1">
              <span className="text-[var(--text-muted)]">{isVi ? 'Cấn trừ gia hạn tự động:' : 'Auto-deduct renewal:'}</span>
              <span className={`font-semibold text-xs ${plan.autoDeductRenewal ? 'text-[var(--brand-text)]' : 'text-[var(--text-muted)]'}`}>
                {plan.autoDeductRenewal ? (isVi ? '✓ Bật (Tự động trừ thẻ)' : '✓ Active') : (isVi ? 'Tắt' : 'Disabled')}
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                {isVi ? 'Trừ vào hóa đơn tháng tiếp theo' : 'Deducts from next cycle bill'}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* ── 4. STUVIN BULLET 4: SEQUENCE TEMPLATE READY TO EDIT AND ACTIVATE ── */}
      <div className="bg-[var(--brand-surface)] border border-[var(--brand-primary)]/30 rounded-2xl p-5 md:p-6 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Lightning size={24} weight="fill" />
          </div>
          <div className="space-y-1 text-center sm:text-left">
            <div className="flex items-center justify-center sm:justify-start gap-2">
              <h4 className="text-sm font-bold text-[var(--text-primary)]">
                {isVi ? 'Mẫu chuỗi tự động chăm sóc Referral (Referral to Membership Nurture Sequence)' : 'Referral to Membership Nurture Sequence'}
              </h4>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--brand-primary)]/15 text-[var(--brand-text)]">
                {isVi ? 'Sẵn sàng kích hoạt' : 'Ready to activate'}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] max-w-2xl leading-relaxed">
              {isVi
                ? 'Tự động gửi thông điệp chào mừng bạn mới, nhắc lịch tham gia buổi tập đầu tiên và kích hoạt ưu đãi chuyển đổi thành hội viên chính thức qua Email và Zalo ZNS.'
                : 'Automatically welcome referred friends, remind them of their first booking, and trigger conversion offers to become full members.'}
            </p>
          </div>
        </div>

        <Link
          href="/marketing/automations"
          className="shrink-0 inline-flex items-center gap-2 bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--brand-text)] border border-[var(--brand-primary)]/30 px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-xs no-underline hover:border-[var(--brand-primary)]/50"
        >
          <span>{isVi ? 'Mở quy trình tự động' : 'Open sequence template'}</span>
          <ArrowSquareOut size={15} weight="bold" />
        </Link>
      </div>

      {/* ── 5. REAL CUSTOMER REFERRAL METRICS (100% PRODUCTION DATA, ZERO POINTS) ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-[var(--bg-surface)] p-5 rounded-2xl border border-[var(--border-default)] shadow-2xs">
          <div className="flex items-center gap-2 text-[var(--text-muted)] text-xs font-medium mb-1">
            <Tag size={16} className="text-[var(--brand-text)]" />
            <span>{isVi ? 'Mã giới thiệu đã tạo' : 'Referral Codes'}</span>
          </div>
          <div className="text-2xl font-bold text-[var(--text-primary)]">{stats.totalCodes}</div>
        </div>

        <div className="bg-[var(--bg-surface)] p-5 rounded-2xl border border-[var(--border-default)] shadow-2xs">
          <div className="flex items-center gap-2 text-[var(--text-muted)] text-xs font-medium mb-1">
            <Users size={16} className="text-[var(--state-info-text)]" />
            <span>{isVi ? 'Bạn bè được giới thiệu' : 'Friends Referred'}</span>
          </div>
          <div className="text-2xl font-bold text-[var(--text-primary)]">{stats.totalFriendsReferred}</div>
        </div>

        <div className="bg-[var(--bg-surface)] p-5 rounded-2xl border border-[var(--border-default)] shadow-2xs">
          <div className="flex items-center gap-2 text-[var(--text-muted)] text-xs font-medium mb-1">
            <UserCheck size={16} className="text-[var(--state-success-text)]" />
            <span>{isVi ? 'Lượt đạt điều kiện' : 'Qualified Referrals'}</span>
          </div>
          <div className="text-2xl font-bold text-[var(--state-success-text)]">{stats.qualifiedReferrals}</div>
        </div>

        <div className="bg-[var(--bg-surface)] p-5 rounded-2xl border border-[var(--border-default)] shadow-2xs">
          <div className="flex items-center gap-2 text-[var(--text-muted)] text-xs font-medium mb-1">
            <Sparkle size={16} className="text-[var(--state-warning-text)]" />
            <span>{isVi ? 'Tổng thưởng đã trao' : 'Rewards Granted'}</span>
          </div>
          <div className="text-2xl font-bold text-[var(--state-warning-text)]">{stats.rewardFormatted}</div>
        </div>
      </div>

      {/* ── 6. REAL DATA TABS: REFERRAL EVENTS VS ACTIVE REFERRERS ── */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setActiveTab('events')}
              className={`text-sm font-bold pb-1 transition-colors border-b-2 cursor-pointer ${
                activeTab === 'events'
                  ? 'border-[var(--brand-primary)] text-[var(--brand-text)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isVi ? 'Lịch sử bạn bè được giới thiệu' : 'Referral Events'} ({events.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('referrers')}
              className={`text-sm font-bold pb-1 transition-colors border-b-2 cursor-pointer ${
                activeTab === 'referrers'
                  ? 'border-[var(--brand-primary)] text-[var(--brand-text)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isVi ? 'Hội viên có mã giới thiệu' : 'Active Member Referrers'} ({memberReferrers.length})
            </button>
          </div>

          <a
            href={portalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-[var(--brand-text)] hover:underline font-semibold"
          >
            <span>{isVi ? 'Xem giao diện hội viên tại Portal' : 'Preview member portal experience'}</span>
            <ArrowSquareOut size={14} />
          </a>
        </div>

        {/* Content based on active tab */}
        {isLoading ? (
          <div className="py-12 flex flex-col items-center justify-center text-[var(--text-muted)] gap-2">
            <CircleNotch size={24} className="animate-spin text-[var(--brand-primary)]" />
            <span className="text-xs">{isVi ? 'Đang tải dữ liệu...' : 'Loading data...'}</span>
          </div>
        ) : activeTab === 'events' ? (
          events.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-[var(--text-secondary)]">
                <thead className="bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] font-semibold border-b border-[var(--border-default)]">
                  <tr>
                    <th className="py-3 px-4">{isVi ? 'Mã áp dụng' : 'Code'}</th>
                    <th className="py-3 px-4">{isVi ? 'Hội viên giới thiệu' : 'Referrer Member'}</th>
                    <th className="py-3 px-4">{isVi ? 'Bạn mới được giới thiệu' : 'Referred Friend'}</th>
                    <th className="py-3 px-4">{isVi ? 'Ngày tham gia' : 'Date'}</th>
                    <th className="py-3 px-4">{isVi ? 'Trạng thái' : 'Status'}</th>
                    <th className="py-3 px-4">{isVi ? 'Phần thưởng' : 'Reward'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {events.map((e) => (
                    <tr key={e.id} className="hover:bg-[var(--bg-surface-hover)] transition-colors">
                      <td className="py-3.5 px-4 font-mono font-medium text-[var(--text-primary)]">{e.code}</td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[var(--text-primary)]">{e.referrerName}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{e.referrerEmail}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[var(--text-primary)]">{e.refereeName}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{e.refereeEmail} • {e.refereePhone}</div>
                      </td>
                      <td className="py-3.5 px-4 text-[var(--text-muted)]">
                        {new Date(e.createdAt).toLocaleDateString(isVi ? 'vi-VN' : 'en-US')}
                      </td>
                      <td className="py-3.5 px-4">{getStatusBadge(e.status)}</td>
                      <td className="py-3.5 px-4 font-semibold text-[var(--state-success-text)]">
                        {e.rewardFormatted}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-12 border border-dashed border-[var(--border-default)] rounded-xl text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center mx-auto">
                <ShareNetwork size={24} weight="regular" />
              </div>
              <div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {isVi ? 'Chưa có lượt khách hàng giới thiệu nào' : 'No customer referrals yet'}
                </div>
                <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto mt-1">
                  {isVi
                    ? 'Khi hội viên chia sẻ mã giới thiệu hoặc đường dẫn sự kiện tới bạn bè, các lượt đăng ký và đặt lịch mới sẽ tự động hiển thị đầy đủ tại đây.'
                    : 'When members share their referral code or events link with friends, all new signups and bookings will be automatically tracked here.'}
                </p>
              </div>
            </div>
          )
        ) : (
          memberReferrers.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-[var(--text-secondary)]">
                <thead className="bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] font-semibold border-b border-[var(--border-default)]">
                  <tr>
                    <th className="py-3 px-4">{isVi ? 'Mã giới thiệu' : 'Referral Code'}</th>
                    <th className="py-3 px-4">{isVi ? 'Tên hội viên' : 'Member Name'}</th>
                    <th className="py-3 px-4">{isVi ? 'Email / SĐT' : 'Email / Phone'}</th>
                    <th className="py-3 px-4">{isVi ? 'Số lần đã dùng' : 'Times Used'}</th>
                    <th className="py-3 px-4">{isVi ? 'Tổng thưởng tích lũy' : 'Total Reward Earned'}</th>
                    <th className="py-3 px-4">{isVi ? 'Trạng thái' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {memberReferrers.map((m) => (
                    <tr key={m.id} className="hover:bg-[var(--bg-surface-hover)] transition-colors">
                      <td className="py-3.5 px-4 font-mono font-medium text-[var(--text-primary)]">{m.code}</td>
                      <td className="py-3.5 px-4 font-semibold text-[var(--text-primary)]">{m.memberName}</td>
                      <td className="py-3.5 px-4 text-[var(--text-muted)]">
                        {m.memberEmail} {m.memberPhone !== 'N/A' && `• ${m.memberPhone}`}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-[var(--text-primary)]">{m.totalUses}</td>
                      <td className="py-3.5 px-4 font-semibold text-[var(--state-success-text)]">{m.earnedRewardFormatted}</td>
                      <td className="py-3.5 px-4">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)]">
                          {m.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-12 border border-dashed border-[var(--border-default)] rounded-xl text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center mx-auto">
                <Users size={24} weight="regular" />
              </div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                {isVi ? 'Chưa có mã giới thiệu hội viên nào' : 'No active member referrers yet'}
              </div>
            </div>
          )
        )}
      </div>
    </div>
  )
}
