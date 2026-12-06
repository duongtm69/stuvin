import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'
import { BlogCard } from '@/components/blog/blog-card'
import { ArticleShareButtons } from '@/components/blog/article-share-buttons'
import { ArticleTableOfContents } from '@/components/blog/article-table-of-contents'
import {
  ArticleContentRenderer,
  injectHeadingIds,
} from '@/components/blog/article-content-renderer'
import {
  getBlogPostBySlug,
  getRelatedPosts,
  renderBlogDisplayHtml,
} from '@stuvin/blog'
import { CaretRight, Tag as TagIcon } from '@phosphor-icons/react/dist/ssr'
import { cookies } from 'next/headers'
import {
  localizeCategoryName,
  localizeTagName,
} from '@/lib/blog-localization'

export const dynamic = 'force-dynamic'

interface ArticlePageProps {
  params: Promise<{ slug: string }>
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>
}

export async function generateMetadata(
  props: ArticlePageProps
): Promise<Metadata> {
  const { slug } = await props.params
  const sParams = props.searchParams ? await props.searchParams : {}
  const urlLang = typeof sParams.lang === 'string' ? sParams.lang : typeof sParams.locale === 'string' ? sParams.locale : undefined
  const cookieStore = await cookies()
  const cookieLocale = cookieStore.get('stuvin_locale')?.value
  const locale = (urlLang || cookieLocale)?.toLowerCase() === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  const post = await getBlogPostBySlug(slug, false, locale)

  if (!post) {
    return {
      title: isVi ? 'Bài viết không tồn tại | STUVIN Blog' : 'Article Not Found | STUVIN Blog',
      robots: { index: false, follow: false },
    }
  }

  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://stuvin.com').replace(/\/+$/, '')
  const title = `${post.seoTitle || post.title} | STUVIN Blog`
  const description = post.seoDescription || post.excerpt || ''
  const canonical = post.canonicalUrl || `${baseUrl}/blog/${post.slug}`
  const ogImage = post.featuredImage ? [post.featuredImage] : []

  return {
    title,
    description,
    alternates: {
      canonical,
    },
    robots: post.noIndex
      ? { index: false, follow: false }
      : { index: true, follow: true },
    openGraph: {
      title,
      description,
      type: 'article',
      url: canonical,
      publishedTime: post.publishedAt?.toISOString(),
      modifiedTime: post.updatedAt.toISOString(),
      authors: post.authorName ? [post.authorName] : undefined,
      images: ogImage,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: ogImage,
    },
  }
}

export default async function BlogPostPage(props: ArticlePageProps) {
  const { slug } = await props.params
  const sParams = props.searchParams ? await props.searchParams : {}
  const urlLang = typeof sParams.lang === 'string' ? sParams.lang : typeof sParams.locale === 'string' ? sParams.locale : undefined
  const cookieStore = await cookies()
  const cookieLocale = cookieStore.get('stuvin_locale')?.value
  const locale = (urlLang || cookieLocale)?.toLowerCase() === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  const post = await getBlogPostBySlug(slug, false, locale)

  if (!post) {
    notFound()
  }

  const postTitle = post.title
  const postExcerpt = post.excerpt
  const categoryName = post.category ? localizeCategoryName(post.category.slug, post.category.name, isVi) : ''
  const authorDisplayName =
    post.authorName && post.authorName !== 'Super Admin'
      ? post.authorName
      : isVi
        ? 'Ban biên tập STUVIN'
        : 'STUVIN Editorial Team'

  // Related posts (same category + fallback)
  const relatedPosts = await getRelatedPosts(post.id, post.primaryCategoryId, 3)

  const rawHtml = renderBlogDisplayHtml(post)
  const { htmlWithIds, headings } = injectHeadingIds(rawHtml)
  const finalHtml = htmlWithIds
  const finalHeadings = headings

  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://stuvin.com').replace(/\/+$/, '')
  const articleUrl = `${baseUrl}/blog/${post.slug}`
  const formattedDate = post.publishedAt
    ? new Date(post.publishedAt).toLocaleDateString(isVi ? 'vi-VN' : 'en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })
    : null

  // JSON-LD Structured Data for Google Search
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: postTitle,
    description: post.seoDescription || post.excerpt || '',
    image: post.featuredImage ? [post.featuredImage] : [],
    datePublished: post.publishedAt?.toISOString(),
    dateModified: post.updatedAt.toISOString(),
    author: {
      '@type': 'Person',
      name: authorDisplayName,
    },
    publisher: {
      '@type': 'Organization',
      name: 'STUVIN',
      logo: {
        '@type': 'ImageObject',
        url: `${baseUrl}/icon.png`,
      },
    },
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': articleUrl,
    },
  }

  return (
    <div
      className="min-h-screen bg-[#0F172A] flex flex-col selection:bg-teal-500 selection:text-white"
      style={{ color: '#0F172A' }}
    >
      {/* JSON-LD Script */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />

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
        <main style={{ paddingTop: '150px', paddingBottom: relatedPosts.length > 0 ? 0 : '96px' }}>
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
                  <Link
                    href={`/blog/category/${post.category.slug}`}
                    className="hover:text-[#0F172A] transition-colors"
                  >
                    {categoryName}
                  </Link>
                </>
              )}
            </nav>

            {/* Header Area */}
            <div className="space-y-4">
              {post.category && (
                <div>
                  <Link
                    href={`/blog/category/${post.category.slug}`}
                    style={{
                      fontFamily: 'var(--font-inter)',
                      color: '#0D9488',
                      backgroundColor: '#CCFBF1',
                      border: '1px solid #99F6E4',
                      textDecoration: 'none',
                    }}
                    className="inline-block px-3 py-1 rounded-[6px] text-xs font-bold tracking-wide hover:brightness-95 transition shadow-xs"
                  >
                    {categoryName}
                  </Link>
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
                {postTitle}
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
                  {/* Author */}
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
                      {authorDisplayName.charAt(0).toUpperCase()}
                    </div>
                    <span style={{ fontWeight: 700, color: '#0F172A' }}>
                      {authorDisplayName}
                    </span>
                  </div>

                  <span>•</span>

                  {/* Date */}
                  {formattedDate && <span>{formattedDate}</span>}

                  <span>•</span>

                  {/* Reading Time */}
                  <span>
                    {isVi
                      ? `${post.readingTimeMinutes} phút đọc`
                      : `${post.readingTimeMinutes} min read`}
                  </span>
                </div>

                {/* Social Share Buttons */}
                <ArticleShareButtons url={articleUrl} title={postTitle} />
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
                    alt={post.featuredImageAlt || postTitle}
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
            {postExcerpt && (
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
                  {postExcerpt}
                </p>
              </div>
            )}

            {/* Main Article Body + Sticky TOC Sidebar */}
            <div className="flex flex-col lg:flex-row gap-12 pt-4">
              {/* Sticky Table of Contents (Desktop) */}
              {finalHeadings.length > 0 && (
                <aside className="hidden lg:block w-64 shrink-0">
                  <div className="sticky top-28 space-y-6">
                    <ArticleTableOfContents headings={finalHeadings} />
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
                      <ArticleShareButtons url={articleUrl} title={postTitle} />
                    </div>
                  </div>
                </aside>
              )}

              {/* Editorial Content */}
              <div className="flex-1 min-w-0 max-w-3xl">
                <ArticleContentRenderer html={finalHtml} />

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
                      <Link
                        key={tag.id}
                        href={`/blog/tag/${tag.slug}`}
                        style={{
                          fontFamily: 'var(--font-inter)',
                          backgroundColor: '#F1F5F9',
                          color: '#334155',
                          border: '1px solid #E2E8F0',
                          borderRadius: '9999px',
                          padding: '5px 14px',
                          fontSize: '12.5px',
                          fontWeight: 600,
                          textDecoration: 'none',
                        }}
                        className="hover:bg-[#CCFBF1] hover:text-[#0D9488] hover:border-[#99F6E4] transition-all duration-150"
                      >
                        #{localizeTagName(tag.slug, tag.name, isVi)}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </article>

          {/* Other Blog Posts / Related Posts Section */}
          {relatedPosts.length > 0 && (
            <section
              style={{
                backgroundColor: '#F8FAFC',
                marginTop: '80px',
                paddingTop: '64px',
                paddingBottom: '96px',
                borderBottomLeftRadius: '44px',
                borderBottomRightRadius: '44px',
              }}
            >
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
                <div className="flex items-center justify-between">
                  <h2
                    style={{
                      fontFamily: 'var(--font-manrope)',
                      fontSize: 'clamp(24px, 3vw, 32px)',
                      fontWeight: 800,
                      color: '#0F172A',
                      letterSpacing: '-0.02em',
                    }}
                  >
                    {isVi ? 'Bài viết liên quan' : 'Related articles'}
                  </h2>
                  <Link
                    href="/blog"
                    style={{
                      fontFamily: 'var(--font-inter)',
                      color: '#0D9488',
                      fontWeight: 700,
                      fontSize: '14px',
                      textDecoration: 'none',
                    }}
                    className="inline-flex items-center gap-1 hover:text-[#0F172A] transition-colors"
                  >
                    <span>{isVi ? 'Xem tất cả' : 'View all'}</span>
                    <CaretRight size={14} weight="bold" />
                  </Link>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                  {relatedPosts.map((rel) => (
                    <BlogCard key={rel.id} post={rel} locale={locale} />
                  ))}
                </div>
              </div>
            </section>
          )}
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
