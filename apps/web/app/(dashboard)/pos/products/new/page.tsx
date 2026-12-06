'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import { CreateProductView } from '../../components/create-product-view'

export default function NewProductPage() {
  const router = useRouter()
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <CreateProductView
      onBack={() => router.push('/pos')}
      onSuccess={() => router.push('/pos')}
      isEn={isEn}
    />
  )
}
