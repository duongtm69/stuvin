import React from 'react'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { PressClient } from './press-client'

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  return {
    title: isVi
      ? 'Trung Tâm Truyền Thông & Báo Chí | STUVIN Platform'
      : 'Press & Media Resources | STUVIN Platform',
    description: isVi
      ? 'Tài nguyên thương hiệu chính thức (Brand Kit), logo độ phân giải cao và thông tin liên hệ truyền thông của STUVIN.'
      : 'Official brand assets, high-resolution logos, brand guidelines, and press inquiry contacts for STUVIN.',
  }
}

export default function PressPage() {
  return <PressClient />
}
