import type { Metadata } from 'next'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'
import { BlogHeroSlider } from '@/components/blog/blog-hero-slider'
import { BlogSearchBar } from '@/components/blog/blog-search-bar'
import { BlogPageClient } from './blog-page-client'
import { listBlogPosts, listBlogCategories } from '@stuvin/blog'

import { cookies } from 'next/headers'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  return {
    title: isVi
      ? 'Blog & Kiến thức Quản lý Studio | STUVIN'
      : 'Blog & Studio Management Insights | STUVIN',
    description: isVi
      ? 'Khám phá các bài viết chuyên sâu, kinh nghiệm vận hành studio yoga, pilates, gym, dance và xu hướng công nghệ quản lý hiện đại.'
      : 'Explore in-depth articles, operational best practices for yoga, pilates, dance, and gym studios, and modern studio tech trends.',
    openGraph: {
      title: isVi
        ? 'Blog & Kiến thức Quản lý Studio | STUVIN'
        : 'Blog & Studio Management Insights | STUVIN',
      description: isVi
        ? 'Khám phá các bài viết chuyên sâu, kinh nghiệm vận hành studio yoga, pilates, gym, dance và xu hướng công nghệ quản lý hiện đại.'
        : 'Explore in-depth articles, operational best practices for yoga, pilates, dance, and gym studios, and modern studio tech trends.',
      type: 'website',
    },
  }
}

interface BlogPageProps {
  searchParams: Promise<{
    category?: string
    q?: string
    page?: string
  }>
}

export default async function BlogPage(props: BlogPageProps) {
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  const searchParams = await props.searchParams
  const categorySlug = searchParams.category
  const searchQuery = searchParams.q

  // 1. Fetch categories
  const categories = await listBlogCategories(true)

  // 2. Fetch Featured posts for the top carousel (auto-sliding)
  const featuredRes = await listBlogPosts({
    isFeatured: true,
    status: 'PUBLISHED',
    limit: 5,
    locale,
  })

  // Fallback: if not enough featured, take first 4 published
  let featuredPosts = featuredRes.posts
  if (featuredPosts.length < 2) {
    const fallbackRes = await listBlogPosts({
      status: 'PUBLISHED',
      limit: 4,
      locale,
    })
    featuredPosts = fallbackRes.posts
  }

  // 3. Fetch initial regular posts for the grid (always show full 9 posts: 3 rows x 3 columns)
  const { posts, pagination } = await listBlogPosts({
    categorySlug,
    search: searchQuery,
    page: 1,
    limit: 9,
    status: 'PUBLISHED',
    locale,
  })

  const regularPosts = posts

  return (
    <div className="min-h-screen bg-[#0F172A] flex flex-col selection:bg-teal-500 selection:text-white">
      <PublicNavbar />

      {/* ========================================================================= */}
      {/* UPPER CURTAIN SHEET (Lifts off to reveal sticky pre-footer CTA below)    */}
      {/* ========================================================================= */}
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
        <main style={{ paddingTop: '160px', paddingBottom: '96px' }}>
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12 md:space-y-16">
            {/* Header Section */}
            <div className="text-center max-w-3xl mx-auto space-y-4">
              <h1
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(36px, 4.5vw, 56px)',
                  fontWeight: 800,
                  color: '#0F172A',
                  letterSpacing: '-0.03em',
                  lineHeight: 1.15,
                }}
              >
                {isVi ? 'Kiến thức & Bài viết' : 'Our articles'}
              </h1>
              <p
                style={{
                  fontFamily: 'var(--font-inter)',
                  fontSize: '17px',
                  color: '#475569',
                  lineHeight: 1.6,
                }}
              >
                {isVi
                  ? 'Khám phá các bài viết chuyên sâu và xu hướng mới nhất trong ngành!'
                  : 'Discover the latest news and trends in the industry!'}
              </p>

              {/* Instant Search Bar with Dropdown Result Overlay */}
              <div className="pt-2">
                <BlogSearchBar initialQuery={searchQuery ?? ''} />
              </div>
            </div>

            {/* Featured Hero Article Carousel (Auto-sliding with indicators) */}
            {featuredPosts.length > 0 && !searchQuery && (
              <section className="pt-2">
                <BlogHeroSlider posts={featuredPosts} />
              </section>
            )}

            {/* Client-Side Most Recent Section with In-Place Filters & In-Place Load More */}
            <BlogPageClient
              initialPosts={regularPosts}
              initialPagination={{
                ...pagination,
                page: 1,
              }}
              categories={categories}
              initialCategorySlug={categorySlug ?? null}
              initialSearchQuery={searchQuery ?? ''}
            />
          </div>
        </main>
      </div>

      {/* ========================================================================= */}
      {/* PRE-FOOTER CTA (STICKY REVEAL CURTAIN - MATCHING CLASS-SCHEDULING-BOOKING) */}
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
