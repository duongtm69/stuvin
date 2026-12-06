'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useLocale } from 'next-intl'
import { localizeCategoryName } from '@/lib/blog-localization'

export interface BlogCardPost {
  id: string
  title: string
  slug: string
  excerpt?: string | null
  featuredImage?: string | null
  coverImage?: string | null
  publishedAt?: Date | string | null
  readingTimeMinutes?: number
  category?: {
    name: string
    slug: string
  } | null
}

export function BlogCard({ post, locale: propLocale }: { post: BlogCardPost; locale?: string }) {
  const currentLocale = useLocale()
  const locale = propLocale || currentLocale
  const isVi = locale === 'vi'

  const imageUrl = post.featuredImage || post.coverImage
  const formattedDate = post.publishedAt
    ? new Date(post.publishedAt).toLocaleDateString(isVi ? 'vi-VN' : 'en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })
    : null

  return (
    <Link
      href={`/blog/${post.slug}`}
      className="group flex flex-col h-full space-y-3.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded-2xl"
    >
      {/* Featured Cover Image */}
      <div className="relative w-full aspect-[16/10] rounded-[20px] overflow-hidden bg-gray-100 dark:bg-gray-800 shadow-sm group-hover:shadow-md transition-shadow">
        {imageUrl ? (
          <Image
            src={imageUrl}
            alt={post.title}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className="object-cover object-center group-hover:scale-[1.03] transition-transform duration-500 ease-out"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-tr from-gray-100 to-gray-200 dark:from-gray-800 dark:to-gray-700 text-gray-400">
            <span className="text-xs font-medium tracking-wide">STUVIN BLOG</span>
          </div>
        )}
      </div>

      {/* Meta & Title */}
      <div className="flex-1 flex flex-col justify-between space-y-2">
        <div className="space-y-2">
          {post.category && (
            <div>
              <span
                style={{
                  fontFamily: 'var(--font-inter)',
                  color: '#0D9488',
                  backgroundColor: '#CCFBF1',
                  border: '1px solid #99F6E4',
                }}
                className="inline-block px-2.5 py-0.5 rounded-[6px] text-[11px] sm:text-[11.5px] font-bold tracking-wide shadow-xs"
              >
                {localizeCategoryName(post.category.slug, post.category.name, isVi)}
              </span>
            </div>
          )}

          <h3
            style={{
              fontFamily: 'var(--font-manrope)',
              color: '#0F172A',
            }}
            className="text-[17px] sm:text-[19px] md:text-[20px] font-extrabold leading-snug line-clamp-2 group-hover:text-teal-600 transition-colors"
          >
            {post.title}
          </h3>
        </div>

        {/* Date & Reading time */}
        <div
          style={{
            fontFamily: 'var(--font-inter)',
            color: '#94A3B8',
          }}
          className="pt-1 flex items-center gap-2 text-xs font-medium"
        >
          {formattedDate && <span>{formattedDate}</span>}
          {post.readingTimeMinutes && (
            <>
              <span>•</span>
              <span>{isVi ? `${post.readingTimeMinutes} phút đọc` : `${post.readingTimeMinutes} min read`}</span>
            </>
          )}
        </div>
      </div>
    </Link>
  )
}
