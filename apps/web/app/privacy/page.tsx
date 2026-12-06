import React from 'react'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { PrivacyClient } from './privacy-client'

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  return {
    title: isVi
      ? 'Chính Sách Bảo Mật Thông Tin | STUVIN Platform'
      : 'Privacy Policy | STUVIN Platform',
    description: isVi
      ? 'Chính sách bảo mật dữ liệu của STUVIN. Tuân thủ Nghị định 13/2023/NĐ-CP và tiêu chuẩn an toàn bảo mật hạ tầng đám mây đa người thuê (multi-tenant).'
      : 'STUVIN Platform Privacy Policy. Compliant with Decree 13/2023/ND-CP and enterprise multi-tenant cloud isolation standards.',
  }
}

export default function PrivacyPage() {
  return <PrivacyClient />
}
