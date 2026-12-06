'use client'

/**
 * apps/web/app/customer/referral/page.tsx
 *
 * Customer Refer & Earn Page — STUVIN Parity.
 * Direct value credits (Money Credits & Class Credits) — Zero Loyalty Points.
 * Sub-navigation: "Recommend a host" and "Recommend STUVIN to a business".
 * 100% real database integration — zero mock data.
 */

import React, { useState, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  Copy,
  Check,
  MagnifyingGlass,
  ArrowRight,
  CheckCircle,
  SpinnerGap,
  Clock,
  Gift,
} from '@phosphor-icons/react'

// ── Types ──
interface HostItem {
  id: string
  name: string
  slug: string
  logo: string | null
}

interface ReferredFriend {
  id: string
  name: string
  email: string
  avatarUrl: string | null
  status: string
  createdAt: string
  rewardFormatted: string
}

interface B2BReferral {
  id: string
  referralCode: string
  studioName: string
  contactName: string
  contactEmail: string
  contactPhone: string
  location: string
  status: string
  createdAt: string
  referrerRewardMonths?: number
  referralRewardMonths?: number
}

interface CustomerReferralResponse {
  success: boolean
  hosts: HostItem[]
  selectedHost: HostItem | null
  referralCode: string
  referralLink: string
  rewardPolicy: string
  plan: {
    referrerRewardType: 'MONEY_CREDIT' | 'CLASS_CREDIT'
    referrerRewardAmount: number
    referrerRewardFormatted: string
    refereeRewardType: 'MONEY_CREDIT' | 'CLASS_CREDIT'
    refereeRewardAmount: number
    refereeRewardFormatted: string
  }
  stats: {
    totalReferred: number
    successfulReferrals: number
    earnedRewardFormatted: string
  }
  referredFriends: ReferredFriend[]
  b2bReferrals: B2BReferral[]
}

// ── Vector Illustration: Diamond in Hand (STUVIN Image 1 Parity) ──
function DiamondHandIllustration() {
  return (
    <div className="w-20 h-20 sm:w-24 sm:h-24 flex items-center justify-center shrink-0">
      <svg
        viewBox="0 0 120 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full text-[#5B52D6]"
      >
        {/* Diamond */}
        <path
          d="M60 16L78 36H42L60 16Z"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="#EEF2FF"
        />
        <path
          d="M42 36L60 62L78 36"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="#EEF2FF"
        />
        <path
          d="M60 16V62"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M51 36L60 62L69 36"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Hand Supporting Diamond */}
        <path
          d="M26 84C26 84 32 74 46 75C60 76 74 74 88 68C93 66 98 70 96 75C94 79 88 84 80 87C68 92 56 94 48 94L26 94"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M24 72C24 72 30 76 34 82L34 100C34 102 32 104 30 104L20 104C18 104 16 102 16 100L16 78C16 74.7 18.7 72 22 72L24 72Z"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="#F5F3FF"
        />
        <path
          d="M46 75C46 75 56 79 66 80"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
    </div>
  )
}

// ── Social Icons (SVG) ──
function FacebookIcon() {
  return (
    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
    </svg>
  )
}

function MessengerIcon() {
  return (
    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
      <path d="M12 0C5.373 0 0 4.974 0 11.111c0 3.498 1.744 6.614 4.469 8.654V24l4.088-2.242c1.085.3 2.238.464 3.443.464 6.627 0 12-4.975 12-11.111C24 4.974 18.627 0 12 0zm1.191 14.963l-3.055-3.26-5.963 3.26 6.559-6.963 3.13 3.259 5.889-3.259-6.56 6.963z" />
    </svg>
  )
}

function WhatsAppIcon() {
  return (
    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
      <path d="M17.472 14.382c-.301-.15-1.782-.879-2.058-.98-.276-.1-.477-.15-.678.15-.201.301-.778.98-.954 1.18-.176.2-.352.226-.653.075s-1.272-.469-2.424-1.496c-.896-.799-1.501-1.786-1.677-2.087-.176-.301-.019-.464.132-.614.136-.135.301-.351.452-.527.15-.176.201-.301.301-.502.1-.2.05-.376-.025-.526-.075-.15-.678-1.634-.929-2.237-.245-.588-.493-.508-.678-.517-.175-.009-.376-.011-.577-.011s-.527.075-.803.376c-.276.301-1.054 1.03-1.054 2.511s1.079 2.912 1.23 3.113c.15.201 2.124 3.243 5.145 4.549.719.311 1.28.497 1.718.636.722.23 1.378.197 1.9-.12.576-.35 1.782-.728 2.033-1.43.25-.702.25-1.304.175-1.43-.075-.125-.276-.201-.577-.351zM12.042 21.928c-1.8 0-3.56-.484-5.1-1.402l-.365-.217-3.793.995 1.013-3.697-.238-.379c-1.01-1.608-1.545-3.479-1.545-5.395 0-5.503 4.478-9.981 9.984-9.981 2.666 0 5.172 1.038 7.058 2.924 1.886 1.887 2.924 4.393 2.923 7.059 0 5.505-4.478 9.983-9.985 9.983z" />
    </svg>
  )
}

function TwitterXIcon() {
  return (
    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  )
}

export default function CustomerReferralPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex items-center justify-center p-16">
          <SpinnerGap className="w-8 h-8 animate-spin text-[#5B52D6]" />
        </div>
      }
    >
      <CustomerReferralContent />
    </React.Suspense>
  )
}

function CustomerReferralContent() {
  const locale = useLocale()
  const isEn = locale === 'en'
  const searchParams = useSearchParams()

  // ── Sub-navigation derived from URL searchParams (STUVIN Parity) ──
  const tabParam = searchParams?.get('tab')
  const activeTab: 'recommend-host' | 'recommend-stuvin' =
    tabParam === 'stuvin' || tabParam === 'business' ? 'recommend-stuvin' : 'recommend-host'

  // ── Host Filter State ──
  const [selectedHostId, setSelectedHostId] = useState<string>('')
  const [hostSearchQuery, setHostSearchQuery] = useState('')
  const [friendSearchQuery, setFriendSearchQuery] = useState('')

  // ── Copy Feedback State ──
  const [copiedLink, setCopiedLink] = useState(false)
  const [copiedCode, setCopiedCode] = useState(false)

  // ── B2B Referral Public Link ──
  const b2bReferralUrl =
    typeof window !== 'undefined'
      ? `${window.location.protocol}//${
          window.location.hostname.endsWith('localhost') || window.location.hostname === 'localhost'
            ? `localhost${window.location.port ? `:${window.location.port}` : ''}`
            : process.env.NEXT_PUBLIC_APP_DOMAIN || 'stuvin.com'
        }/referral`
      : 'http://localhost:4000/referral'

  // ── Query Customer Referral Engine (100% Real Database Data, Zero Loyalty Points) ──
  const { data, isLoading } = useQuery<CustomerReferralResponse>({
    queryKey: ['customer-referral', selectedHostId],
    queryFn: async () => {
      const url = selectedHostId
        ? `/api/customer/referral?hostId=${encodeURIComponent(selectedHostId)}`
        : '/api/customer/referral'
      const res = await fetch(url)
      if (!res.ok) throw new Error('Failed to load referral details')
      return res.json()
    },
  })

  const hosts = data?.hosts || []
  const selectedHost = data?.selectedHost || hosts[0] || null
  const referralCode = data?.referralCode || ''
  const referralLink = data?.referralLink || ''
  const plan = data?.plan || {
    referrerRewardType: 'MONEY_CREDIT',
    referrerRewardAmount: 100000,
    referrerRewardFormatted: '100.000 ₫ credit',
    refereeRewardType: 'MONEY_CREDIT',
    refereeRewardAmount: 100000,
    refereeRewardFormatted: '100.000 ₫ credit',
  }
  const referredFriends = data?.referredFriends || []

  // ── Filter Hosts by Search Query ──
  const filteredHosts = useMemo(() => {
    if (!hostSearchQuery.trim()) return hosts
    const q = hostSearchQuery.toLowerCase().trim()
    return hosts.filter((h) => h.name.toLowerCase().includes(q) || h.slug.toLowerCase().includes(q))
  }, [hosts, hostSearchQuery])

  // ── Filter Referred Friends by Search Query ──
  const filteredFriends = useMemo(() => {
    if (!friendSearchQuery.trim()) return referredFriends
    const q = friendSearchQuery.toLowerCase().trim()
    return referredFriends.filter(
      (f) => f.name.toLowerCase().includes(q) || f.email.toLowerCase().includes(q),
    )
  }, [referredFriends, friendSearchQuery])

  // ── Copy Link & Code Handlers ──
  const handleCopyLink = () => {
    if (!referralLink) return
    navigator.clipboard.writeText(referralLink)
    setCopiedLink(true)
    setTimeout(() => setCopiedLink(false), 2500)
  }

  const handleCopyCode = () => {
    if (!referralCode) return
    navigator.clipboard.writeText(referralCode)
    setCopiedCode(true)
    setTimeout(() => setCopiedCode(false), 2500)
  }

  // ── Social Sharing Helpers (STUVIN Chat Mockup Parity: "Sign up with my link, you get $30 in credits!") ──
  const shareText = isEn
    ? `Join me at ${selectedHost?.name || 'our studio'} on STUVIN! Sign up with my link, you get ${plan.refereeRewardFormatted}:`
    : `Cùng tập luyện tại ${selectedHost?.name || 'studio'} với mình trên STUVIN nhé! Đăng ký qua link của mình nhận ngay ${plan.refereeRewardFormatted}:`

  const handleShareFacebook = () => {
    const url = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(referralLink)}`
    window.open(url, '_blank', 'width=600,height=450')
  }

  const handleShareMessenger = () => {
    const url = `fb-messenger://share/?link=${encodeURIComponent(referralLink)}&app_id=291494419107518`
    window.open(url, '_blank')
  }

  const handleShareWhatsApp = () => {
    const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(`${shareText} ${referralLink}`)}`
    window.open(url, '_blank')
  }

  const handleShareTwitter = () => {
    const url = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(referralLink)}`
    window.open(url, '_blank', 'width=600,height=450')
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 font-inter space-y-6">
      {/* ── Sub-Navigation: STUVIN Parity ── */}
      <div className="flex items-center gap-2 border-b border-[#E2E8F0] pb-3">
        <a
          href="/customer/referral"
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all no-underline ${
            activeTab === 'recommend-host'
              ? 'bg-[#5B52D6] text-white shadow-xs'
              : 'text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100'
          }`}
        >
          {isEn ? 'Recommend a host' : 'Giới thiệu studio'}
        </a>
        <a
          href="/customer/referral?tab=stuvin"
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all no-underline ${
            activeTab === 'recommend-stuvin'
              ? 'bg-[#5B52D6] text-white shadow-xs'
              : 'text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100'
          }`}
        >
          {isEn ? 'Recommend STUVIN to a business' : 'Giới thiệu STUVIN cho doanh nghiệp'}
        </a>
      </div>

      {isLoading ? (
        <div className="flex flex-col items-center justify-center p-16 gap-3 text-[#64748B]">
          <SpinnerGap className="w-8 h-8 animate-spin text-[#5B52D6]" />
          <span className="text-xs">{isEn ? 'Loading referral engine...' : 'Đang tải thông tin giới thiệu...'}</span>
        </div>
      ) : (
        <>
          {/* =========================================================================
              VIEW 1: RECOMMEND A HOST (STUVIN IMAGE 2 PARITY)
          ========================================================================== */}
          {activeTab === 'recommend-host' && (
            <div className="space-y-6">
              {/* Header */}
              <div className="space-y-1">
                <h1 className="text-2xl sm:text-[28px] font-bold text-[#0F172A] font-manrope tracking-tight">
                  {isEn ? 'Recommend a host to your friends' : 'Giới thiệu studio cho bạn bè'}
                </h1>
                <p className="text-sm text-[#64748B]">
                  {isEn
                    ? "Share a link to the host's events list and get rewarded according to the host's referral plan."
                    : "Chia sẻ liên kết đến danh sách lịch sự kiện của studio và nhận phần thưởng tín dụng/buổi tập theo chính sách của studio."}
                </p>
              </div>

              {/* ── CARD 1: Step 1: Select a Host ── */}
              <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-xs space-y-5">
                <h2 className="text-base font-bold text-[#0F172A] font-manrope">
                  {isEn ? 'Step 1: Select a Host' : 'Bước 1: Chọn Studio'}
                </h2>

                {/* Host Selection Pills */}
                <div className="flex flex-wrap items-center gap-2.5">
                  {filteredHosts.map((h) => {
                    const isSelected = selectedHost?.id === h.id
                    return (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => setSelectedHostId(h.id)}
                        className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#5B52D6] text-white shadow-xs'
                            : 'bg-white border border-[#CBD5E1] text-[#334155] hover:border-[#94A3B8] hover:bg-slate-50'
                        }`}
                      >
                        {h.name === 'PUSW Yoga & Pilates Boutique' ? 'PUSW' : h.name}
                      </button>
                    )
                  })}
                </div>

                {/* Search for favorite host */}
                <div className="relative max-w-sm">
                  <MagnifyingGlass size={16} className="absolute left-3.5 top-3 text-[#94A3B8]" />
                  <input
                    type="text"
                    value={hostSearchQuery}
                    onChange={(e) => setHostSearchQuery(e.target.value)}
                    placeholder={isEn ? 'Search for your favorite host...' : 'Tìm kiếm studio của bạn...'}
                    className="w-full pl-10 pr-4 py-2.5 bg-white border border-[#CBD5E1] rounded-xl text-xs text-[#0F172A] placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#5B52D6]/20 focus:border-[#5B52D6]"
                  />
                </div>

                {/* Selected Host Indicator & STUVIN Direct Credits Callout */}
                <div className="pt-2 border-t border-[#F1F5F9] space-y-2">
                  <div className="text-sm font-bold text-[#0F172A]">
                    <span>{isEn ? 'Selected Host: ' : 'Studio đã chọn: '}</span>
                    <span className="text-[#5B52D6]">{selectedHost?.name || 'PUSW Yoga & Pilates Boutique'}</span>
                  </div>

                  <div className="p-3.5 bg-gradient-to-r from-[#FAF5FF] to-[#EEF2FF] border border-[#E0E7FF] rounded-xl flex items-center gap-2.5 text-xs text-[#4338CA]">
                    <Gift size={18} weight="fill" className="text-[#6366F1] shrink-0" />
                    <span className="font-medium leading-relaxed">
                      {data?.rewardPolicy || (isEn
                        ? `Give friends ${plan.refereeRewardFormatted} on signup. Earn ${plan.referrerRewardFormatted} when they complete their first class!`
                        : `Tặng bạn bè ${plan.refereeRewardFormatted} khi đăng ký. Bạn nhận ngay ${plan.referrerRewardFormatted} khi bạn bè hoàn thành buổi tập đầu tiên!`)}
                    </span>
                  </div>
                </div>
              </div>

              {/* ── CARD 2: Step 2: Share Your Invite Link ── */}
              <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[#0F172A] font-manrope">
                    {isEn ? 'Step 2: Share Your Invite Link' : 'Bước 2: Chia sẻ link mời của bạn'}
                  </h2>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-[#64748B] font-medium hidden sm:inline">
                      {isEn ? 'Referral code:' : 'Mã giới thiệu:'}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-[#0F172A] rounded-lg font-mono font-bold text-xs transition-colors cursor-pointer flex items-center gap-1.5"
                      title={isEn ? 'Click to copy referral code' : 'Nhấp để sao chép mã'}
                    >
                      <span>{referralCode || '...'}</span>
                      {copiedCode ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                    </button>
                  </div>
                </div>

                {/* Invite Link Box (STUVIN Parity) */}
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] p-4 rounded-xl font-mono text-xs sm:text-sm text-[#1E293B] break-all select-all font-medium">
                  {referralLink || (isEn ? 'Loading referral link...' : 'Đang tải liên kết giới thiệu...')}
                </div>

                {/* Social Share Icons Row (STUVIN Parity) */}
                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="w-9 h-9 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 flex items-center justify-center text-[#475569] hover:text-[#0F172A] transition-all cursor-pointer shadow-2xs"
                    title={isEn ? 'Copy link to clipboard' : 'Sao chép link vào bộ nhớ tạm'}
                  >
                    {copiedLink ? <Check size={18} className="text-emerald-600 font-bold" /> : <Copy size={18} />}
                  </button>

                  <button
                    type="button"
                    onClick={handleShareFacebook}
                    className="w-9 h-9 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#1877F2]/10 hover:border-[#1877F2] flex items-center justify-center text-[#1877F2] transition-all cursor-pointer shadow-2xs"
                    title={isEn ? 'Share on Facebook' : 'Chia sẻ lên Facebook'}
                  >
                    <FacebookIcon />
                  </button>

                  <button
                    type="button"
                    onClick={handleShareMessenger}
                    className="w-9 h-9 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#00B2FF]/10 hover:border-[#00B2FF] flex items-center justify-center text-[#0084FF] transition-all cursor-pointer shadow-2xs"
                    title={isEn ? 'Share on Messenger' : 'Gửi qua Messenger'}
                  >
                    <MessengerIcon />
                  </button>

                  <button
                    type="button"
                    onClick={handleShareWhatsApp}
                    className="w-9 h-9 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#25D366]/10 hover:border-[#25D366] flex items-center justify-center text-[#25D366] transition-all cursor-pointer shadow-2xs"
                    title={isEn ? 'Share on WhatsApp' : 'Gửi qua WhatsApp'}
                  >
                    <WhatsAppIcon />
                  </button>

                  <button
                    type="button"
                    onClick={handleShareTwitter}
                    className="w-9 h-9 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-100 flex items-center justify-center text-[#0F172A] transition-all cursor-pointer shadow-2xs"
                    title={isEn ? 'Share on X (Twitter)' : 'Chia sẻ lên X (Twitter)'}
                  >
                    <TwitterXIcon />
                  </button>

                  {copiedLink && (
                    <span className="text-xs font-semibold text-emerald-600 flex items-center gap-1 animate-in fade-in">
                      <CheckCircle size={14} weight="fill" />
                      {isEn ? 'Link copied to clipboard!' : 'Đã sao chép link mời!'}
                    </span>
                  )}
                </div>
              </div>

              {/* ── CARD 3: Friends you have referred (STUVIN Parity) ── */}
              <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="text-base font-bold text-[#0F172A] font-manrope">
                    {isEn ? 'Friends you have referred' : 'Bạn bè bạn đã giới thiệu'}
                  </h2>
                  <div className="text-xs font-medium text-[#64748B] flex items-center gap-3">
                    <span>{isEn ? `Total referred: ${data?.stats.totalReferred || 0}` : `Tổng số bạn bè: ${data?.stats.totalReferred || 0}`}</span>
                    <span className="text-[#CBD5E1]">·</span>
                    <span className="font-bold text-emerald-600">
                      {isEn ? `Rewards earned: ${data?.stats.earnedRewardFormatted || '0 ₫'}` : `Thưởng đã nhận: ${data?.stats.earnedRewardFormatted || '0 ₫'}`}
                    </span>
                  </div>
                </div>

                {/* Search by name or email */}
                <div className="relative max-w-sm">
                  <MagnifyingGlass size={16} className="absolute left-3.5 top-3 text-[#94A3B8]" />
                  <input
                    type="text"
                    value={friendSearchQuery}
                    onChange={(e) => setFriendSearchQuery(e.target.value)}
                    placeholder={isEn ? 'Search by name or email...' : 'Tìm kiếm theo tên hoặc email...'}
                    className="w-full pl-10 pr-4 py-2 bg-white border border-[#CBD5E1] rounded-xl text-xs text-[#0F172A] placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#5B52D6]/20 focus:border-[#5B52D6]"
                  />
                </div>

                {/* List or Empty State */}
                {filteredFriends.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs text-[#334155]">
                      <thead>
                        <tr className="border-b border-[#E2E8F0] text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                          <th className="py-3 px-3">{isEn ? 'Friend' : 'Học viên'}</th>
                          <th className="py-3 px-3">{isEn ? 'Email' : 'Email'}</th>
                          <th className="py-3 px-3">{isEn ? 'Date' : 'Ngày đăng ký'}</th>
                          <th className="py-3 px-3">{isEn ? 'Status' : 'Trạng thái'}</th>
                          <th className="py-3 px-3 text-right">{isEn ? 'Reward' : 'Phần thưởng'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9]">
                        {filteredFriends.map((f) => (
                          <tr key={f.id} className="hover:bg-slate-50 transition-colors">
                            <td className="py-3 px-3 font-semibold text-[#0F172A]">{f.name}</td>
                            <td className="py-3 px-3 text-[#64748B]">{f.email}</td>
                            <td className="py-3 px-3 text-[#64748B]">
                              {new Date(f.createdAt).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}
                            </td>
                            <td className="py-3 px-3">
                              {f.status === 'REWARD_GRANTED' || f.status === 'QUALIFIED' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <Check size={11} weight="bold" />
                                  {isEn ? 'Reward Granted' : 'Đã nhận thưởng'}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  <Clock size={11} />
                                  {isEn ? 'Registered (Pending Workout)' : 'Đã đăng ký (Chờ ca tập)'}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right font-bold text-emerald-600">
                              {f.rewardFormatted}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="py-8 text-center text-xs text-[#64748B] space-y-1">
                    <p className="font-medium text-[#475569]">
                      {isEn ? "You haven't referred anyone yet" : 'Bạn chưa giới thiệu bạn bè nào'}
                    </p>
                    <p className="text-[11px] text-[#94A3B8]">
                      {isEn
                        ? 'Share your invite link above with friends to start earning reward credits together!'
                        : 'Chia sẻ liên kết mời ở Bước 2 cho bạn bè để bắt đầu cùng nhận ưu đãi tín dụng!'}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =========================================================================
              VIEW 2: RECOMMEND STUVIN TO A BUSINESS (STUVIN IMAGE 1 PARITY)
          ========================================================================== */}
          {activeTab === 'recommend-stuvin' && (
            <div className="space-y-6">
              {/* Header */}
              <div className="space-y-1">
                <h1 className="text-2xl sm:text-[28px] font-bold text-[#0F172A] font-manrope tracking-tight">
                  {isEn ? 'Recommend STUVIN to a business' : 'Giới thiệu STUVIN cho doanh nghiệp'}
                </h1>
              </div>

              {/* ── PURPLE HERO BANNER (STUVIN IMAGE 1 PARITY) ── */}
              <div className="bg-[#F5F3FF] border border-[#DDD6FE] rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row items-center justify-between gap-6 shadow-xs">
                {/* Left side: Illustration + Copy */}
                <div className="flex items-center gap-5 sm:gap-6 w-full md:w-auto">
                  <DiamondHandIllustration />
                  <div className="space-y-1 text-sm sm:text-base text-[#4338CA] leading-snug">
                    <p className="font-semibold text-[#3730A3]">
                      {isEn
                        ? 'Do you go to or know of another yoga/pilates studio, gym or salon/spa?'
                        : 'Bạn có đang tập luyện hoặc biết đến studio yoga/pilates, phòng gym hoặc spa nào khác không?'}
                    </p>
                    <p className="text-xs sm:text-sm text-[#4F46E5]/90">
                      {isEn
                        ? 'Help us show them how using STUVIN can be a gamechanger.'
                        : 'Hãy cùng chúng tôi giới thiệu giải pháp quản lý STUVIN vượt trội cho họ.'}
                    </p>
                  </div>
                </div>

                {/* Right side: Refer → Button (Direct link to http://localhost:4000/referral) */}
                <a
                  href={b2bReferralUrl}
                  className="bg-[#5B52D6] hover:bg-[#4d44c7] text-white font-semibold text-sm px-6 py-2.5 rounded-xl transition-all cursor-pointer shadow-xs inline-flex items-center gap-2 shrink-0 self-start md:self-center text-decoration-none"
                >
                  <span>{isEn ? 'Refer' : 'Giới thiệu'}</span>
                  <ArrowRight size={16} weight="bold" />
                </a>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
