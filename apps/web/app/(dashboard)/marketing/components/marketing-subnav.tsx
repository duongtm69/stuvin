'use client'

import React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useLocale } from 'next-intl'
import {
  Globe,
  CurrencyCircleDollar,
  Heartbeat,
  ChatCircleDots,
  Megaphone,
  Star,
  Sparkle,
} from '@phosphor-icons/react'

export function MarketingSubnav() {
  const pathname = usePathname()
  const locale = useLocale()
  const isEn = locale === 'en'

  const tabs = [
    {
      href: '/marketing',
      exact: true,
      label: isEn ? 'Overview (Hub)' : 'Tổng quan',
      icon: Globe,
    },
    {
      href: '/marketing/revenue',
      label: isEn ? 'Revenue & MRR (AI)' : 'Doanh thu & MRR (AI)',
      icon: CurrencyCircleDollar,
    },
    {
      href: '/marketing/retention',
      label: isEn ? 'Retention & Churn Risk (AI)' : 'Giữ chân & Nguy cơ rời bỏ (AI)',
      icon: Heartbeat,
    },
    {
      href: '/marketing/webchat',
      label: isEn ? 'Lead Widget' : 'Khung chat tư vấn',
      icon: ChatCircleDots,
    },
    {
      href: '/marketing/ads',
      label: isEn ? 'Ads & UTM Tracking' : 'Theo dõi quảng cáo & UTM',
      icon: Megaphone,
    },
    {
      href: '/marketing/reviews',
      label: isEn ? 'Reviews Collector' : 'Thu thập đánh giá',
      icon: Star,
    },
    {
      href: '/marketing/spotfiller',
      label: isEn ? 'Spotfiller' : 'Lấp chỗ trống giờ chót',
      icon: Sparkle,
    },
  ]

  return (
    <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-slate-100/80 dark:bg-slate-900/80 rounded-2xl border border-slate-200 dark:border-slate-800 w-fit mb-6">
      {tabs.map((tab) => {
        const Icon = tab.icon
        const isActive = tab.exact ? pathname === tab.href : pathname.startsWith(tab.href)

        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-bold rounded-xl transition-all no-underline ${
              isActive
                ? 'bg-[#6366F1] text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-white/60 dark:hover:bg-slate-800/60'
            }`}
          >
            <Icon size={15} weight={isActive ? 'bold' : 'regular'} />
            <span>{tab.label}</span>
          </Link>
        )
      })}
    </div>
  )
}
