/**
 * apps/web/lib/i18n.tsx
 *
 * STUVIN P1.3-D — Unified i18n Translation & Terminology Engine
 */
'use client'

import React, { createContext, useContext, useState, useEffect } from 'react'
import viDict from '../locales/vi.json'
import enDict from '../locales/en.json'

export type Locale = 'vi' | 'en'

export const dictionary = {
  vi: {
    nav: { teachers: 'Giáo viên' },
    teacher: {
      title: 'Giáo viên',
      add: 'Thêm giáo viên',
      edit: 'Chỉnh sửa giáo viên',
      specialties: 'Chuyên môn',
      status: { active: 'Đang dạy', onLeave: 'Nghỉ phép', inactive: 'Ngừng hoạt động' },
    },
  },
  en: {
    nav: { teachers: 'Instructors' },
    teacher: {
      title: 'Instructors',
      add: 'Add instructor',
      edit: 'Edit instructor',
      specialties: 'Specialties',
      status: { active: 'Active', onLeave: 'On Leave', inactive: 'Inactive' },
    },
  },
} as const

export const defaultLocale: Locale = 'vi'

export function getDictionary(loc: Locale = defaultLocale) {
  return dictionary[loc]
}

export const t = dictionary[defaultLocale]

interface I18nContextType {
  locale: Locale
  setLocale: (l: Locale) => void
  t: (key: string, fallback?: string) => string
}

const translations: Record<Locale, Record<string, unknown>> = { vi: viDict, en: enDict }

const I18nContext = createContext<I18nContextType>({
  locale: 'vi',
  setLocale: () => {},
  t: (key: string) => key,
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('vi')

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('stuvin_locale') as Locale
      if (saved === 'vi' || saved === 'en') {
        setLocaleState(saved)
      }
    }
  }, [])

  const setLocale = (l: Locale) => {
    setLocaleState(l)
    if (typeof window !== 'undefined') {
      localStorage.setItem('stuvin_locale', l)
    }
  }

  const translateKey = (key: string, fallback?: string): string => {
    const parts = key.split('.')
    let current: unknown = translations[locale]
    for (const part of parts) {
      if (current && typeof current === 'object' && part in current) {
        current = (current as Record<string, unknown>)[part]
      } else {
        return fallback || key
      }
    }
    return typeof current === 'string' ? current : fallback || key
  }

  return (
    <I18nContext.Provider value={{ locale, setLocale, t: translateKey }}>
      {children}
    </I18nContext.Provider>
  )
}

export function useI18n() {
  return useContext(I18nContext)
}
