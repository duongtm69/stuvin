import React, { Suspense } from 'react'
import type { Metadata } from 'next'
import { getLocale } from 'next-intl/server'
import { TeacherDetailClient } from './teacher-detail-client'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const isVi = locale !== 'en'
  return {
    title: isVi ? 'Hồ sơ giáo viên | STUVIN Studio' : 'Instructor Profile | STUVIN Studio',
    description: isVi
      ? 'Xem thống kê giáo viên, lớp học, định mức thù lao và lịch hẹn'
      : 'View instructor statistics, classes, pay rates, and appointments',
  }
}

export default async function TeacherDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const locale = await getLocale()
  const isVi = locale !== 'en'

  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-[var(--text-muted)] animate-pulse">
          {isVi ? 'Đang tải hồ sơ giáo viên...' : 'Loading instructor profile...'}
        </div>
      }
    >
      <TeacherDetailClient teacherId={id} />
    </Suspense>
  )
}
