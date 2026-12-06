'use client'

import React, { useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  CurrencyCircleDollar,
  Heartbeat,
  ChatCircleDots,
  Megaphone,
  Star,
  Sparkle,
  ArrowRight,
} from '@phosphor-icons/react'
import { PageHeader } from '@/components/ui/shared'

function MarketingClientContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const locale = useLocale()
  const isEn = locale === 'en'

  const tabParam = searchParams.get('tab')

  // Backward compatibility: redirect any legacy ?tab=... to its dedicated page
  useEffect(() => {
    if (tabParam) {
      const routesMap: Record<string, string> = {
        revenue: '/marketing/revenue',
        retention: '/marketing/retention',
        webchat: '/marketing/webchat',
        ads: '/marketing/ads',
        reviews: '/marketing/reviews',
        spotfiller: '/marketing/spotfiller',
        leads: '/marketing/leads',
        campaigns: '/marketing/campaigns',
        automations: '/marketing/automations',
        segments: '/marketing/segments',
        templates: '/marketing/templates',
      }
      if (routesMap[tabParam]) {
        router.replace(routesMap[tabParam])
      }
    }
  }, [tabParam, router])

  const coreModules = [
    {
      title: isEn ? 'Lead Management (CRM Pipeline)' : 'Khách hàng tiềm năng',
      desc: isEn
        ? 'Track client acquisition, conversion stages and inquiry sources entering your pipeline.'
        : 'Theo dõi hành trình chuyển đổi khách tiềm năng từ các kênh vào phễu bán hàng.',
      href: '/marketing/leads',
      icon: '🎯',
      badge: isEn ? 'CRM Pipeline' : 'Phễu CRM',
      badgeBg: '#ECFDF5',
      badgeColor: '#065F46',
    },
    {
      title: isEn ? 'Message & Email Templates' : 'Mẫu tin nhắn & Email',
      desc: isEn
        ? 'Design HTML email templates and transactional SMS/ZNS messages with merge tags.'
        : 'Thiết kế mẫu email HTML và mẫu tin nhắn ZNS với trường cá nhân hóa.',
      href: '/marketing/templates',
      icon: '📐',
      badge: isEn ? 'Editor' : 'Trình soạn thảo',
      badgeBg: '#EEF2FF',
      badgeColor: '#4338CA',
    },
    {
      title: isEn ? 'Broadcast Campaigns' : 'Chiến dịch gửi hàng loạt',
      desc: isEn
        ? 'Send targeted email and notification campaigns to segmented customer audiences.'
        : 'Gửi chiến dịch email & thông báo đến các nhóm học viên mục tiêu có sự đồng ý nhận tin.',
      href: '/marketing/campaigns',
      icon: '📣',
      badge: isEn ? 'Broadcast' : 'Gửi hàng loạt',
      badgeBg: '#EEF2FF',
      badgeColor: '#4338CA',
    },
    {
      title: isEn ? 'Audience Segments' : 'Phân khúc khách hàng',
      desc: isEn
        ? 'Dynamic student filters based on membership plans, attendance frequency and activity.'
        : 'Bộ lọc danh sách học viên động theo điều kiện gói tập, số buổi tham gia và tần suất.',
      href: '/marketing/segments',
      icon: '🎛️',
      badge: isEn ? 'Audience' : 'Tệp khách hàng',
      badgeBg: '#EEF2FF',
      badgeColor: '#4338CA',
    },
    {
      title: isEn ? 'Automations & Sequences' : 'Chuỗi tự động hóa',
      desc: isEn
        ? 'Trigger birthday wishes, expiring package alerts and win-back sequences automatically.'
        : 'Tự động gửi lời chúc mừng sinh nhật, nhắc gia hạn gói tập và chăm sóc học viên ngừng tập.',
      href: '/marketing/automations',
      icon: '⚡',
      badge: isEn ? 'Workflow Engine' : 'Tự động hóa',
      badgeBg: '#FFF7ED',
      badgeColor: '#C2410C',
    },
    {
      title: isEn ? 'Customer Referrals' : 'Chương trình giới thiệu',
      desc: isEn
        ? 'Empower active members to recommend friends and earn membership rewards.'
        : 'Khuyến khích học viên giới thiệu bạn bè và nhận phần thưởng gia hạn theo chính sách studio.',
      href: '/customer-referrals',
      icon: '🎁',
      badge: isEn ? 'Referrals' : 'Giới thiệu',
      badgeBg: '#FDF2F8',
      badgeColor: '#9D174D',
    },
  ]

  const growthApps = [
    {
      title: isEn ? 'Revenue & MRR (AI)' : 'Doanh thu & MRR (AI)',
      desc: isEn
        ? 'AI forecast, high-LTV member cohorts and automatic membership upgrade triggers.'
        : 'Dự báo MRR, phân nhóm học viên giá trị cao và cơ hội nâng cấp thẻ tập tự động.',
      href: '/marketing/revenue',
      icon: CurrencyCircleDollar,
      color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200',
    },
    {
      title: isEn ? 'Retention & Churn Risk (AI)' : 'Giữ chân & Nguy cơ rời bỏ (AI)',
      desc: isEn
        ? 'Detect attendance drops and initiate personalized retention actions before members churn.'
        : 'Phát hiện học viên giảm tần suất tập luyện và chủ động nhắc nhở trước khi mất khách.',
      href: '/marketing/retention',
      icon: Heartbeat,
      color: 'text-rose-600 bg-rose-50 dark:bg-rose-950/40 border-rose-200',
    },
    {
      title: isEn ? 'Lead Capture Widget' : 'Khung chat tư vấn website',
      desc: isEn
        ? 'Add a contact form to your website and save inquiries directly in CRM.'
        : 'Nhúng khung chat và biểu mẫu liên hệ lên website để lưu khách hàng tiềm năng trực tiếp vào CRM.',
      href: '/marketing/webchat',
      icon: ChatCircleDots,
      color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200',
    },
    {
      title: isEn ? 'Ads & UTM Tracking' : 'Theo dõi quảng cáo & UTM',
      desc: isEn
        ? 'Meta Pixel, TikTok Pixel setup, and custom campaign UTM link builder.'
        : 'Gắn mã Pixel Meta, TikTok và tạo đường dẫn theo dõi UTM đo lường từng chiến dịch.',
      href: '/marketing/ads',
      icon: Megaphone,
      color: 'text-blue-600 bg-blue-50 dark:bg-blue-950/40 border-blue-200',
    },
    {
      title: isEn ? 'Reviews Collector' : 'Thu thập đánh giá',
      desc: isEn
        ? 'Automated 5-star Google Review requests sent upon milestone class attendance.'
        : 'Tự động gửi lời mời đánh giá 5 sao Google Maps sau các mốc buổi tập của học viên.',
      href: '/marketing/reviews',
      icon: Star,
      color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40 border-amber-200',
    },
    {
      title: isEn ? 'Spotfiller' : 'Lấp chỗ trống giờ chót',
      desc: isEn
        ? 'Smart occupancy boost rules to fill empty class mats with dynamic promotions.'
        : 'Tự động phát động ưu đãi giờ chót khi ca học vắng để tối ưu công suất phòng tập.',
      href: '/marketing/spotfiller',
      icon: Sparkle,
      color: 'text-purple-600 bg-purple-50 dark:bg-purple-950/40 border-purple-200',
    },
  ]

  return (
    <div className="space-y-6 font-inter max-w-full">
      <PageHeader
        title={isEn ? 'Marketing & Growth' : 'Tiếp thị & Tăng trưởng'}
        subtitle={
          isEn
            ? 'Lead acquisition tools, automated nurture workflows and studio occupancy optimization'
            : 'Công cụ thu hút khách hàng tiềm năng, tự động hóa chăm sóc và tối ưu tỷ lệ lấp đầy studio'
        }
      />

      {/* Section 1: Growth Tools Grid */}
      <div className="space-y-3">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
          {isEn ? 'Growth & Conversion Apps' : 'Ứng dụng Tăng trưởng & Chuyển đổi'}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {growthApps.map((app) => {
            const Icon = app.icon
            return (
              <Link
                key={app.href}
                href={app.href}
                className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#6366F1]/50 hover:shadow-md transition-all flex flex-col justify-between space-y-3 no-underline group"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className={`w-9 h-9 rounded-lg border flex items-center justify-center ${app.color}`}>
                      <Icon size={20} weight="bold" />
                    </div>
                    <span className="text-xs font-semibold text-slate-400 group-hover:text-[#6366F1] flex items-center gap-1 transition">
                      <span>{isEn ? 'Open' : 'Mở'}</span>
                      <ArrowRight size={13} weight="bold" />
                    </span>
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                      {app.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      {app.desc}
                    </p>
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      </div>

      {/* Section 2: CRM & Campaign Core Modules */}
      <div className="space-y-3 pt-2">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
          {isEn ? 'CRM & Communication Pipeline' : 'Hệ thống Quản lý Phễu & Chiến dịch'}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {coreModules.map((sec) => (
            <Link
              key={sec.href}
              href={sec.href}
              className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#6366F1]/40 hover:shadow-md transition-all flex flex-col justify-between space-y-4 no-underline group"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-3xl">{sec.icon}</span>
                  <span
                    className="px-2.5 py-0.5 rounded-full text-[11px] font-bold"
                    style={{ backgroundColor: sec.badgeBg, color: sec.badgeColor }}
                  >
                    {sec.badge}
                  </span>
                </div>

                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white text-base">
                    {sec.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                    {sec.desc}
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-bold text-[#6366F1] flex items-center justify-between">
                <span>{isEn ? `Open ${sec.title.split('(')[0]?.trim() ?? sec.title}` : `Mở ${sec.title.split('(')[0]?.trim() ?? sec.title}`}</span>
                <ArrowRight size={14} weight="bold" className="group-hover:translate-x-0.5 transition-transform" />
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  )
}

export function MarketingClient() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-slate-400">
          {isEn ? 'Loading Marketing Hub...' : 'Đang tải Marketing Hub...'}
        </div>
      }
    >
      <MarketingClientContent />
    </Suspense>
  )
}
