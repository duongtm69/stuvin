'use client'

import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  Lightbulb,
  RocketLaunch,
  Star,
  Copy,
  Check,
  ArrowRight,
  ArrowSquareOut,
  Plus,
  Users,
  Gift,
  Clock,
  CheckCircle,
  X,
  CircleNotch,
} from '@phosphor-icons/react'

interface ReferralItem {
  id: string
  referralCode: string
  referralFirstName: string
  referralLastName: string
  referralEmail: string
  referralPhone: string
  referralStudioName: string
  referralLocation: string
  status: 'PENDING' | 'CONTACTED' | 'QUALIFIED' | 'CONVERTED' | 'REWARDED' | 'REJECTED'
  referrerRewardMonths: number
  referralRewardMonths: number
  createdAt: string
}

interface ReferralApiResponse {
  success: boolean
  data: {
    organization: {
      id: string
      name: string
      slug: string
    }
    referrals: ReferralItem[]
    stats: {
      total: number
      pending: number
      qualified: number
      rewarded: number
      totalMonthsEarned: number
    }
    referralLink: string
  }
}

// Custom hand holding sparkling diamond SVG icon (matches STUVIN illustration)
function HandHoldingDiamondIcon({ className = 'w-20 h-20' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      stroke="currentColor"
    >
      {/* Top Sparkles */}
      <path
        d="M48 6V12M48 38V42M30 20H34M62 20H66M35 11L38 15M61 11L58 15"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* Diamond Gem */}
      <polygon
        points="48,15 62,25 48,37 34,25"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <line x1="34" y1="25" x2="62" y2="25" strokeWidth="2" />
      <line x1="48" y1="15" x2="48" y2="37" strokeWidth="2" />
      <line x1="41" y1="20" x2="48" y2="37" strokeWidth="1.75" />
      <line x1="55" y1="20" x2="48" y2="37" strokeWidth="1.75" />

      {/* Gentle Hand Cradling Below */}
      <path
        d="M24 64C28 61 34 57 41 57C48 57 56 62 65 62C71 62 76 59 81 55M24 64L20 54C22 51 26 49 31 52L40 56M24 64C22 66 18 70 14 74M41 57L44 48C45 45 49 44 52 46C54 47 55 50 54 53L51 58M53 58L57 49C58 46 62 45 65 47C67 48 68 51 67 54L64 60M65 60L70 51C71 48 75 48 78 50C80 52 80 55 79 58L76 63"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Wrist / Arm Base */}
      <path
        d="M14 74C18 78 28 84 40 85C56 86 70 78 78 70"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

export default function StudioReferralProgramPage() {
  const locale = useLocale()
  const isVi = locale === 'vi'

  const queryClient = useQueryClient()
  const [copied, setCopied] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)

  // Quick referral form modal state
  const [formData, setFormData] = useState({
    referralFirstName: '',
    referralLastName: '',
    referralEmail: '',
    referralPhone: '',
    referralStudioName: '',
    referralLocation: '',
  })
  const [formError, setFormError] = useState<string | null>(null)
  const [formSuccess, setFormSuccess] = useState<string | null>(null)

  // Real Database Query via /api/referral
  const { data: apiResponse, isLoading } = useQuery<ReferralApiResponse>({
    queryKey: ['studio-referrals'],
    queryFn: async () => {
      const res = await fetch('/api/referral')
      if (!res.ok) throw new Error(isVi ? 'Không thể tải dữ liệu giới thiệu' : 'Failed to load referral data')
      return res.json()
    },
  })

  const referrals = apiResponse?.data?.referrals || []
  const stats = apiResponse?.data?.stats || {
    total: 0,
    pending: 0,
    qualified: 0,
    rewarded: 0,
    totalMonthsEarned: 0,
  }

  // Base root URL for referral page: http://localhost:4000/referral
  const rootReferralUrl = typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.host.replace(/^[^.]+\./, '')}/referral`
    : (process.env.NEXT_PUBLIC_APP_URL ? `${process.env.NEXT_PUBLIC_APP_URL}/referral` : 'http://localhost:4000/referral')

  const shareableReferralLink = apiResponse?.data?.referralLink || rootReferralUrl

  const handleCopyLink = () => {
    if (typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(shareableReferralLink)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    }
  }

  // Submit Referral Mutation
  const submitMutation = useMutation({
    mutationFn: async (input: typeof formData) => {
      const res = await fetch('/api/referral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...input,
          referrerStudioName: apiResponse?.data?.organization?.name || 'Studio Partner',
          referrerOrgId: apiResponse?.data?.organization?.id,
          referrerName: 'Studio Owner',
          referrerEmail: 'owner@studio.stuvin.com',
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isVi ? 'Gửi thông tin thất bại' : 'Submission failed'))
      return json
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['studio-referrals'] })
      setFormSuccess(data.message || (isVi ? 'Gửi thông tin giới thiệu thành công!' : 'Referral submitted successfully!'))
      setFormData({
        referralFirstName: '',
        referralLastName: '',
        referralEmail: '',
        referralPhone: '',
        referralStudioName: '',
        referralLocation: '',
      })
      setTimeout(() => {
        setIsModalOpen(false)
        setFormSuccess(null)
      }, 1500)
    },
    onError: (err: unknown) => {
      setFormError(err instanceof Error ? err.message : (isVi ? 'Đã xảy ra lỗi khi gửi giới thiệu' : 'Error submitting referral'))
    },
  })

  const getStatusBadge = (status: ReferralItem['status']) => {
    switch (status) {
      case 'PENDING':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border)]">
            {isVi ? 'Chờ liên hệ' : 'Pending'}
          </span>
        )
      case 'CONTACTED':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--state-info-bg)] text-[var(--state-info-text)] border border-[var(--state-info-border)]">
            {isVi ? 'Đã liên hệ & Demo' : 'Contacted'}
          </span>
        )
      case 'QUALIFIED':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/30">
            {isVi ? 'Đủ điều kiện' : 'Qualified'}
          </span>
        )
      case 'CONVERTED':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30">
            {isVi ? 'Đã kích hoạt gói' : 'Converted'}
          </span>
        )
      case 'REWARDED':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)]">
            {isVi ? 'Đã tặng thưởng (+2 tháng)' : 'Rewarded'}
          </span>
        )
      case 'REJECTED':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] border border-[var(--state-danger-border)]">
            {isVi ? 'Không hợp lệ' : 'Rejected'}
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
      {/* ── 1. PAGE HEADER (STUVIN PARITY) ── */}
      <div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[var(--brand-surface)] text-[var(--brand-text)] uppercase tracking-wider mb-2">
          {isVi ? 'CHƯƠNG TRÌNH GIỚI THIỆU STUDIO' : 'STUDIO REFERRAL PROGRAM'}
        </div>
        <h1 className="text-2xl md:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
          {isVi ? 'Giới thiệu studio. Nhận 2 tháng miễn phí.' : 'Refer a studio. Earn two months free.'}
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">
          {isVi
            ? 'Giới thiệu studio đồng nghiệp tham gia nền tảng STUVIN để nhận 2 tháng sử dụng miễn phí cho bạn và 3 tháng cho đối tác.'
            : 'Refer another studio to STUVIN. Earn two months free subscription for your studio and give them 3 months free.'}
        </p>
      </div>

      {/* ── 2. HERO HIGHLIGHT BANNER CARD (EXACT STUVIN SPECIFICATION) ── */}
      <div className="bg-[var(--brand-surface)] border border-[var(--brand-primary)]/30 rounded-2xl p-6 md:p-8 flex flex-col md:flex-row items-center justify-between gap-6 shadow-xs">
        {/* Left: Sparkling Diamond in Hand Illustration */}
        <div className="text-[var(--brand-text)] shrink-0 flex items-center justify-center">
          <HandHoldingDiamondIcon className="w-20 h-20 md:w-24 md:h-24 text-[var(--brand-text)]" />
        </div>

        {/* Center: Promotional Copy */}
        <div className="flex-1 text-center md:text-left">
          <p className="text-sm md:text-[15px] leading-relaxed text-[var(--text-primary)] font-medium max-w-3xl">
            {isVi
              ? 'Chia sẻ công cụ bạn sử dụng mỗi ngày và nhận phần thưởng xứng đáng. Giới thiệu một studio, phòng tập hoặc trung tâm thể chất/wellness: bạn sẽ nhận ngay 2 tháng thuê bao miễn phí khi họ kích hoạt, cùng 3 tháng ưu đãi cho studio được giới thiệu.'
              : "Share the tool you use every day and get rewarded for it. Refer a studio, gym, or wellness business, and you'll earn 2 months free subscription when they sign up, plus 3 months free for your referred studio."}
          </p>
        </div>

        {/* Right: Join Now Button Linking to Root Referral Page */}
        <div className="shrink-0 flex items-center gap-3">
          <a
            href={rootReferralUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 bg-[#4F46E5] hover:bg-[#4338CA] text-white px-6 py-3 rounded-xl font-semibold text-sm transition-all shadow-sm hover:shadow active:scale-95"
          >
            <span>{isVi ? 'Tham gia ngay' : 'Join Now'}</span>
            <ArrowRight size={16} weight="bold" />
          </a>
        </div>
      </div>

      {/* ── 3. SUPERHOST PROGRAM SUBHEADER ── */}
      <div>
        <h2 className="text-lg font-bold text-[var(--text-primary)]">
          {isVi
            ? 'Giới thiệu Chương trình Đối tác STUVIN. Vượt trên một chương trình giới thiệu thông thường.'
            : 'Introducing the STUVIN Superhost Program. More than your average referral program.'}
        </h2>
      </div>

      {/* ── 4. THREE BENEFIT CARDS (EXACT STUVIN SPECIFICATION) ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Card 1: Shape the product */}
        <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 flex flex-col justify-start shadow-xs hover:border-[var(--brand-primary)]/40 transition-all">
          <div className="w-10 h-10 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center mb-4">
            <Lightbulb size={22} weight="regular" />
          </div>
          <h3 className="text-base font-bold text-[var(--text-primary)] mb-2">
            {isVi ? 'Đóng góp định hướng sản phẩm' : 'Shape the product'}
          </h3>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            {isVi
              ? 'Ý kiến phản hồi của bạn được chuyển thẳng đến đội ngũ Kỹ sư & Phát triển sản phẩm, giúp chúng tôi ưu tiên những tính năng quan trọng nhất cho studio của bạn.'
              : 'Your feedback goes straight to Product and Engineering, helping us prioritize the updates that matter to your business.'}
          </p>
        </div>

        {/* Card 2: Early Access */}
        <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 flex flex-col justify-start shadow-xs hover:border-[var(--brand-primary)]/40 transition-all">
          <div className="w-10 h-10 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center mb-4">
            <RocketLaunch size={22} weight="regular" />
          </div>
          <h3 className="text-base font-bold text-[var(--text-primary)] mb-2">
            {isVi ? 'Trải nghiệm sớm tính năng mới' : 'Early Access'}
          </h3>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            {isVi
              ? 'Trải nghiệm và thử nghiệm trước các tính năng, tích hợp mới trước khi phát hành chính thức cho toàn bộ người dùng.'
              : 'Test new features and integrations before they’re released to everyone else.'}
          </p>
        </div>

        {/* Card 3: Get recognized */}
        <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 flex flex-col justify-start shadow-xs hover:border-[var(--brand-primary)]/40 transition-all">
          <div className="w-10 h-10 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center mb-4">
            <Star size={22} weight="regular" />
          </div>
          <h3 className="text-base font-bold text-[var(--text-primary)] mb-2">
            {isVi ? 'Ghi nhận & Tôn vinh thương hiệu' : 'Get recognized'}
          </h3>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            {isVi
              ? 'Chúng tôi thường xuyên giới thiệu các Studio đối tác tiêu biểu trên bản tin và các kênh truyền thông, giúp hình ảnh của bạn được lan tỏa rộng rãi.'
              : 'We regularly feature Superhosts in our newsletters and across social, so the work you’ve put into your business gets seen.'}
          </p>
        </div>
      </div>

      {/* ── 5. PRODUCTION INTEGRATION: SHAREABLE LINK & QUICK SUBMIT ── */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              {isVi ? 'Đường dẫn giới thiệu riêng của Studio bạn' : 'Your unique referral link'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {isVi
                ? 'Gửi đường link này cho đồng nghiệp hoặc đối tác chủ studio để tự động ghi nhận phần thưởng cho bạn khi họ đăng ký.'
                : 'Send this link to studio friends to automatically claim your rewards upon their registration.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--brand-text)] bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 rounded-lg transition-colors"
            >
              <Plus size={14} weight="bold" />
              <span>{isVi ? 'Gửi giới thiệu trực tiếp' : 'Refer a studio directly'}</span>
            </button>
            <a
              href={rootReferralUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] rounded-lg transition-colors"
            >
              <span>{isVi ? 'Mở trang giới thiệu' : 'Open referral page'}</span>
              <ArrowSquareOut size={14} />
            </a>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            readOnly
            value={shareableReferralLink}
            className="flex-1 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-lg px-3.5 py-2 text-xs md:text-sm text-[var(--text-primary)] select-all font-mono"
          />
          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex items-center gap-1.5 bg-[#4F46E5] hover:bg-[#4338CA] text-white px-4 py-2 rounded-lg text-xs md:text-sm font-medium transition-colors shadow-xs"
          >
            {copied ? <Check size={16} weight="bold" /> : <Copy size={16} />}
            <span>{copied ? (isVi ? 'Đã sao chép!' : 'Copied!') : (isVi ? 'Sao chép link' : 'Copy link')}</span>
          </button>
        </div>
      </div>

      {/* ── 6. REAL PRODUCTION DATA: REFERRAL HISTORY & STATS (NO MOCK DATA) ── */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              {isVi ? 'Tiến độ & Danh sách studio bạn đã giới thiệu' : 'Your Referral Activity'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {isVi
                ? 'Dữ liệu trực tiếp từ hệ thống đối tác STUVIN — cập nhật theo thời gian thực.'
                : 'Live tracking of your studio referral pipeline.'}
            </p>
          </div>

          {/* Quick Metrics */}
          <div className="flex items-center gap-3 text-xs flex-wrap">
            <div className="px-3 py-1.5 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-lg flex items-center gap-1.5">
              <Users size={14} className="text-[var(--text-muted)]" />
              <span className="text-[var(--text-secondary)]">{isVi ? 'Tổng giới thiệu:' : 'Total:'}</span>
              <span className="font-bold text-[var(--text-primary)]">{stats.total}</span>
            </div>
            <div className="px-3 py-1.5 bg-[var(--state-warning-bg)] border border-[var(--state-warning-border)] text-[var(--state-warning-text)] rounded-lg flex items-center gap-1.5">
              <Clock size={14} />
              <span>{isVi ? 'Đang tư vấn:' : 'Pending:'}</span>
              <span className="font-bold">{stats.pending}</span>
            </div>
            <div className="px-3 py-1.5 bg-[var(--state-success-bg)] border border-[var(--state-success-border)] text-[var(--state-success-text)] rounded-lg flex items-center gap-1.5">
              <Gift size={14} />
              <span>{isVi ? 'Tháng miễn phí đã nhận:' : 'Free months earned:'}</span>
              <span className="font-bold">+{stats.totalMonthsEarned}</span>
            </div>
          </div>
        </div>

        {/* Real Data Table */}
        {isLoading ? (
          <div className="py-12 flex flex-col items-center justify-center text-[var(--text-muted)] gap-2">
            <CircleNotch size={24} className="animate-spin text-[var(--brand-primary)]" />
            <span className="text-xs">{isVi ? 'Đang tải dữ liệu...' : 'Loading data...'}</span>
          </div>
        ) : referrals.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-[var(--text-secondary)]">
              <thead className="bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] font-semibold border-b border-[var(--border-default)]">
                <tr>
                  <th className="py-3 px-4">{isVi ? 'Mã giới thiệu' : 'Code'}</th>
                  <th className="py-3 px-4">{isVi ? 'Studio được giới thiệu' : 'Studio Name'}</th>
                  <th className="py-3 px-4">{isVi ? 'Người liên hệ' : 'Contact Person'}</th>
                  <th className="py-3 px-4">{isVi ? 'Ngày gửi' : 'Date'}</th>
                  <th className="py-3 px-4">{isVi ? 'Trạng thái' : 'Status'}</th>
                  <th className="py-3 px-4">{isVi ? 'Thưởng của bạn' : 'Your Reward'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {referrals.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--bg-surface-hover)] transition-colors">
                    <td className="py-3.5 px-4 font-mono font-medium text-[var(--text-primary)]">{item.referralCode}</td>
                    <td className="py-3.5 px-4 font-semibold text-[var(--text-primary)]">
                      <div>{item.referralStudioName}</div>
                      <div className="text-[11px] text-[var(--text-muted)] font-normal">{item.referralLocation}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-[var(--text-primary)]">{item.referralFirstName} {item.referralLastName}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">{item.referralEmail} • {item.referralPhone}</div>
                    </td>
                    <td className="py-3.5 px-4 text-[var(--text-muted)]">
                      {new Date(item.createdAt).toLocaleDateString(isVi ? 'vi-VN' : 'en-US')}
                    </td>
                    <td className="py-3.5 px-4">{getStatusBadge(item.status)}</td>
                    <td className="py-3.5 px-4 font-medium text-[var(--state-success-text)]">
                      +{item.referrerRewardMonths || 2} {isVi ? 'tháng miễn phí' : 'months free'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-12 border border-dashed border-[var(--border-default)] rounded-xl text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center mx-auto">
              <Gift size={24} weight="regular" />
            </div>
            <div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                {isVi ? 'Chưa có lượt giới thiệu nào' : 'No referrals yet'}
              </div>
              <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto mt-1">
                {isVi
                  ? 'Hãy chia sẻ liên kết của bạn hoặc gửi thông tin đối tác studio để bắt đầu nhận 2 tháng sử dụng miễn phí cho mỗi studio kích hoạt!'
                  : 'Share your link or submit a studio referral to start earning 2 free months for each activated studio!'}
              </p>
            </div>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setIsModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-semibold rounded-lg shadow-xs transition-colors"
              >
                <Plus size={14} weight="bold" />
                <span>{isVi ? 'Giới thiệu studio đầu tiên' : 'Refer your first studio'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── 7. QUICK REFERRAL MODAL (REAL POST TO POSTGRESQL) ── */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-5 border border-[var(--border-default)]">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                {isVi ? 'Gửi thông tin giới thiệu đối tác Studio' : 'Refer a Studio Partner'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                setFormError(null)
                submitMutation.mutate(formData)
              }}
              className="space-y-4 text-xs"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1">{isVi ? 'Tên đối tác' : 'First Name'} *</label>
                  <input
                    type="text"
                    required
                    value={formData.referralFirstName}
                    onChange={(e) => setFormData({ ...formData, referralFirstName: e.target.value })}
                    placeholder={isVi ? 'Ngọc' : 'Jane'}
                    className="w-full bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1">{isVi ? 'Họ đối tác' : 'Last Name'} *</label>
                  <input
                    type="text"
                    required
                    value={formData.referralLastName}
                    onChange={(e) => setFormData({ ...formData, referralLastName: e.target.value })}
                    placeholder={isVi ? 'Lê' : 'Doe'}
                    className="w-full bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">{isVi ? 'Email đối tác' : 'Email'} *</label>
                <input
                  type="email"
                  required
                  value={formData.referralEmail}
                  onChange={(e) => setFormData({ ...formData, referralEmail: e.target.value })}
                  placeholder="contact@studio.vn"
                  className="w-full bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1">{isVi ? 'Số điện thoại' : 'Phone'} *</label>
                  <input
                    type="tel"
                    required
                    value={formData.referralPhone}
                    onChange={(e) => setFormData({ ...formData, referralPhone: e.target.value })}
                    placeholder="0912345678"
                    className="w-full bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1">{isVi ? 'Tỉnh / Thành phố' : 'City / Location'} *</label>
                  <input
                    type="text"
                    required
                    value={formData.referralLocation}
                    onChange={(e) => setFormData({ ...formData, referralLocation: e.target.value })}
                    placeholder={isVi ? 'Hồ Chí Minh' : 'Ho Chi Minh City'}
                    className="w-full bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">{isVi ? 'Tên Studio / Phòng tập' : 'Studio Name'} *</label>
                <input
                  type="text"
                  required
                  value={formData.referralStudioName}
                  onChange={(e) => setFormData({ ...formData, referralStudioName: e.target.value })}
                  placeholder={isVi ? 'Studio Pilates Thảo Điền' : 'Pilates Studio Boutique'}
                  className="w-full bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {formError && (
                <div className="p-2.5 rounded-lg bg-[var(--state-danger-bg)] border border-[var(--state-danger-border)] text-[var(--state-danger-text)] text-xs">
                  {formError}
                </div>
              )}

              {formSuccess && (
                <div className="p-2.5 rounded-lg bg-[var(--state-success-bg)] border border-[var(--state-success-border)] text-[var(--state-success-text)] text-xs flex items-center gap-1.5">
                  <CheckCircle size={16} weight="fill" />
                  <span>{formSuccess}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-[var(--border-strong)] rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] font-medium"
                >
                  {isVi ? 'Hủy' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={submitMutation.isPending}
                  className="px-5 py-2 bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-50 text-white rounded-lg font-semibold flex items-center gap-1.5"
                >
                  {submitMutation.isPending && <CircleNotch size={14} className="animate-spin" />}
                  <span>{isVi ? 'Gửi giới thiệu' : 'Submit Referral'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
