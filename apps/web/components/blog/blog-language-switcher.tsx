'use client'

import { switchLocale } from '@/lib/locale-client'

interface BlogLanguageNoticeProps {
  currentLocale: string
  hasEnglishTranslation: boolean
}

export function BlogLanguageNotice({ currentLocale, hasEnglishTranslation }: BlogLanguageNoticeProps) {
  if (!hasEnglishTranslation) return null

  const isVi = currentLocale === 'vi'

  const switchTo = (targetLocale: 'vi' | 'en') => {
    switchLocale(targetLocale)
  }

  return (
    <div className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-teal-50/80 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-xs font-medium text-teal-900 dark:text-teal-200 shadow-xs">
      <span>🌐 {isVi ? 'Bài viết này có sẵn bản tiếng Anh:' : 'This article is also available in Vietnamese:'}</span>
      <button
        type="button"
        onClick={() => switchTo(isVi ? 'en' : 'vi')}
        className="font-bold text-teal-700 dark:text-teal-300 hover:text-teal-800 dark:hover:text-teal-100 underline underline-offset-2 cursor-pointer transition-colors"
      >
        {isVi ? 'Read in English 🇬🇧' : 'Đọc bản Tiếng Việt 🇻🇳'}
      </button>
    </div>
  )
}
