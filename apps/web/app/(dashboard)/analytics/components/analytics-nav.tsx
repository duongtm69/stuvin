'use client'

import React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useLocale } from 'next-intl'
import { ChartLineUp, Funnel, FileText } from '@phosphor-icons/react'

export function AnalyticsNav() {
  const pathname = usePathname()
  const locale = useLocale()
  const isEn = locale === 'en'

  const navItems = [
    {
      id: 'tab-btn-overview',
      href: '/analytics',
      icon: ChartLineUp,
      label: isEn ? 'Dashboard Overview' : 'Tổng quan Chỉ số (Overview)',
      isActive: pathname === '/analytics',
    },
    {
      id: 'tab-btn-funnels',
      href: '/analytics/funnels',
      icon: Funnel,
      label: isEn ? 'Conversion Funnels' : 'Phễu Chuyển đổi (Funnels)',
      isActive: pathname.startsWith('/analytics/funnels'),
    },
    {
      id: 'tab-btn-reports',
      href: '/analytics/reports',
      icon: FileText,
      label: isEn ? 'Business Reports & Export' : 'Báo cáo & Xuất dữ liệu (Reports)',
      isActive: pathname.startsWith('/analytics/reports'),
    },
  ]

  return (
    <div className="flex flex-wrap items-center gap-2 p-1.5 bg-[var(--bg-surface-muted)] rounded-2xl border border-[var(--border-default)] w-fit">
      {navItems.map((item) => {
        const Icon = item.icon
        return (
          <Link
            key={item.href}
            id={item.id}
            href={item.href}
            className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-bold rounded-xl transition-all no-underline ${
              item.isActive
                ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
            }`}
          >
            <Icon size={15} weight={item.isActive ? 'bold' : 'regular'} />
            <span>{item.label}</span>
          </Link>
        )
      })}
    </div>
  )
}
