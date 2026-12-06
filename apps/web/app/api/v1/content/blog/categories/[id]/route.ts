import { NextRequest, NextResponse } from 'next/server'
import {
  updateBlogCategory,
  deleteBlogCategory,
  UpdateBlogCategorySchema,
} from '@stuvin/blog'
import { prisma } from '@stuvin/db'
import { requireBlogApiScope } from '@/lib/blog-api-auth'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireBlogApiScope(request, 'blog:read')
  if (!auth.success) return auth.response

  const { id } = await context.params

  try {
    let category = await prisma.blogCategory.findUnique({
      where: { id },
      include: { _count: { select: { posts: true } } },
    })

    if (!category) {
      category = await prisma.blogCategory.findUnique({
        where: { slug: id },
        include: { _count: { select: { posts: true } } },
      })
    }

    if (!category || category.deletedAt) {
      return NextResponse.json({ error: 'Không tìm thấy chuyên mục' }, { status: 404 })
    }

    return NextResponse.json({ category })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi lấy thông tin chuyên mục' },
      { status: 500 }
    )
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireBlogApiScope(request, 'blog:update')
  if (!auth.success) return auth.response

  const { id } = await context.params

  let body
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Payload không hợp lệ' }, { status: 400 })
  }

  const parsed = UpdateBlogCategorySchema.safeParse(body)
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
    const updated = await updateBlogCategory(id, parsed.data)
    return NextResponse.json({ success: true, category: updated })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi cập nhật chuyên mục' },
      { status: 500 }
    )
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireBlogApiScope(request, 'blog:delete')
  if (!auth.success) return auth.response

  const { id } = await context.params

  try {
    await deleteBlogCategory(id)
    return NextResponse.json({ success: true, message: 'Đã xóa chuyên mục thành công' })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi xóa chuyên mục' },
      { status: 400 }
    )
  }
}
