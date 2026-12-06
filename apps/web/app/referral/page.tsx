import React, { Suspense } from 'react'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { ReferralClient } from './referral-client'

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  return {
    title: isVi
      ? 'Giới Thiệu Studio - Nhận 2 Tháng Miễn Phí | STUVIN Platform'
      : 'Refer a Studio. Earn Two Months Free | STUVIN Platform',
    description: isVi
      ? 'Giới thiệu đối tác studio sử dụng giải pháp STUVIN để nhận ngay 2 tháng thuê bao miễn phí cho bạn và 3 tháng ưu đãi cho studio được giới thiệu.'
      : 'Refer another boutique studio to STUVIN. Earn two months free subscription for your studio and give them 3 months free to get started.',
  }
}

export default function ReferralPage() {
  return (
    <Suspense fallback={null}>
      <ReferralClient />
    </Suspense>
  )
}
