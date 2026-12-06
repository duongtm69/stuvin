import React from 'react'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { CareersClient } from './careers-client'

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  return {
    title: isVi
      ? 'Tuyển Dụng & Cơ Hội Nghề Nghiệp | STUVIN Platform'
      : 'Careers & Opportunities | STUVIN Platform',
    description: isVi
      ? 'Gia nhập đội ngũ kiến tạo nền tảng quản lý studio hàng đầu tại Việt Nam và Đông Nam Á. Khám phá các vị trí tuyển dụng mới nhất tại STUVIN.'
      : 'Join the team building Southeast Asia’s leading boutique studio management platform. Explore open engineering, design, and growth roles at STUVIN.',
  }
}

export default function CareersPage() {
  return <CareersClient />
}
