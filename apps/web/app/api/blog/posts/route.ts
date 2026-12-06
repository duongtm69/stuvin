import { NextRequest, NextResponse } from 'next/server'
import { listBlogPosts } from '@stuvin/blog'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const categorySlug = searchParams.get('category') || undefined
  const tagSlug = searchParams.get('tag') || undefined
  const search = searchParams.get('search') || searchParams.get('q') || undefined
  const page = parseInt(searchParams.get('page') || '1', 10) || 1
  const limit = parseInt(searchParams.get('limit') || '9', 10) || 9

  try {
    const result = await listBlogPosts({
      status: 'PUBLISHED',
      categorySlug: categorySlug === 'all' ? undefined : categorySlug,
      tagSlug,
      search,
      page,
      limit,
    })

    return NextResponse.json(result)
  } catch (err) {
    console.error('Error fetching public blog posts:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi lấy danh sách bài viết' },
      { status: 500 }
    )
  }
}
