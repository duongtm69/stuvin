import React from 'react'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { TermsClient } from './terms-client'

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  return {
    title: isVi
      ? 'Điều Khoản Sử Dụng Dịch Vụ | STUVIN Platform'
      : 'Terms of Service | STUVIN Platform',
    description: isVi
      ? 'Điều khoản sử dụng nền tảng quản lý studio STUVIN. Cam kết minh bạch, 0% phí hoa hồng ẩn, bảo vệ tuyệt đối quyền sở hữu dữ liệu của chủ phòng tập.'
      : 'STUVIN Platform Terms of Service. Transparent pricing, zero hidden commission fees, and absolute customer data ownership guarantee.',
  }
}

export default function TermsPage() {
  return <TermsClient />
}
