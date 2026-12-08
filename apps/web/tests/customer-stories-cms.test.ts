import { describe, expect, it } from 'vitest'
import {
  mapCmsPostsToCustomerStories,
  type RawCmsBlogPost,
} from '@/lib/customer-stories-cms'

describe('mapCmsPostsToCustomerStories', () => {
  it('returns empty arrays with zero fabricated fallback data when CMS has no posts', () => {
    const result = mapCmsPostsToCustomerStories([], 'vi')
    expect(result.videoStories).toEqual([])
    expect(result.studioStories).toEqual([])
    expect(result.mosaicPhotos).toEqual([])
    expect(result.totalCount).toBe(0)
  })

  it('maps bilingual structured CMS video and studio posts accurately', () => {
    const posts: RawCmsBlogPost[] = [
      {
        id: 'post_vid_1',
        slug: 'customer-story-video-mad-movement',
        title: 'MAD Movement VI',
        excerpt: 'Quote VI',
        featuredImage: '/images/4-reformer-coach.jpg',
        authorName: 'Nguyễn Hoàng Long',
        isFeatured: true,
        tags: [{ name: 'Video Story', slug: 'video-story' }],
        content: {
          type: 'doc',
          attrs: {
            customerStory: {
              kind: 'video',
              studioName: 'MAD Movement',
              founderName: 'Nguyễn Hoàng Long',
              founderRole: 'Nhà sáng lập',
              location: 'Hà Nội',
              categoryLabel: 'Pilates',
              quote: 'Quote VI',
              fullStory: 'Full VI',
              metricValue: '+38%',
              metricLabel: 'Hội viên',
              youtubeId: 'sQOaR6t84rs',
            },
          },
          content: [],
        },
        translations: [
          {
            locale: 'en',
            title: 'MAD Movement EN',
            excerpt: 'Quote EN',
            content: {
              type: 'doc',
              attrs: {
                customerStory: {
                  kind: 'video',
                  studioName: 'MAD Movement',
                  founderName: 'Nguyen Hoang Long',
                  founderRole: 'Founder',
                  location: 'Hanoi',
                  categoryLabel: 'Pilates & Strength',
                  quote: 'Quote EN',
                  fullStory: 'Full EN',
                  metricValue: '+38%',
                  metricLabel: 'Active members',
                  youtubeId: 'sQOaR6t84rs',
                },
              },
              content: [],
            },
          },
        ],
      },
      {
        id: 'post_studio_1',
        slug: 'customer-story-standard-cms-post',
        title: 'Sunrise Yoga Studio',
        excerpt: 'Published directly from STUVIN Admin CMS',
        featuredImage: '/images/1-yoga.jpg',
        authorName: 'Minh Anh',
        isFeatured: false,
        tags: [{ name: 'Yoga', slug: 'yoga' }],
        content: {
          type: 'doc',
          content: [
            {
              type: 'bulletList',
              content: [
                {
                  type: 'listItem',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'QR Check-in' }] }],
                },
              ],
            },
          ],
        },
        translations: [],
      },
    ]

    const enView = mapCmsPostsToCustomerStories(posts, 'en')
    expect(enView.videoStories).toHaveLength(1)
    expect(enView.videoStories[0]?.quote).toBe('Quote EN')
    expect(enView.videoStories[0]?.youtubeId).toBe('sQOaR6t84rs')

    expect(enView.studioStories).toHaveLength(1)
    expect(enView.studioStories[0]?.name).toBe('Sunrise Yoga Studio')
    expect(enView.studioStories[0]?.highlights).toEqual(['QR Check-in'])
    expect(enView.mosaicPhotos).toEqual(['/images/4-reformer-coach.jpg', '/images/1-yoga.jpg'])
  })
})
