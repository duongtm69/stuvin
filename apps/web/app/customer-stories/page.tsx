import type { Metadata } from 'next'
import React from 'react'
import { cookies } from 'next/headers'
import { listBlogPosts } from '@stuvin/blog'
import { mapCmsPostsToCustomerStories } from '@/lib/customer-stories-cms'
import { CustomerStoriesClient } from './customer-stories-client'

export const dynamic = 'force-dynamic'

async function getActiveLocale(): Promise<'vi' | 'en'> {
  const cookieStore = await cookies()
  return cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
}

export async function generateMetadata(): Promise<Metadata> {
  const isVi = (await getActiveLocale()) === 'vi'
  return {
    title: isVi
      ? 'Câu Chuyện Khách Hàng | STUVIN Studio Management Platform'
      : 'Customer Stories | STUVIN Studio Management Platform',
    description: isVi
      ? 'Tìm hiểu cách các chủ Studio Yoga, Pilates, Dance và Thể thao chuyên biệt bứt phá doanh thu và tự động hóa vận hành cùng STUVIN.'
      : 'Discover how boutique fitness, Yoga, Pilates, and Dance studios scale revenue and streamline operations with STUVIN.',
  }
}

export default async function CustomerStoriesPage() {
  const locale = await getActiveLocale()
  const { posts } = await listBlogPosts({
    categorySlug: 'customer-stories',
    status: 'PUBLISHED',
    locale,
    limit: 50,
  })

  const stories = mapCmsPostsToCustomerStories(posts, locale)
  return <CustomerStoriesClient locale={locale} stories={stories} />
}
