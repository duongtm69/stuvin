import type { Metadata } from 'next'
import { getLocale } from 'next-intl/server'
import Image from 'next/image'
import Link from 'next/link'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'
import { ArticleShareButtons } from '@/components/blog/article-share-buttons'
import { ArticleTableOfContents } from '@/components/blog/article-table-of-contents'
import {
  ArticleContentRenderer,
  injectHeadingIds,
} from '@/components/blog/article-content-renderer'
import {
  verifyPreviewToken,
  getBlogPostById,
  renderBlogDisplayHtml,
} from '@stuvin/blog'
import { notFound } from 'next/navigation'
import { Eye, Tag as TagIcon, CaretRight } from '@phosphor-icons/react/dist/ssr'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const isVi = locale !== 'en'
  return {
    referrer: 'no-referrer',
    title: isVi ? '[Xem trước] STUVIN Blog' : '[Preview] STUVIN Blog',
    robots: {
      index: false,
      follow: false,
    },
  }
}

interface PreviewPageProps {
  params: Promise<{ token: string }>
}

export default async function BlogPreviewPage(props: PreviewPageProps) {
  const locale = await getLocale()
  const isVi = locale !== 'en'
  const { token } = await props.params
  const verified = verifyPreviewToken(token)

  if (!verified.valid || !verified.postId) {
    notFound()
  }

  const post = await getBlogPostById(verified.postId)
  if (!post) {
    notFound()
  }

  const rawHtml = renderBlogDisplayHtml(post)
  const { htmlWithIds, headings } = injectHeadingIds(rawHtml)
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://stuvin.com').replace(/\/+$/, '')
  const articleUrl = `${baseUrl}/blog/${post.slug}`
  const formattedDate = post.publishedAt
    ? new Date(post.publishedAt).toLocaleDateString(isVi ? 'vi-VN' : 'en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })
    : null

  return (
    <div
      className="min-h-screen bg-[#0F172A] flex flex-col selection:bg-teal-500 selection:text-white"
      style={{ color: '#0F172A' }}
    >
      {/* Top Floating Preview Banner */}
      <div className="sticky top-0 z-50 bg-amber-500 text-white px-4 py-2.5 shadow-md flex items-center justify-center gap-2 text-xs md:text-sm font-semibold">
        <Eye className="w-4 h-4" weight="bold" />
        <span>
          {isVi
            ? `CHẾ ĐỘ XEM TRƯỚC (Xem Trước Bài Viết / Chưa Xuất Bản) — Trạng thái hiện tại: ${post.status}`
            : `PREVIEW MODE (Article Preview / Unpublished) — Current status: ${post.status}`}
        </span>
      </div>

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
          <article className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            {/* Breadcrumbs */}
            <nav
              style={{ fontFamily: 'var(--font-inter)' }}
              className="flex items-center gap-2 text-xs text-[#64748B] font-medium"
            >
              <Link href="/blog" className="hover:text-[#0F172A] transition-colors">
                Blog
              </Link>
              {post.category && (
                <>
                  <CaretRight size={12} weight="bold" />
                  <span style={{ color: '#0F172A', fontWeight: 700 }}>
                    {post.category.name}
                  </span>
                </>
              )}
            </nav>

            {/* Header Area */}
            <div className="space-y-4">
              {post.category && (
                <div>
                  <span
                    style={{
                      fontFamily: 'var(--font-inter)',
                      color: '#0D9488',
                      backgroundColor: '#CCFBF1',
                      border: '1px solid #99F6E4',
                    }}
                    className="inline-block px-3 py-1 rounded-[6px] text-xs font-bold tracking-wide shadow-xs"
                  >
                    {post.category.name}
                  </span>
                </div>
              )}

              <h1
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(30px, 4vw, 48px)',
                  fontWeight: 800,
                  color: '#0F172A',
                  letterSpacing: '-0.025em',
                  lineHeight: 1.2,
                }}
              >
                {post.title}
              </h1>

              {/* Meta Bar */}
              <div
                style={{
                  borderBottom: '1px solid #F1F5F9',
                  paddingBottom: '20px',
                  paddingTop: '8px',
                }}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div
                  style={{ fontFamily: 'var(--font-inter)' }}
                  className="flex items-center gap-3.5 text-xs md:text-sm text-[#64748B]"
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '50%',
                        backgroundColor: '#2DD4BF',
                        color: '#0F172A',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 800,
                        fontSize: '14px',
                        fontFamily: 'var(--font-manrope)',
                        boxShadow: '0 2px 8px rgba(45, 212, 191, 0.3)',
                      }}
                    >
                      {post.authorName ? post.authorName.charAt(0).toUpperCase() : 'S'}
                    </div>
                    <span style={{ fontWeight: 700, color: '#0F172A' }}>
                      {post.authorName || 'STUVIN Editorial Team'}
                    </span>
                  </div>

                  <span>•</span>

                  {/* Date */}
                  {formattedDate && <span>{formattedDate}</span>}

                  <span>•</span>

                  {/* Reading Time */}
                  <span>{post.readingTimeMinutes} {isVi ? 'phút đọc' : 'min read'}</span>
                </div>

                <ArticleShareButtons url={articleUrl} title={post.title} />
              </div>
            </div>

            {/* Featured Hero Image */}
            {post.featuredImage && (
              <div className="space-y-2">
                <div
                  style={{
                    border: '1px solid #E2E8F0',
                    borderRadius: '24px',
                    overflow: 'hidden',
                    boxShadow: '0 4px 16px rgba(0,0,0,0.04)',
                  }}
                  className="relative w-full aspect-[16/10] md:aspect-[16/9] bg-gray-100"
                >
                  <Image
                    src={post.featuredImage}
                    alt={post.featuredImageAlt || post.title}
                    fill
                    priority
                    sizes="(max-width: 1024px) 100vw, 1024px"
                    className="object-cover object-center"
                  />
                </div>
                {post.featuredImageCaption && (
                  <p
                    style={{ fontFamily: 'var(--font-inter)' }}
                    className="text-xs text-center text-[#64748B] italic pt-1"
                  >
                    {post.featuredImageCaption}
                  </p>
                )}
              </div>
            )}

            {/* Key Takeaways Box (if excerpt present) */}
            {post.excerpt && (
              <div
                style={{
                  backgroundColor: '#F0FDFA',
                  borderTop: '1px solid #CCFBF1',
                  borderRight: '1px solid #CCFBF1',
                  borderBottom: '1px solid #CCFBF1',
                  borderLeft: '5px solid #2DD4BF',
                  borderRadius: '16px',
                  padding: '24px 28px',
                }}
                className="space-y-2"
              >
                <div
                  style={{
                    fontFamily: 'var(--font-inter)',
                    fontSize: '11px',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: '0.08em',
                    color: '#0D9488',
                  }}
                >
                  {isVi ? 'Tóm tắt nội dung chính' : 'Key Takeaways'}
                </div>
                <p
                  style={{
                    fontFamily: 'var(--font-inter)',
                    fontSize: '16px',
                    lineHeight: 1.7,
                    color: '#0F172A',
                    margin: 0,
                    fontWeight: 500,
                  }}
                >
                  {post.excerpt}
                </p>
              </div>
            )}

            {/* Main Article Body + Sticky TOC Sidebar */}
            <div className="flex flex-col lg:flex-row gap-12 pt-4">
              {headings.length > 0 && (
                <aside className="hidden lg:block w-64 shrink-0">
                  <div className="sticky top-28 space-y-6">
                    <ArticleTableOfContents headings={headings} />
                    <div className="pt-4 border-t border-[#F1F5F9]">
                      <div
                        style={{
                          fontFamily: 'var(--font-inter)',
                          fontSize: '11px',
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          letterSpacing: '0.08em',
                          color: '#64748B',
                        }}
                        className="mb-3"
                      >
                        {isVi ? 'Chia sẻ bài viết' : 'Share this article'}
                      </div>
                      <ArticleShareButtons url={articleUrl} title={post.title} />
                    </div>
                  </div>
                </aside>
              )}

              <div className="flex-1 min-w-0 max-w-3xl">
                <ArticleContentRenderer html={htmlWithIds} />

                {/* Tags Section */}
                {post.tags && post.tags.length > 0 && (
                  <div className="pt-10 mt-12 border-t border-[#E2E8F0] flex flex-wrap items-center gap-2">
                    <span
                      style={{
                        fontFamily: 'var(--font-inter)',
                        fontSize: '13px',
                        fontWeight: 700,
                        color: '#64748B',
                      }}
                      className="flex items-center gap-1 mr-2"
                    >
                      <TagIcon size={14} weight="bold" />
                      {isVi ? 'Thẻ chủ đề:' : 'Tags:'}
                    </span>
                    {post.tags.map((tag) => (
                      <span
                        key={tag.id}
                        style={{
                          fontFamily: 'var(--font-inter)',
                          backgroundColor: '#F1F5F9',
                          color: '#334155',
                          border: '1px solid #E2E8F0',
                          borderRadius: '9999px',
                          padding: '5px 14px',
                          fontSize: '12.5px',
                          fontWeight: 600,
                        }}
                      >
                        #{tag.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </article>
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
          title={isVi ? 'Trải nghiệm công cụ xếp lịch & đặt chỗ thông minh trong thực tế' : 'Experience smart studio scheduling & booking in action'}
          subtitle={isVi ? 'Tự mình trải nghiệm sự khác biệt và tối ưu hóa vận hành studio ngay hôm nay.' : 'See the difference for yourself and streamline your studio operations today.'}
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
