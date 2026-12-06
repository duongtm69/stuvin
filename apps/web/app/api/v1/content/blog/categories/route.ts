import { NextRequest, NextResponse } from 'next/server'
import {
  listBlogCategories,
  createBlogCategory,
  CreateBlogCategorySchema,
} from '@stuvin/blog'
import { requireBlogApiScope } from '@/lib/blog-api-auth'

export async function GET(request: NextRequest) {
  const auth = await requireBlogApiScope(request, 'blog:read')
  if (!auth.success) return auth.response

  try {
    const categories = await listBlogCategories(true)
    return NextResponse.json({ categories })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi lấy danh sách chuyên mục' },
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

  const parsed = CreateBlogCategorySchema.safeParse(body)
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
    const category = await createBlogCategory(parsed.data)
    return NextResponse.json({ success: true, category }, { status: 201 })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi tạo chuyên mục' },
      { status: 500 }
    )
  }
}
