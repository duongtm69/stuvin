import { describe, it } from 'vitest'
import { prisma } from '@stuvin/db'

describe('Diagnose PUSW and minh.tran@stuvin.com Feed', () => {
  it('runs exact feed query from route.ts', async () => {
    console.log('START QUERY...')
    const orgIds = ['cmuxknj6c0000i1ww2vd2eq6z']
    try {
      const posts = await prisma.communityPost.findMany({
        where: {
          status: 'PUBLISHED',
          archivedAt: null,
          organizationId: { in: orgIds },
        },
        include: {
          revisions: {
            orderBy: { revisionNumber: 'desc' },
            take: 1,
          },
          comments: {
            where: { status: 'VISIBLE' },
            orderBy: { createdAt: 'asc' },
            take: 50,
            include: {
              customerProfile: {
                select: { id: true, fullName: true, avatarUrl: true },
              },
            },
          },
          reactions: true,
          attachments: {
            include: {
              asset: true,
            },
          },
        },
        orderBy: { publishedAt: 'desc' },
        take: 50,
      })
      console.log('EXACT QUERY SUCCESS, count:', posts.length)
      console.log('Post titles:', posts.map(p => p.revisions[0]?.title))
    } catch (err: any) {
      console.error('EXACT QUERY FAILED WITH ERROR:', err)
    }
  }, 30000)
})
