import React, { Suspense } from 'react'
import type { Metadata } from 'next'
import { getLocale } from 'next-intl/server'
import { TeachersClient } from './teachers-client'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const isVi = locale !== 'en'
  return {
    title: isVi ? 'Giáo viên & Huấn luyện viên | STUVIN Studio' : 'Instructors | STUVIN Studio',
    description: isVi
      ? 'Quản lý giáo viên, định mức thù lao, lịch dạy và lịch hẹn'
      : 'Manage instructors, pay rates, schedules and appointments',
  }
}

export default async function TeachersPage() {
  const locale = await getLocale()
  const isVi = locale !== 'en'
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-[var(--text-muted)] animate-pulse">
          {isVi ? 'Đang tải danh sách giáo viên...' : 'Loading instructors...'}
        </div>
      }
    >
      <TeachersClient />
    </Suspense>
  )
}
