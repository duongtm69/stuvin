import type { Metadata } from 'next'
import React from 'react'
import Link from 'next/link'
import { cookies } from 'next/headers'
import { listBlogPosts } from '@stuvin/blog'
import { BlogCard } from '@/components/blog/blog-card'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'

export const dynamic = 'force-dynamic'

async function getLocale() {
  const cookieStore = await cookies()
  return cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
}

export async function generateMetadata(): Promise<Metadata> {
  const isVi = (await getLocale()) === 'vi'
  return {
    title: isVi ? 'Câu chuyện khách hàng | STUVIN' : 'Customer Stories | STUVIN',
    description: isVi
      ? 'Đọc các câu chuyện khách hàng đã được xuất bản bởi STUVIN.'
      : 'Read customer stories published by STUVIN.',
  }
}

export default async function CustomerStoriesPage() {
  const locale = await getLocale()
  const isVi = locale === 'vi'
  const { posts } = await listBlogPosts({
    categorySlug: 'customer-stories',
    status: 'PUBLISHED',
    locale,
    limit: 24,
  })

  return (
    <div className="flex min-h-screen flex-col bg-[#0F172A]">
      <PublicNavbar />
      <main className="relative z-10 flex-1 rounded-b-[36px] bg-white px-4 pb-24 pt-40 shadow-2xl sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="max-w-3xl">
            <p className="mb-4 text-sm font-bold uppercase tracking-[0.2em] text-teal-700">
              {isVi ? 'Từ các studio sử dụng STUVIN' : 'From studios using STUVIN'}
            </p>
            <h1 className="font-[var(--font-manrope)] text-4xl font-extrabold tracking-tight text-slate-900 sm:text-6xl">
              {isVi ? 'Câu chuyện khách hàng' : 'Customer stories'}
            </h1>
            <p className="mt-6 text-lg leading-8 text-slate-600">
              {isVi
                ? 'Những bài viết được STUVIN xuất bản về trải nghiệm vận hành studio.'
                : 'Published articles about how studios use STUVIN in their day-to-day work.'}
            </p>
          </div>

          {posts.length > 0 ? (
            <div className="mt-14 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
              {posts.map((post) => <BlogCard key={post.id} post={post} locale={locale} />)}
            </div>
          ) : (
            <div className="mt-14 rounded-3xl border border-slate-200 bg-slate-50 px-7 py-12 sm:px-12">
              <h2 className="text-xl font-bold text-slate-900">
                {isVi ? 'Chưa có câu chuyện được xuất bản' : 'No customer stories published yet'}
              </h2>
              <p className="mt-3 max-w-2xl text-slate-600">
                {isVi
                  ? 'Các câu chuyện sẽ xuất hiện tại đây sau khi được biên tập và xuất bản.'
                  : 'Customer stories will appear here after editorial review and publication.'}
              </p>
              <Link href="/contact" className="mt-7 inline-flex rounded-full bg-teal-700 px-6 py-3 font-semibold text-white hover:bg-teal-800">
                {isVi ? 'Liên hệ STUVIN' : 'Contact STUVIN'}
              </Link>
            </div>
          )}
        </div>
      </main>
      <PublicPreFooterCTA />
      <PublicFooter />
    </div>
  )
}
