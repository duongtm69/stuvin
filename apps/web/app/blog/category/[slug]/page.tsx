import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'
import { BlogCard } from '@/components/blog/blog-card'
import { BlogCategoriesFilter } from '@/components/blog/blog-categories-filter'
import { listBlogPosts, listBlogCategories } from '@stuvin/blog'
import { prisma } from '@stuvin/db'
import { CaretRight, Plus } from '@phosphor-icons/react/dist/ssr'

import { cookies } from 'next/headers'
import { CATEGORY_NAME_MAP, localizeCategoryName } from '@/lib/blog-localization'

export const dynamic = 'force-dynamic'

interface CategoryPageProps {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ page?: string }>
}

export async function generateMetadata(props: CategoryPageProps): Promise<Metadata> {
  const { slug } = await props.params
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  const category = await prisma.blogCategory.findUnique({
    where: { slug, deletedAt: null, isActive: true },
  })

  if (!category) {
    return {
      title: isVi ? 'Chuyên mục không tồn tại | STUVIN Blog' : 'Category Not Found | STUVIN Blog',
    }
  }

  const displayName = localizeCategoryName(category.slug, category.name, isVi)

  return {
    title: `${displayName} | STUVIN Blog`,
    description: isVi
      ? (category.description || `Các bài viết hữu ích về chủ đề ${displayName} tại STUVIN.`)
      : `Helpful articles and expert guides about ${displayName} on STUVIN.`,
  }
}

export default async function BlogCategoryPage(props: CategoryPageProps) {
  const { slug } = await props.params
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  const searchParams = await props.searchParams
  const currentPage = parseInt(searchParams.page || '1', 10) || 1

  const [dbCategory, categories] = await Promise.all([
    prisma.blogCategory.findUnique({
      where: { slug, deletedAt: null, isActive: true },
    }),
    listBlogCategories(true),
  ])

  const mappedCat = CATEGORY_NAME_MAP[slug]
  const category =
    dbCategory ??
    (mappedCat
      ? {
          id: slug,
          slug,
          name: mappedCat.vi,
          description: null,
        }
      : null)

  if (!category) notFound()

  const { posts, pagination } = await listBlogPosts({
    categorySlug: slug,
    page: currentPage,
    limit: 12,
    locale,
  })

  const categoryDisplayName = localizeCategoryName(category.slug, category.name, isVi)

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
              <span style={{ color: '#0F172A', fontWeight: 700 }}>{categoryDisplayName}</span>
            </nav>

            {/* Category Header */}
            <div className="space-y-4 max-w-3xl">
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
                {categoryDisplayName}
              </h1>

              {(isVi ? category.description : 'Discover practical playbooks, tools, and industry trends to scale your studio.') && (
                <p
                  style={{
                    fontSize: '17px',
                    lineHeight: 1.6,
                    color: '#475569',
                    fontFamily: 'var(--font-inter)',
                    fontWeight: 400,
                  }}
                >
                  {isVi ? category.description : 'Discover practical playbooks, tools, and industry trends to scale your studio.'}
                </p>
              )}
            </div>

            {/* Categories Pill Filter (Matching /blog) */}
            <BlogCategoriesFilter
              categories={categories}
              activeCategorySlug={slug}
            />

            {/* Posts Grid */}
            {posts.length === 0 ? (
              <div
                style={{
                  backgroundColor: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: '24px',
                  padding: '60px 20px',
                  textAlign: 'center',
                }}
              >
                <p style={{ fontSize: '18px', fontWeight: 700, color: '#1E293B', marginBottom: '8px' }}>
                  {isVi ? 'Chưa có bài viết nào trong chuyên mục này.' : 'No articles found in this category yet.'}
                </p>
                <p style={{ fontSize: '14px', color: '#64748B', marginBottom: '20px' }}>
                  {isVi
                    ? 'Các bài viết mới đang được biên soạn và sẽ sớm được cập nhật tại đây.'
                    : 'New articles are being written and will be published here soon.'}
                </p>
                <Link
                  href="/blog"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '10px 24px',
                    backgroundColor: '#0F172A',
                    color: '#FFFFFF',
                    borderRadius: '9999px',
                    fontSize: '14px',
                    fontWeight: 600,
                    textDecoration: 'none',
                  }}
                >
                  {isVi ? 'Xem tất cả bài viết' : 'View all articles'}
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 sm:gap-10">
                {posts.map((post) => (
                  <BlogCard key={post.id} post={post} />
                ))}
              </div>
            )}

            {/* Pagination */}
            {pagination.totalPages > 1 && (
              <div className="pt-10 flex justify-center items-center gap-3">
                {currentPage > 1 && (
                  <Link
                    href={`/blog/category/${slug}?page=${currentPage - 1}`}
                    style={{
                      fontFamily: 'var(--font-inter)',
                      backgroundColor: '#FFFFFF',
                      color: '#1E293B',
                      border: '1px solid #E2E8F0',
                      textDecoration: 'none',
                    }}
                    className="px-6 py-2.5 rounded-full text-sm font-semibold hover:bg-[#F8FAFC] transition shadow-xs"
                  >
                    {isVi ? 'Trang trước' : 'Previous page'}
                  </Link>
                )}
                {pagination.hasMore && (
                  <Link
                    href={`/blog/category/${slug}?page=${currentPage + 1}`}
                    style={{
                      fontFamily: 'var(--font-inter)',
                      backgroundColor: '#F1F5F9',
                      color: '#1E293B',
                      border: '1px solid #E2E8F0',
                      textDecoration: 'none',
                    }}
                    className="inline-flex items-center gap-2 px-7 py-3 rounded-full hover:bg-[#E2E8F0] hover:text-[#0F172A] text-sm font-semibold transition-all duration-200 shadow-sm"
                  >
                    <span>{isVi ? 'Xem thêm' : 'Load more'}</span>
                    <Plus size={14} weight="bold" />
                  </Link>
                )}
              </div>
            )}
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
