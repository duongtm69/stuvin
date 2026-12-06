import { NextRequest, NextResponse } from 'next/server'
import {
  listBlogTags,
  createBlogTag,
  CreateBlogTagSchema,
} from '@stuvin/blog'
import { requireBlogApiScope } from '@/lib/blog-api-auth'

export async function GET(request: NextRequest) {
  const auth = await requireBlogApiScope(request, 'blog:read')
  if (!auth.success) return auth.response

  try {
    const tags = await listBlogTags()
    return NextResponse.json({ tags })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi lấy danh sách thẻ' },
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

  const parsed = CreateBlogTagSchema.safeParse(body)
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
    const tag = await createBlogTag(parsed.data)
    return NextResponse.json({ success: true, tag }, { status: 201 })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi tạo thẻ' },
      { status: 500 }
    )
  }
}
