'use client'

import React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useLocale } from 'next-intl'
import {
  FileText,
  ShieldCheck,
} from '@phosphor-icons/react'

export function CommunitySubnav() {
  const pathname = usePathname()
  const locale = useLocale()
  const isEn = locale === 'en'

  const tabs = [
    {
      href: '/community',
      exact: true,
      label: isEn ? 'Feed & Posts' : 'Bảng tin & Bài viết',
      icon: FileText,
    },
    {
      href: '/community/tiers',
      label: isEn ? 'Access Tiers' : 'Phân Hạng Truy Cập',
      icon: ShieldCheck,
    },
  ]

  return (
    <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-slate-100/80 dark:bg-slate-900/80 rounded-2xl border border-slate-200 dark:border-slate-800 w-fit mb-6">
      {tabs.map((tab) => {
        const Icon = tab.icon
        const isActive = tab.exact ? pathname === tab.href || pathname.startsWith('/community/posts') : pathname.startsWith(tab.href)

        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-bold rounded-xl transition-all no-underline ${
              isActive
                ? 'bg-[#4F46E5] text-white shadow-sm'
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
