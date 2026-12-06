import React from 'react'
import { cookies } from 'next/headers'
import { PricingClient } from './pricing-client'

export async function generateMetadata() {
  const cookieStore = await cookies()
  const isVi = cookieStore.get('stuvin_locale')?.value !== 'en'
  return {
    title: isVi
      ? 'Bảng Giá Dịch Vụ | STUVIN Studio Management Platform'
      : 'Pricing Plans | STUVIN Studio Management Platform',
    description: isVi
      ? 'Bảng giá minh bạch tuyệt đối, 0% phí giao dịch cho các Studio Yoga, Pilates, Dance và Thể thao chuyên biệt tại Việt Nam.'
      : 'Transparent pricing with 0% transaction fees for boutique yoga, pilates, dance, and fitness studios.',
  }
}

export default function PricingPage() {
  return <PricingClient />
}
