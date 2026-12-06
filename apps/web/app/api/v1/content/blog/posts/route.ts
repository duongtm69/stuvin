import { NextRequest, NextResponse } from 'next/server'
import {
  listBlogPosts,
  createBlogPost,
  CreateBlogPostSchema,
} from '@stuvin/blog'
import { requireBlogApiScope } from '@/lib/blog-api-auth'

export async function GET(request: NextRequest) {
  const auth = await requireBlogApiScope(request, 'blog:read')
  if (!auth.success) return auth.response

  const { searchParams } = new URL(request.url)
  const statusParam = searchParams.get('status')
  const status = (statusParam === 'DRAFT' || statusParam === 'SCHEDULED' || statusParam === 'PUBLISHED' || statusParam === 'ARCHIVED') ? statusParam : undefined
  const categorySlug = searchParams.get('category') || undefined
  const tagSlug = searchParams.get('tag') || undefined
  const search = searchParams.get('search') || searchParams.get('q') || undefined
  const page = parseInt(searchParams.get('page') || '1', 10) || 1
  const limit = parseInt(searchParams.get('limit') || '12', 10) || 12

  try {
    const result = await listBlogPosts({
      status,
      categorySlug,
      tagSlug,
      search,
      page,
      limit,
    })

    return NextResponse.json(result)
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi lấy danh sách bài viết' },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireBlogApiScope(request, 'blog:create')
  if (!auth.success) return auth.response

  let body
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Payload không hợp lệ' }, { status: 400 })
  }

  // Idempotency support
  const idempotencyKey =
    request.headers.get('idempotency-key') ||
    request.headers.get('x-idempotency-key') ||
    body.idempotencyKey

  const parsed = CreateBlogPostSchema.safeParse({
    ...body,
    idempotencyKey: idempotencyKey || undefined,
  })

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message || 'Dữ liệu không hợp lệ',
        details: parsed.error.issues,
      },
      { status: 400 }
    )
  }

  try {
    const post = await createBlogPost(parsed.data, auth.actor)
    return NextResponse.json(
      {
        success: true,
        post,
      },
      { status: 201 }
    )
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi tạo bài viết' },
      { status: 500 }
    )
  }
}
