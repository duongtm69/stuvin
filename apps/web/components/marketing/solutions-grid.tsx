'use client'

import React from 'react'
import Link from 'next/link'
import { ArrowUpRight } from '@phosphor-icons/react'
import { useLocale } from 'next-intl'

export interface SolutionsGridArticle {
  id: string
  title: string
  slug: string
  excerpt?: string | null
  coverImage?: string | null
  featuredImage?: string | null
  readingTimeMinutes?: number | null
  category?: {
    name: string
    slug: string
  } | null
}

export interface PublicSolutionsGridProps {
  articles?: SolutionsGridArticle[]
}

export function PublicSolutionsGrid({ articles }: PublicSolutionsGridProps = {}) {
  const locale = useLocale()

  const defaultCards = [
    {
      badge: locale === 'vi' ? 'Cẩm nang' : 'Guide',
      title: locale === 'vi' ? 'Cẩm nang mở studio' : 'Guide for studio opening',
      desc:
        locale === 'vi'
          ? 'Kinh nghiệm lập kế hoạch tài chính, trang thiết bị và tuyển dụng đội ngũ vận hành ban đầu.'
          : 'Everything you need to launch a profitable boutique fitness or movement studio.',
      image:
        'https://images.unsplash.com/photo-1518611012118-696072aa579a?auto=format&fit=crop&w=700&q=80',
      link: '/studios/pilates-studio-software',
      readingTimeMinutes: 5,
    },
    {
      badge: locale === 'vi' ? 'Cẩm nang' : 'Guide',
      title: locale === 'vi' ? 'Cẩm nang vận hành studio' : 'The Fitness Studio Playbook',
      desc:
        locale === 'vi'
          ? 'Chiến lược giữ chân hội viên, khóa ca dạy huấn luyện viên và kiểm soát doanh thu đa cơ sở.'
          : 'Best practices for member retention, class scheduling, and instructor payroll.',
      image:
        'https://images.unsplash.com/photo-1594737625785-a6cbdabd333c?auto=format&fit=crop&w=700&q=80',
      link: '/features/membership-management',
      readingTimeMinutes: 6,
    },
    {
      badge: locale === 'vi' ? 'Webinar' : 'Webinar',
      title: locale === 'vi' ? 'Hội thảo cùng chuyên gia' : 'Webinars with expert advice',
      desc:
        locale === 'vi'
          ? 'Chia sẻ thực chiến từ các chủ studio Pilates, Yoga và Boutique Gym tăng trưởng hàng đầu.'
          : 'Actionable tactics from industry leaders on scaling multi-location boutique studios.',
      image:
        'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=700&q=80',
      link: '/customer-stories',
      readingTimeMinutes: 8,
    },
  ]

  const displayCards =
    articles && articles.length > 0
      ? articles.slice(0, 3).map((article) => ({
          badge: article.category?.name || (locale === 'vi' ? 'Cẩm nang' : 'Guide'),
          title: article.title,
          desc: article.excerpt || '',
          image: article.coverImage || article.featuredImage || '/images/1-hero-mindbody.jpg',
          link: `/blog/${article.slug}`,
          readingTimeMinutes: article.readingTimeMinutes || null,
        }))
      : defaultCards

  return (
    <section
      style={{
        backgroundColor: '#FFFFFF',
        color: '#111827',
        padding: '80px 24px 84px',
        position: 'relative',
        zIndex: 10,
        borderBottomLeftRadius: '44px',
        borderBottomRightRadius: '44px',
        boxShadow: '0 32px 64px -16px rgba(0, 0, 0, 0.45)',
      }}
    >
      <div style={{ maxWidth: '1280px', margin: '0 auto' }}>
        {/* Section Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '44px',
            flexWrap: 'wrap',
            gap: '16px',
          }}
        >
          <div>
            <h2
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(28px, 3.6vw, 38px)',
                fontWeight: 800,
                color: '#111827',
                letterSpacing: '-0.02em',
              }}
            >
              {locale === 'vi' ? 'Tài nguyên & Cẩm nang Studio' : 'Resources & Studio Playbooks'}
            </h2>
          </div>
          <Link
            href="/blog/category/guides-tools"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              color: '#0D9488',
              fontWeight: 700,
              fontSize: '14.5px',
              textDecoration: 'none',
              fontFamily: 'var(--font-inter)',
              transition: 'color 150ms ease',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = '#0F766E')}
            onMouseLeave={(e) => (e.currentTarget.style.color = '#0D9488')}
          >
            <span>{locale === 'vi' ? 'Xem tất cả' : 'View all resources'}</span>
            <ArrowUpRight size={16} weight="bold" />
          </Link>
        </div>

        {/* 3 Resource Cards Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: '28px',
          }}
        >
          {displayCards.map((item) => (
            <Link
              key={item.link}
              href={item.link}
              style={{
                display: 'flex',
                flexDirection: 'column',
                textDecoration: 'none',
                color: 'inherit',
                backgroundColor: '#FFFFFF',
                borderRadius: '20px',
                overflow: 'hidden',
                transition: 'transform 200ms ease, box-shadow 200ms ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-4px)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none'
              }}
            >
              {/* Image Banner with Badge */}
              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  aspectRatio: '16 / 10',
                  borderRadius: '16px',
                  overflow: 'hidden',
                  backgroundColor: '#E2E8F0',
                  marginBottom: '18px',
                }}
              >
                <img
                  src={item.image}
                  alt={item.title}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    transition: 'transform 400ms ease',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.transform = 'scale(1.04)')}
                  onMouseLeave={(e) => (e.currentTarget.style.transform = 'none')}
                />
                {/* Floating pill badge on top right */}
                <div
                  style={{
                    position: 'absolute',
                    top: '12px',
                    right: '12px',
                    backgroundColor: 'rgba(255, 255, 255, 0.94)',
                    backdropFilter: 'blur(8px)',
                    color: '#0F172A',
                    fontSize: '12px',
                    fontWeight: 700,
                    padding: '4px 14px',
                    borderRadius: '9999px',
                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.12)',
                    fontFamily: 'var(--font-inter)',
                  }}
                >
                  {item.badge}
                </div>
              </div>

              {/* Title & Meta Row */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  flexGrow: 1,
                  padding: '0 8px 12px 8px',
                }}
              >
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '19px',
                    fontWeight: 700,
                    color: '#111827',
                    lineHeight: 1.35,
                    marginBottom: '14px',
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {item.title}
                </h3>

                {/* Read more Link & Reading Time */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginTop: 'auto',
                    paddingTop: '8px',
                    paddingLeft: '2px',
                    paddingRight: '6px',
                  }}
                >
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      color: '#0D9488',
                      fontWeight: 700,
                      fontSize: '14px',
                      fontFamily: 'var(--font-inter)',
                    }}
                  >
                    <span>{locale === 'vi' ? 'Đọc thêm' : 'Read more'}</span>
                    <ArrowUpRight size={15} weight="bold" />
                  </div>
                  {item.readingTimeMinutes && (
                    <span
                      style={{
                        fontFamily: 'var(--font-inter)',
                        fontSize: '13px',
                        color: '#94A3B8',
                        fontWeight: 500,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.readingTimeMinutes} min read
                    </span>
                  )}
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}
