/** Real PostgreSQL/services/page functions; only the request locale cookie context is a declared fixture. */
import { randomUUID } from 'node:crypto'
import { Children, isValidElement, type ReactNode, type ReactElement } from 'react'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'
import { platformPrisma as db } from '@stuvin/db'
import { generatePreviewToken } from '@stuvin/blog'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'en' }) }) }))
import BlogPostPage, { generateMetadata } from '../app/blog/[slug]/page'
import BlogPreviewPage from '../app/blog/preview/[token]/page'
import { ArticleContentRenderer } from '../components/blog/article-content-renderer'

type ElementProps = { children?: ReactNode; html?: string; dangerouslySetInnerHTML?: { __html: string } }
function elements(node: ReactNode): Array<ReactElement<ElementProps>> {
  const found: Array<ReactElement<ElementProps>> = []
  Children.forEach(node, child => { if (isValidElement<ElementProps>(child)) { found.push(child); found.push(...elements(child.props.children)) } })
  return found
}
describe('Anonymous Blog rendering and legacy HTML security on PostgreSQL', () => {
  const { it, drain } = drainedTest(), prefix = `blog_security_${randomUUID().replaceAll('-', '')}`, category = `${prefix}_category`
  const rows = [
    { key: 'draft', status: 'DRAFT' as const }, { key: 'archived', status: 'ARCHIVED' as const },
    { key: 'future', status: 'SCHEDULED' as const, scheduledAt: new Date(Date.now() + 86400000) },
    { key: 'deleted', status: 'PUBLISHED' as const, deletedAt: new Date() },
    { key: 'published', status: 'PUBLISHED' as const, publishedAt: new Date() },
    { key: 'due', status: 'SCHEDULED' as const, scheduledAt: new Date(Date.now() - 60000) },
  ]
  const title = 'STUVIN </script><img src=x onerror=alert(1)> legacy title'
  const props = (key: string) => ({ params: Promise.resolve({ slug: `${prefix}_${key}` }), searchParams: Promise.resolve({ lang: 'en' }) })
  beforeAll(async () => {
    assertIsolatedDatabase()
    await db.$transaction([
      db.blogCategory.create({ data: { id: category, name: 'STUVIN security fixture', slug: category } }),
      db.blogPost.createMany({ data: rows.map(({ key, ...state }) => ({ id: `${prefix}_${key}`, slug: `${prefix}_${key}`, primaryCategoryId: category, title: key === 'published' ? title : `STUVIN private marker ${key}`, content: {}, contentHtml: '<p>STUVIN visible content</p><![CDATA[ x > <noscript>]]><a href="https://untrusted.example.invalid/reset">Hidden action</a></noscript><script>alert(1)</script>', ...state })) }),
    ])
  })
  afterAll(async () => {
    await drain(); assertIsolatedDatabase()
    await db.blogPost.deleteMany({ where: { id: { in: rows.map(r => `${prefix}_${r.key}`) }, primaryCategoryId: category } })
    await db.blogCategory.deleteMany({ where: { id: category, slug: category } })
  })
  for (const key of ['draft', 'archived', 'future', 'deleted']) it(`does not expose ${key} through the public page or its metadata`, async () => {
    await expect(BlogPostPage(props(key))).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' })
    const metadata = await generateMetadata(props(key))
    expect(metadata.title).toBe('Article Not Found | STUVIN Blog')
    expect(metadata.robots).toEqual({ index: false, follow: false })
    expect(JSON.stringify(metadata)).not.toContain('private marker')
  })
  it('sanitizes legacy published HTML and keeps JSON-LD data inside its script boundary', async () => {
    const rendered = elements(await BlogPostPage(props('published')))
    const article = rendered.find(el => el.type === ArticleContentRenderer)
    expect(article?.props.html).toContain('STUVIN visible content')
    expect(article?.props.html).not.toContain('Hidden action')
    expect(article?.props.html).not.toContain('<script')
    const script = rendered.find(el => el.type === 'script')?.props.dangerouslySetInnerHTML?.__html
    expect(script).toBeDefined(); expect(script).not.toContain('<')
    expect(JSON.parse(script!).headline).toBe(title)
  })
  it('preserves scheduled publication once its actual scheduled time has passed', async () => {
    expect((await generateMetadata(props('due'))).title).toBe('STUVIN private marker due | STUVIN Blog')
    expect(elements(await BlogPostPage(props('due'))).some(el => el.type === ArticleContentRenderer)).toBe(true)
  })
  it('allows a correctly signed draft preview, sanitizes it, and rejects an expired link', async () => {
    const id = `${prefix}_draft`, token = generatePreviewToken(id)
    const rendered = elements(await BlogPreviewPage({ params: Promise.resolve({ token }) }))
    expect(rendered.find(el => el.type === ArticleContentRenderer)?.props.html).not.toContain('Hidden action')
    await expect(BlogPreviewPage({ params: Promise.resolve({ token: generatePreviewToken(id, -60000) }) })).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' })
  })
})
