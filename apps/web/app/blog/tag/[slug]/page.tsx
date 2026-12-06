import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'
import { listBlogPosts } from '@stuvin/blog'
import { prisma } from '@stuvin/db'
import { CaretRight, Tag as TagIcon } from '@phosphor-icons/react/dist/ssr'
import { cookies } from 'next/headers'
import { TAG_NAME_MAP, localizeTagName } from '@/lib/blog-localization'
import { BlogTagClient } from './blog-tag-client'

export const dynamic = 'force-dynamic'

interface TagPageProps {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ page?: string }>
}

export async function generateMetadata(props: TagPageProps): Promise<Metadata> {
  const { slug } = await props.params
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  const tag = await prisma.blogTag.findUnique({
    where: { slug },
  })

  if (!tag) {
    return {
      title: isVi ? 'Thẻ không tồn tại | STUVIN Blog' : 'Tag Not Found | STUVIN Blog',
    }
  }

  const tagName = localizeTagName(tag.slug, tag.name, isVi)

  return {
    title: `#${tagName} | STUVIN Blog`,
    description: isVi
      ? `Các bài viết được gắn thẻ #${tagName} trên STUVIN Blog.`
      : `Articles tagged with #${tagName} on STUVIN Blog.`,
  }
}

export default async function BlogTagPage(props: TagPageProps) {
  const { slug } = await props.params
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  const dbTag = await prisma.blogTag.findUnique({
    where: { slug },
  })

  const mappedTag = TAG_NAME_MAP[slug]
  const tag = dbTag ?? (mappedTag ? { id: slug, slug, name: mappedTag.vi } : null)

  if (!tag) notFound()

  const tagName = localizeTagName(tag.slug, tag.name, isVi)

  const { posts, pagination } = await listBlogPosts({
    tagSlug: slug,
    page: 1,
    limit: 9,
    status: 'PUBLISHED',
    locale,
  })

  return (
    <div
      className="min-h-screen bg-[#0F172A] flex flex-col selection:bg-teal-500 selection:text-white"
      style={{ color: '#0F172A' }}
    >
      <PublicNavbar />

      {/* UPPER CURTAIN SHEET */}
      <div
        id="curtain-upper"
        style={{
          position: 'relative',
          zIndex: 10,
          backgroundColor: '#FFFFFF',
          borderBottomLeftRadius: '44px',
          borderBottomRightRadius: '44px',
          boxShadow: '0 32px 64px -16px rgba(0, 0, 0, 0.45)',
        }}
      >
        <main style={{ paddingTop: '150px', paddingBottom: '96px' }}>
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12 md:space-y-16">
            {/* Breadcrumb */}
            <nav
              style={{ fontFamily: 'var(--font-inter)' }}
              className="flex items-center gap-2 text-xs text-[#64748B] font-medium"
            >
              <Link href="/blog" className="hover:text-[#0F172A] transition-colors">
                Blog
              </Link>
              <CaretRight size={12} weight="bold" />
              <span style={{ color: '#0F172A', fontWeight: 700 }}>#{tagName}</span>
            </nav>

            {/* Tag Header */}
            <div className="space-y-3 max-w-3xl">
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 14px',
                  borderRadius: '9999px',
                  backgroundColor: '#F0FDFA',
                  border: '1px solid #CCFBF1',
                  color: '#0D9488',
                  fontSize: '12px',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                <TagIcon size={14} weight="bold" />
                <span>{isVi ? 'THẺ CHỦ ĐỀ' : 'TOPIC TAG'}</span>
              </div>

              <h1
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(34px, 4.5vw, 52px)',
                  fontWeight: 800,
                  color: '#0F172A',
                  letterSpacing: '-0.03em',
                  lineHeight: 1.15,
                }}
              >
                #{tagName}
              </h1>

              <p
                style={{
                  fontSize: '15px',
                  color: '#64748B',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                {isVi
                  ? `Tổng cộng ${pagination.total} bài viết liên quan`
                  : `Total of ${pagination.total} related articles`}
              </p>
            </div>

            {/* Posts Grid with in-place Load More matching /blog */}
            <BlogTagClient
              tagSlug={slug}
              initialPosts={posts}
              initialPagination={pagination}
            />
          </div>
        </main>
      </div>

      {/* ========================================================================= */}
      {/* PRE-FOOTER CTA (STICKY REVEAL CURTAIN - MATCHING /blog)                   */}
      {/* ========================================================================= */}
      <div
        id="wrap-footer-reveal"
        style={{
          position: 'sticky',
          bottom: 0,
          zIndex: 1,
        }}
      >
        <PublicPreFooterCTA
          variant="centered-dark"
          bgImage={null}
          title={
            isVi
              ? 'Trải nghiệm công cụ xếp lịch & đặt chỗ thông minh trong thực tế'
              : 'Experience intelligent scheduling & booking in action'
          }
          subtitle={
            isVi
              ? 'Tự mình trải nghiệm sự khác biệt và tối ưu hóa vận hành studio ngay hôm nay.'
              : 'See the difference for yourself and optimize your studio operations today.'
          }
          ctaText={isVi ? 'Bắt đầu miễn phí' : 'Get Started Free'}
          ctaHref="/register"
          isHomepage={true}
        />
      </div>

      {/* ========================================================================= */}
      {/* ATTACHED PUBLIC FOOTER                                                   */}
      {/* ========================================================================= */}
      <div style={{ position: 'relative', zIndex: 2, backgroundColor: '#0F172A' }}>
        <PublicFooter />
      </div>
    </div>
  )
}
