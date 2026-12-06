'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useLocale } from 'next-intl'
import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import { localizeCategoryName } from '@/lib/blog-localization'

export interface HeroSlidePost {
  id: string
  title: string
  slug: string
  featuredImage?: string | null
  coverImage?: string | null
  publishedAt?: Date | string | null
  readingTimeMinutes?: number
  category?: {
    name: string
    slug: string
  } | null
}

interface BlogHeroSliderProps {
  posts: HeroSlidePost[]
}

export function BlogHeroSlider({ posts }: BlogHeroSliderProps) {
  const locale = useLocale()
  const isVi = locale === 'vi'

  const [activeIndex, setActiveIndex] = useState(0)
  const [isPaused, setIsPaused] = useState(false)

  const count = posts.length

  const nextSlide = useCallback(() => {
    if (count <= 1) return
    setActiveIndex((prev) => (prev + 1) % count)
  }, [count])

  const prevSlide = useCallback(() => {
    if (count <= 1) return
    setActiveIndex((prev) => (prev - 1 + count) % count)
  }, [count])

  // Auto-play interval
  useEffect(() => {
    if (count <= 1 || isPaused) return
    const timer = setInterval(nextSlide, 5000)
    return () => clearInterval(timer)
  }, [count, isPaused, nextSlide])

  if (!posts || posts.length === 0) return null

  return (
    <div
      className="relative w-full rounded-[24px] sm:rounded-[32px] md:rounded-[40px] overflow-hidden bg-gray-950 shadow-2xl group select-none aspect-[16/11] sm:aspect-[16/10] md:aspect-[21/11] min-h-[420px] sm:min-h-[480px] md:min-h-[540px]"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {/* Slides */}
      {posts.map((post, idx) => {
        const isActive = idx === activeIndex
        const imageUrl = post.featuredImage || post.coverImage || '/images/1-hero-mindbody.jpg'
        const formattedDate = post.publishedAt
          ? new Date(post.publishedAt).toLocaleDateString(isVi ? 'vi-VN' : 'en-US', {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })
          : ''

        return (
          <div
            key={post.id}
            className={`absolute inset-0 transition-opacity duration-700 ease-in-out ${
              isActive ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none z-0'
            }`}
          >
            <Link
              href={`/blog/${post.slug}`}
              className="block relative w-full h-full cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            >
              {/* Background Image */}
              <Image
                src={imageUrl}
                alt={post.title}
                fill
                priority={idx === 0}
                sizes="(max-width: 1280px) 100vw, 1280px"
                className="object-cover object-center group-hover:scale-[1.02] transition-transform duration-700 ease-out"
              />

              {/* Gradient Overlay */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/15" />

              {/* Slide Content */}
              <div className="absolute inset-0 p-6 sm:p-8 md:p-12 lg:p-14 flex flex-col justify-end">
                <div className="max-w-2xl space-y-3 sm:space-y-3.5">
                  {post.category && (
                    <span
                      style={{
                        fontFamily: 'var(--font-inter)',
                        color: '#0D9488',
                        backgroundColor: '#CCFBF1',
                        border: '1px solid #99F6E4',
                      }}
                      className="inline-block px-3 py-1 rounded-[6px] text-xs font-bold tracking-wide shadow-sm"
                    >
                      {localizeCategoryName(post.category.slug, post.category.name, isVi)}
                    </span>
                  )}

                  <h2
                    style={{ fontFamily: 'var(--font-manrope)' }}
                    className="text-lg sm:text-xl md:text-2xl lg:text-3xl xl:text-[32px] font-extrabold text-white tracking-tight leading-[1.25] group-hover:text-[#2DD4BF] transition-colors drop-shadow-sm"
                  >
                    {post.title}
                  </h2>

                  <div className="flex items-center gap-2.5 text-xs sm:text-sm text-gray-300 font-medium">
                    {formattedDate && <span>{formattedDate}</span>}
                    {formattedDate && <span>•</span>}
                    <span>
                      {isVi
                        ? `${post.readingTimeMinutes || 5} phút đọc`
                        : `${post.readingTimeMinutes || 5} min read`}
                    </span>
                  </div>
                </div>
              </div>
            </Link>
          </div>
        )
      })}

      {/* Slide Indicators: 3-4 dash bars at bottom right matching reference */}
      {count > 1 && (
        <div className="absolute bottom-6 right-6 sm:bottom-8 sm:right-10 md:bottom-10 md:right-12 z-20 flex items-center gap-2">
          {posts.map((_, idx) => {
            const isActive = idx === activeIndex
            return (
              <button
                key={idx}
                type="button"
                aria-label={`Go to slide ${idx + 1}`}
                onClick={(e) => {
                  e.stopPropagation()
                  setActiveIndex(idx)
                }}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  isActive
                    ? 'w-9 sm:w-11 bg-white shadow-md'
                    : 'w-5 sm:w-6 bg-white/40 hover:bg-white/80 cursor-pointer'
                }`}
              />
            )
          })}
        </div>
      )}

      {/* Prev / Next Arrows (Visible on hover on desktop) */}
      {count > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous slide"
            onClick={(e) => {
              e.stopPropagation()
              prevSlide()
            }}
            className="absolute left-4 sm:left-6 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/40 hover:bg-black/70 text-white backdrop-blur-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-200 shadow-md hover:scale-105"
          >
            <CaretLeft className="w-5 h-5" weight="bold" />
          </button>
          <button
            type="button"
            aria-label="Next slide"
            onClick={(e) => {
              e.stopPropagation()
              nextSlide()
            }}
            className="absolute right-4 sm:right-6 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/40 hover:bg-black/70 text-white backdrop-blur-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-200 shadow-md hover:scale-105"
          >
            <CaretRight className="w-5 h-5" weight="bold" />
          </button>
        </>
      )}
    </div>
  )
}
