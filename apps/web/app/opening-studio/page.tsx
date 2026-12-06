import React from 'react'
import { cookies } from 'next/headers'
import { OpeningStudioClient } from './opening-studio-client'

export async function generateMetadata() {
  const cookieStore = await cookies()
  const isVi = cookieStore.get('stuvin_locale')?.value !== 'en'
  return {
    title: isVi
      ? 'Giải Pháp Khởi Tạo Studio Mới | STUVIN Platform'
      : 'Open a New Studio Solution | STUVIN Platform',
    description: isVi
      ? 'Lộ trình toàn diện từ A-Z mở phòng tập Yoga, Pilates, Dance, Thể thao thành công: Kế hoạch tài chính, cơ cấu giá, mở bán sớm và tự động hóa vận hành cùng STUVIN.'
      : 'Comprehensive step-by-step roadmap to launch a successful Yoga, Pilates, Dance, or Fitness studio: financial planning, pricing strategy, pre-sales, and automated operations with STUVIN.',
  }
}

export default function OpeningStudioPage() {
  return <OpeningStudioClient />
}
