import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const listBlogPosts = vi.hoisted(() => vi.fn())
const locale = vi.hoisted(() => ({ value: 'vi' }))

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => ({ value: locale.value }) })),
}))
vi.mock('@stuvin/blog', () => ({ listBlogPosts }))
vi.mock('@/components/marketing/navbar', () => ({ PublicNavbar: () => null }))
vi.mock('@/components/marketing/footer', () => ({ PublicFooter: () => null }))
vi.mock('@/components/marketing/pre-footer-cta', () => ({ PublicPreFooterCTA: () => null }))
vi.mock('@/components/blog/blog-card', async () => {
  const React = await import('react')
  return { BlogCard: ({ post }: { post: { slug: string; title: string } }) =>
    React.createElement('a', { href: `/blog/${post.slug}` }, post.title) }
})

import CustomerStoriesPage, { generateMetadata } from '../app/customer-stories/page'

describe('Public customer stories', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    locale.value = 'vi'
  })

  it('shows an honest empty state when no editorial story is published', async () => {
    listBlogPosts.mockResolvedValue({ posts: [], pagination: { total: 0 } })
    const html = renderToStaticMarkup(await CustomerStoriesPage())

    expect(listBlogPosts).toHaveBeenCalledWith({
      categorySlug: 'customer-stories',
      status: 'PUBLISHED',
      locale: 'vi',
      limit: 24,
    })
    expect(html).toContain('Chưa có câu chuyện được xuất bản')
    expect(html).not.toContain('Nguyễn Hoàng Long')
  })

  it('links to an actual published article returned by the content service', async () => {
    locale.value = 'en'
    listBlogPosts.mockResolvedValue({ posts: [{ id: 'story_1', slug: 'real-studio', title: 'Real Studio' }] })
    const html = renderToStaticMarkup(await CustomerStoriesPage())

    expect(html).toContain('/blog/real-studio')
    expect(html).toContain('Real Studio')
    expect(html).not.toContain('No customer stories published yet')
    expect(await generateMetadata()).toMatchObject({ title: 'Customer Stories | STUVIN' })
  })
})
