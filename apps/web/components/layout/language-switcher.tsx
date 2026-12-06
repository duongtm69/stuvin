'use client'

import React from 'react'
import { useLocale } from 'next-intl'
import { Globe } from '@phosphor-icons/react'
import { switchLocale } from '@/lib/locale-client'

export function LanguageSwitcher() {
  const locale = useLocale()
  const isVi = locale === 'vi'

  return (
    <button
      type="button"
      onClick={() => switchLocale(isVi ? 'en' : 'vi')}
      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800/60 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
      title={isVi ? 'Chuyển sang Tiếng Anh' : 'Switch to Vietnamese'}
    >
      <Globe size={14} className="text-teal-400" />
      <span>{isVi ? 'VI' : 'EN'}</span>
    </button>
  )
}
