import type { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://stuvin.com').replace(/\/+$/, '')

  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/blog', '/blog/*'],
        disallow: [
          '/api/',
          '/blog/preview/',
          '/portal/',
          '/staff/',
          '/teacher/',
          '/login',
          '/register',
          '/reset-password',
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
