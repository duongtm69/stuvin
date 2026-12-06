'use client'

/**
 * apps/web/app/(dashboard)/apps/integrations/integrations-client.tsx
 *
 * Dedicated Integrations page — Connect external tools and services with Studio.
 * Live DB sync from /api/apps/integrations, search, category filters.
 */

import React, { useState, useMemo } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Gear,
  PlugsConnected,
  Info,
  ArrowsClockwise,
  MagnifyingGlass,
  CirclesFour,
  ArrowRight,
  VideoCamera,
  Bank,
  CreditCard,
  ChatCircleText,
  DeviceMobile,
  Broadcast,
  Cloud,
  CalendarCheck,
  Megaphone,
  Star,
  type Icon as PhosphorIcon,
} from '@phosphor-icons/react'
import { PageHeader } from '@/components/ui/shared'

export interface IntegrationItem {
  id: string
  name: string
  nameVi?: string
  provider: string
  category: 'PAYMENT' | 'MESSAGING' | 'CALENDAR' | 'MARKETING' | 'VIDEO'
  description: string
  descriptionVi?: string
  status: 'CONNECTED' | 'AVAILABLE' | 'COMING_SOON'
  iconContainerClass: string
  Icon: PhosphorIcon
  settingsUrl: string
  configuredDetails?: string
}

export const INTEGRATIONS_LIST: IntegrationItem[] = [
  {
    id: 'zoom',
    name: 'Zoom',
    nameVi: 'Zoom',
    provider: 'Zoom Video Communications',
    category: 'VIDEO',
    description: 'Automatically create, update, or delete Zoom meetings when online classes are scheduled or cancelled in your studio calendar.',
    descriptionVi: 'Tự động tạo, cập nhật hoặc hủy phòng họp Zoom khi lớp học trực tuyến được lên lịch hoặc hủy trên lịch studio.',
    status: 'AVAILABLE',
    iconContainerClass: 'bg-blue-500/12 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400 border border-blue-500/20',
    Icon: VideoCamera,
    settingsUrl: '/settings?tab=developer&sub=zoom',
  },
  {
    id: 'stripe',
    name: 'Stripe',
    nameVi: 'Stripe',
    provider: 'Stripe, Inc.',
    category: 'PAYMENT',
    description: 'Accept international credit/debit cards, Apple Pay, Google Pay, and automated recurring member subscriptions directly into your studio Stripe merchant account.',
    descriptionVi: 'Nhận thanh toán thẻ quốc tế (Visa/Mastercard), Apple Pay, Google Pay và gia hạn gói hội viên tự động trực tiếp vào tài khoản Stripe của studio.',
    status: 'AVAILABLE',
    iconContainerClass: 'bg-indigo-500/12 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-400 border border-indigo-500/20',
    Icon: CreditCard,
    settingsUrl: '/settings?tab=payments&provider=stripe',
  },
  {
    id: 'sepay-vietqr',
    name: 'SePay / VietQR',
    nameVi: 'SePay / VietQR',
    provider: 'SePay Vietnam',
    category: 'PAYMENT',
    description: 'Automated bank statement reconciliation and real-time invoice matching via dynamic VietQR. Supports all major Vietnamese banks.',
    descriptionVi: 'Tự động đối soát sao kê ngân hàng và khớp hóa đơn theo thời gian thực qua VietQR động. Hỗ trợ các ngân hàng lớn tại Việt Nam.',
    status: 'AVAILABLE',
    iconContainerClass: 'bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/20',
    Icon: Bank,
    settingsUrl: '/settings?tab=payments',
  },
  {
    id: 'zalo-zns',
    name: 'Two-Way Zalo OA',
    nameVi: 'Zalo OA 2 Chiều',
    provider: 'VNG / Zalo',
    category: 'MESSAGING',
    description: 'Two-way messaging via Zalo Official Account. >95% open rate, free for verified OAs. Receive student replies directly in Unified Inbox.',
    descriptionVi: 'Nhắn tin 2 chiều qua Zalo Official Account. Tỷ lệ đọc >95%, miễn phí cho OA verified. Hỗ trợ nhận tin nhắn từ học viên trực tiếp vào Hộp thư hợp nhất.',
    status: 'AVAILABLE',
    iconContainerClass: 'bg-emerald-500/12 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 border border-emerald-500/20',
    Icon: ChatCircleText,
    settingsUrl: '/settings/messaging?tab=zalo',
  },
  {
    id: 'android-sms-gateway',
    name: 'Android SMS Gateway',
    nameVi: 'Android SMS Gateway',
    provider: 'Open Source / Self-hosted',
    category: 'MESSAGING',
    description: '0 VND platform fee — domestic Vietnam SMS via your studio SIM card. Run an open-source app on an Android phone using your standard carrier plan.',
    descriptionVi: '0đ phí nền tảng — SMS nội địa Việt Nam qua SIM của Studio. Dùng điện thoại Android chạy ứng dụng mã nguồn mở, gửi SMS không giới hạn bằng gói cước thông thường.',
    status: 'AVAILABLE',
    iconContainerClass: 'bg-teal-500/12 text-teal-600 dark:bg-teal-500/20 dark:text-teal-400 border border-teal-500/20',
    Icon: DeviceMobile,
    settingsUrl: '/settings/messaging?tab=android',
  },
  {
    id: 'telnyx-sms',
    name: 'Telnyx SMS',
    nameVi: 'Telnyx SMS',
    provider: 'Telnyx LLC',
    category: 'MESSAGING',
    description: 'Low-cost international SMS (~$0.004/SMS, ~100 VND). Supports two-way messaging with student replies routed to Unified Inbox. 40-50% cheaper than Twilio.',
    descriptionVi: 'SMS quốc tế giá tối ưu (~$0.004/SMS, ~100đ). Hỗ trợ 2 chiều — nhận SMS phản hồi từ học viên vào Hộp thư hợp nhất. Tiết kiệm 40-50% so với Twilio.',
    status: 'AVAILABLE',
    iconContainerClass: 'bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/20',
    Icon: Broadcast,
    settingsUrl: '/settings/messaging?tab=telnyx',
  },
  {
    id: 'twilio-sms',
    name: 'Twilio SMS (Fallback)',
    nameVi: 'Twilio SMS (Dự phòng)',
    provider: 'Twilio Inc.',
    category: 'MESSAGING',
    description: 'Fallback international SMS (~$0.0079/SMS, ~190 VND). Global standard across 180+ countries. Automatically used when Telnyx fails in AUTO mode.',
    descriptionVi: 'SMS quốc tế dự phòng (~$0.0079/SMS, ~190đ). Chuẩn mực toàn cầu, độ phủ 180+ quốc gia. Tự động dùng khi Telnyx thất bại ở chế độ AUTO.',
    status: 'AVAILABLE',
    iconContainerClass: 'bg-amber-500/12 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400 border border-amber-500/20',
    Icon: Cloud,
    settingsUrl: '/settings/messaging?tab=twilio',
  },
  {
    id: 'google-calendar',
    name: 'Google Calendar Sync',
    nameVi: 'Đồng bộ Google Calendar',
    provider: 'Google Workspace',
    category: 'CALENDAR',
    description: 'Bi-directional sync of instructor class schedules and service appointments to Google Calendar. Students also get calendar invites.',
    descriptionVi: 'Đồng bộ hai chiều lịch dạy của giáo viên và lịch hẹn dịch vụ lên Google Calendar. Học viên cũng nhận lời mời lịch tự động.',
    status: 'AVAILABLE',
    iconContainerClass: 'bg-amber-500/12 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400 border border-amber-500/20',
    Icon: CalendarCheck,
    settingsUrl: '/settings?tab=developer&sub=google-calendar',
  },
  {
    id: 'meta-pixel',
    name: 'Meta Pixel & Conversion API',
    nameVi: 'Meta Pixel & Conversion API',
    provider: 'Meta Business',
    category: 'MARKETING',
    description: 'Track lead conversions and trial bookings from Facebook and Instagram ads to your public studio booking page. Server-side API for accuracy.',
    descriptionVi: 'Theo dõi chuyển đổi khách tiềm năng và đặt lịch học thử từ quảng cáo Facebook & Instagram trên trang đặt lịch studio. Hỗ trợ API phía máy chủ chính xác cao.',
    status: 'AVAILABLE',
    iconContainerClass: 'bg-blue-500/12 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400 border border-blue-500/20',
    Icon: Megaphone,
    settingsUrl: '/marketing/ads',
  },
  {
    id: 'google-reviews',
    name: 'Google Business Reviews',
    nameVi: 'Đánh giá Google Business',
    provider: 'Google Business Profile',
    category: 'MARKETING',
    description: 'Automated 5-star review request prompts sent to satisfied students following completed sessions. Direct link to your Google Business profile.',
    descriptionVi: 'Tự động gửi lời mời đánh giá 5 sao đến học viên hài lòng sau khi hoàn thành buổi học, kèm đường dẫn trực tiếp tới hồ sơ Google Business.',
    status: 'AVAILABLE',
    iconContainerClass: 'bg-rose-500/12 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400 border border-rose-500/20',
    Icon: Star,
    settingsUrl: '/marketing/reviews',
  },
]

const CATEGORIES = [
  { key: 'ALL', label: 'All integrations', labelVi: 'Tất cả tích hợp' },
  { key: 'PAYMENT', label: 'Payments', labelVi: 'Thanh toán' },
  { key: 'MESSAGING', label: 'Messaging & SMS', labelVi: 'Tin nhắn & SMS' },
  { key: 'CALENDAR', label: 'Calendar', labelVi: 'Lịch biểu' },
  { key: 'MARKETING', label: 'Marketing & Ads', labelVi: 'Marketing & Quảng cáo' },
  { key: 'VIDEO', label: 'Video Conferencing', labelVi: 'Họp trực tuyến' },
]

export function IntegrationsClient() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const queryClient = useQueryClient()
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL')
  const [searchTerm, setSearchTerm] = useState('')

  const getCategoryLabel = (category: IntegrationItem['category']) => {
    const found = CATEGORIES.find((c) => c.key === category)
    if (!found) return category
    return isVi ? found.labelVi : found.label
  }

  // Load live dynamic integration statuses from real DB API
  const { data: integrationsData, isRefetching, refetch } = useQuery({
    queryKey: ['apps-integrations'],
    queryFn: async () => {
      const res = await fetch('/api/apps/integrations')
      if (!res.ok) throw new Error(isVi ? 'Không thể tải danh sách tích hợp' : 'Failed to load integrations')
      return res.json() as Promise<{
        success: boolean
        integrations: Record<string, { status: 'CONNECTED' | 'AVAILABLE' | 'COMING_SOON'; configuredDetails?: string }>
      }>
    },
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
    retry: 2,
  })

  const liveIntegrations = useMemo(() => {
    return INTEGRATIONS_LIST.map((integ) => {
      const live = integrationsData?.integrations?.[integ.id]
      if (live) {
        return {
          ...integ,
          status: live.status,
          configuredDetails: live.configuredDetails ?? integ.configuredDetails,
        }
      }
      return integ
    })
  }, [integrationsData])

  const filteredIntegrations = useMemo(() => {
    return liveIntegrations.filter((integ) => {
      const matchesCat =
        selectedCategory === 'ALL' || integ.category === selectedCategory
      const q = searchTerm.trim().toLowerCase()
      const displayName = (isVi ? integ.nameVi ?? integ.name : integ.name).toLowerCase()
      const displayDesc = (isVi ? integ.descriptionVi ?? integ.description : integ.description).toLowerCase()
      const matchesSearch =
        !q ||
        displayName.includes(q) ||
        integ.name.toLowerCase().includes(q) ||
        integ.provider.toLowerCase().includes(q) ||
        displayDesc.includes(q)
      return matchesCat && matchesSearch
    })
  }, [liveIntegrations, selectedCategory, searchTerm, isVi])

  return (
    <div className="space-y-6 max-w-full">
      {/* Header */}
      <PageHeader
        title={isVi ? 'Tích hợp' : 'Integrations'}
        subtitle={
          isVi
            ? 'Kết nối các công cụ và dịch vụ bên ngoài với studio của bạn'
            : 'Connect external tools and services with your studio'
        }
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                refetch()
                queryClient.invalidateQueries({ queryKey: ['apps-integrations'] })
              }}
              disabled={isRefetching}
              className="p-2 rounded-xl border border-[var(--border-default)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
              title={isVi ? 'Làm mới' : 'Refresh'}
            >
              <ArrowsClockwise size={15} className={isRefetching ? 'animate-spin' : ''} />
            </button>
            <Link
              href="/apps"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-primary)] transition-colors shadow-xs"
            >
              <CirclesFour size={14} weight="bold" />
              <span>{isVi ? 'Kho ứng dụng' : 'App Store'}</span>
              <ArrowRight size={13} weight="bold" />
            </Link>
          </div>
        }
      />

      {/* Studio-scope clarification banner */}
      <div className="p-4 rounded-2xl border border-[var(--state-info-border)] bg-[var(--state-info-bg)] flex items-start gap-3">
        <Info size={18} className="text-[var(--state-info-text)] shrink-0 mt-0.5" weight="fill" />
        <div className="text-xs text-[var(--state-info-text)] leading-relaxed">
          {isVi ? (
            <>
              <strong>Chỉ áp dụng cho tích hợp của studio.</strong> Các thay đổi tại đây chỉ ảnh hưởng tới cấu hình của{' '}
              <strong>riêng studio này</strong>, không ảnh hưởng toàn nền tảng STUVIN hay các studio khác. Mỗi studio quản lý kết nối bên thứ ba độc lập.
            </>
          ) : (
            <>
              <strong>Studio integrations only.</strong> Changes here affect configuration for{' '}
              <strong>this studio only</strong>, not the entire STUVIN platform or other studios. Each studio manages its own third-party service connections independently.
            </>
          )}
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((cat) => {
            const isSelected = selectedCategory === cat.key
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => setSelectedCategory(cat.key)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--border-default)]/40'
                }`}
              >
                {isVi ? cat.labelVi : cat.label}
              </button>
            )
          })}
        </div>

        <div className="relative min-w-[220px]">
          <MagnifyingGlass
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <input
            type="text"
            placeholder={isVi ? 'Tìm kiếm tích hợp...' : 'Search integrations...'}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] transition-colors"
          />
        </div>
      </div>

      {/* Integrations Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredIntegrations.map((integ) => {
          const isConnected = integ.status === 'CONNECTED'
          const IconComp = integ.Icon
          return (
            <div
              key={integ.id}
              className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] hover:shadow-md transition-all flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${integ.iconContainerClass}`}
                  >
                    <IconComp size={22} weight="duotone" />
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      isConnected
                        ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)]'
                        : integ.status === 'COMING_SOON'
                        ? 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)] border border-[var(--border-default)]'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {isConnected && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    )}
                    {isConnected
                      ? isVi
                        ? 'Đã kết nối'
                        : 'Connected'
                      : integ.status === 'COMING_SOON'
                        ? isVi
                          ? 'Sắp ra mắt'
                          : 'Coming soon'
                        : isVi
                          ? 'Chưa kết nối'
                          : 'Not connected'}
                  </span>
                </div>

                <div>
                  <h3 className="font-bold text-[var(--text-primary)] text-sm">
                    {isVi ? integ.nameVi ?? integ.name : integ.name}
                  </h3>
                  <p className="text-[11px] font-medium text-[var(--text-muted)]">{integ.provider}</p>
                  <p className="text-xs text-[var(--text-secondary)] mt-2 leading-relaxed">
                    {isVi ? integ.descriptionVi ?? integ.description : integ.description}
                  </p>
                  {integ.configuredDetails && (
                    <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-muted)] text-[11px] text-[var(--text-secondary)] font-mono">
                      {integ.configuredDetails}
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--border-default)] flex items-center justify-between">
                <span className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">
                  {getCategoryLabel(integ.category)}
                </span>
                <Link
                  href={integ.settingsUrl}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-default)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-primary)] text-xs font-semibold shadow-xs no-underline transition-colors ${
                    integ.status === 'COMING_SOON' ? 'pointer-events-none opacity-50' : ''
                  }`}
                >
                  {isConnected ? (
                    <>
                      <Gear size={13} weight="bold" />
                      {isVi ? 'Cấu hình' : 'Configure'}
                    </>
                  ) : (
                    <>
                      <PlugsConnected size={13} weight="bold" />
                      {isVi ? 'Kết nối' : 'Connect'}
                    </>
                  )}
                </Link>
              </div>
            </div>
          )
        })}
      </div>

      {filteredIntegrations.length === 0 && (
        <div className="py-16 text-center text-sm text-[var(--text-muted)]">
          {isVi
            ? 'Không tìm thấy tích hợp nào phù hợp với từ khóa tìm kiếm.'
            : 'No integrations found matching your search.'}
        </div>
      )}
    </div>
  )
}
