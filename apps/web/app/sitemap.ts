import type { MetadataRoute } from 'next'
import { prisma } from '@stuvin/db'
import { ORDERED_DOCS } from '@/lib/docs/registry'
import { getDocsCanonicalUrl } from '@/lib/open-source'

export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://stuvin.com').replace(/\/+$/, '')

  // Static marketing routes
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 1.0,
    },
    {
      url: `${baseUrl}/pricing`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/opening-studio`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/customer-stories`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${baseUrl}/blog`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/open-source`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/open-source/licensing`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    {
      url: `${baseUrl}/security`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.7,
    },
  ]

  const docRoutes: MetadataRoute.Sitemap = ORDERED_DOCS.map((doc) => ({
    url: getDocsCanonicalUrl(doc.slug),
    lastModified: new Date(),
    changeFrequency: 'weekly',
    priority: doc.slug === '' ? 0.9 : 0.8,
  }))

  // Dynamic Blog Posts
  const now = new Date()
  const posts = await prisma.blogPost.findMany({
    where: {
      deletedAt: null,
      noIndex: false,
      OR: [
        { status: 'PUBLISHED' },
        { status: 'SCHEDULED', scheduledAt: { lte: now } },
      ],
    },
    select: {
      slug: true,
      updatedAt: true,
    },
  })

  const postRoutes: MetadataRoute.Sitemap = posts.map((post) => ({
    url: `${baseUrl}/blog/${post.slug}`,
    lastModified: post.updatedAt,
    changeFrequency: 'weekly',
    priority: 0.8,
  }))

  // Dynamic Categories
  const categories = await prisma.blogCategory.findMany({
    where: {
      deletedAt: null,
      isActive: true,
    },
    select: {
      slug: true,
      updatedAt: true,
    },
  })

  const categoryRoutes: MetadataRoute.Sitemap = categories.map((cat) => ({
    url: `${baseUrl}/blog/category/${cat.slug}`,
    lastModified: cat.updatedAt,
    changeFrequency: 'weekly',
    priority: 0.7,
  }))

  // Dynamic Tags
  const tags = await prisma.blogTag.findMany({
    select: {
      slug: true,
      updatedAt: true,
    },
  })

  const tagRoutes: MetadataRoute.Sitemap = tags.map((t) => ({
    url: `${baseUrl}/blog/tag/${t.slug}`,
    lastModified: t.updatedAt,
    changeFrequency: 'monthly',
    priority: 0.5,
  }))

  return [...staticRoutes, ...docRoutes, ...postRoutes, ...categoryRoutes, ...tagRoutes]
}
