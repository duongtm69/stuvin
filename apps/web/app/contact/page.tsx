import React from 'react'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { ContactClient } from './contact-client'

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  return {
    title: isVi
      ? 'Liên Hệ & Hỗ Trợ | STUVIN Platform'
      : 'Contact & Support | STUVIN Platform',
    description: isVi
      ? 'Kết nối với các hòm thư chuyên trách của STUVIN để được hỗ trợ giải pháp, tư vấn dịch vụ và giải đáp thắc mắc vận hành studio.'
      : 'Connect with STUVIN specialized departments for solutions, technical support, billing inquiries, and studio operations.',
  }
}

export default function ContactPage() {
  return <ContactClient />
}
