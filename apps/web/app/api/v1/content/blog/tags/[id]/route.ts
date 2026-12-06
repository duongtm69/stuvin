import { NextRequest, NextResponse } from 'next/server'
import { deleteBlogTag } from '@stuvin/blog'
import { requireBlogApiScope } from '@/lib/blog-api-auth'

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireBlogApiScope(request, 'blog:delete')
  if (!auth.success) return auth.response

  const { id } = await context.params

  try {
    await deleteBlogTag(id)
    return NextResponse.json({ success: true, message: 'Đã xóa thẻ thành công' })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi xóa thẻ' },
      { status: 500 }
    )
  }
}
