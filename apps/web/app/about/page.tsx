import React from 'react'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { AboutClient } from './about-client'

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  return {
    title: isVi
      ? 'Về Chúng Tôi | STUVIN Platform'
      : 'About Us | STUVIN Platform',
    description: isVi
      ? 'STUVIN là nền tảng công nghệ quản lý & vận hành toàn diện All-in-One thế hệ mới dành riêng cho các Boutique Studio Yoga, Pilates, Dance và Fitness.'
      : 'STUVIN is the modern boutique studio management platform built for Yoga, Pilates, Dance, and Fitness studios across Southeast Asia.',
  }
}

export default function AboutPage() {
  return <AboutClient />
}
