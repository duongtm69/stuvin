'use client'

import React, { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { useLocale } from 'next-intl'

interface PostDetail {
  id: string
  title: string
  body: string
  bodyFormat: string
  publishedAt: string
  commentCount: number
  reactionCount: number
  myReaction: string | null
  audiences: Array<{ audienceType: string; tierName?: string }>
}

interface CommentItem {
  id: string
  authorName: string
  isStaff: boolean
  body: string
  createdAt: string
  replies?: CommentItem[]
}

export default function MemberPostDetailPage() {
  const params = useParams()
  const postId = params.postId as string
  const locale = useLocale()
  const isVi = locale !== 'en'

  const [post, setPost] = useState<PostDetail | null>(null)
  const [comments, setComments] = useState<CommentItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Comment creation state
  const [commentBody, setCommentBody] = useState('')
  const [replyingToId, setReplyingToId] = useState<string | null>(null)
  const [replyBody, setReplyBody] = useState('')
  const [submittingComment, setSubmittingComment] = useState(false)

  useEffect(() => {
    fetchPostAndComments()
  }, [postId])

  async function fetchPostAndComments() {
    setLoading(true)
    setError(null)
    try {
      const [postRes, commentsRes] = await Promise.all([
        fetch(`/api/portal/community/${postId}`),
        fetch(`/api/portal/community/${postId}/comments`),
      ])

      const postJson = await postRes.json()
      const commentsJson = await commentsRes.json()

      if (!postRes.ok) {
        throw new Error(
          postJson.error ||
            (isVi ? 'Không tìm thấy bài viết hoặc bạn không có quyền truy cập' : 'Post not found or access denied')
        )
      }

      setPost(postJson.data)
      setComments(commentsJson.data || [])
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  async function handlePostComment(e: React.FormEvent, parentId: string | null = null) {
    e.preventDefault()
    const text = parentId ? replyBody : commentBody
    if (!text.trim()) return

    setSubmittingComment(true)
    setError(null)

    try {
      const idempotencyKey = `comment_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
      const res = await fetch(`/api/portal/community/${postId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          body: text.trim(),
          parentCommentId: parentId,
          idempotencyKey,
        }),
      })

      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || (isVi ? 'Không thể đăng bình luận' : 'Failed to post comment'))
      }

      if (parentId) {
        setReplyBody('')
        setReplyingToId(null)
      } else {
        setCommentBody('')
      }

      fetchPostAndComments()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmittingComment(false)
    }
  }

  async function handleToggleReaction(currentReaction: string | null, newType: string) {
    const targetType = currentReaction === newType ? null : newType
    try {
      const res = await fetch(`/api/portal/community/${postId}/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: targetType }),
      })
      const json = await res.json()
      if (res.ok && post) {
        const diff = targetType ? (currentReaction ? 0 : 1) : -1
        setPost({
          ...post,
          myReaction: json.data.activeReaction,
          reactionCount: Math.max(0, post.reactionCount + diff),
        })
      }
    } catch (err) {
      console.error(err)
    }
  }

  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-gray-500">
        {isVi ? 'Đang tải bài viết...' : 'Loading article...'}
      </div>
    )
  }
  if (!post) {
    return (
      <div className="p-8 text-center max-w-lg mx-auto space-y-4">
        <p className="text-red-500 font-medium">
          {error || (isVi ? 'Không tìm thấy bài viết hoặc bạn không có quyền truy cập' : 'Post not found or access denied')}
        </p>
        <Link href="/portal/community" className="text-sm text-blue-600 hover:underline">
          {isVi ? 'Quay lại bảng tin cộng đồng' : 'Return to Community Feed'}
        </Link>
      </div>
    )
  }

  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto space-y-8">
      <div>
        <Link href="/portal/community" className="text-xs text-gray-500 hover:underline">
          {isVi ? '← Quay lại bảng tin cộng đồng' : '← Back to Community Feed'}
        </Link>
      </div>

      {error && (
        <div className="p-4 bg-red-50 text-red-700 text-sm rounded-md border border-red-200">
          {error}
        </div>
      )}

      <article className="space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs text-gray-500">
            <span>
              {new Date(post.publishedAt).toLocaleDateString(isVi ? 'vi-VN' : 'en-US', { dateStyle: 'long' })}
            </span>
            <span>•</span>
            <span className="bg-primary/10 text-primary px-2 py-0.5 rounded font-medium">
              {post.audiences[0]?.tierName || (isVi ? 'Dành cho hội viên' : 'Member Access')}
            </span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight">{post.title}</h1>
        </div>

        <div className="prose dark:prose-invert max-w-none text-base leading-relaxed">
          {post.bodyFormat === 'SANITIZED_HTML' ? (
            <div dangerouslySetInnerHTML={{ __html: post.body }} />
          ) : (
            <p className="whitespace-pre-wrap">{post.body}</p>
          )}
        </div>

        <div className="flex items-center gap-2 border-y py-3 text-xs">
          <button
            onClick={() => handleToggleReaction(post.myReaction, 'LIKE')}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-full border transition-colors ${
              post.myReaction === 'LIKE' ? 'bg-blue-50 border-blue-300 text-blue-700 font-semibold' : 'hover:bg-gray-50'
            }`}
          >
            👍 <span>{isVi ? 'Thích' : 'Like'}</span>
          </button>
          <button
            onClick={() => handleToggleReaction(post.myReaction, 'LOVE')}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-full border transition-colors ${
              post.myReaction === 'LOVE' ? 'bg-red-50 border-red-300 text-red-700 font-semibold' : 'hover:bg-gray-50'
            }`}
          >
            ❤️ <span>{isVi ? 'Yêu thích' : 'Love'}</span>
          </button>
          <button
            onClick={() => handleToggleReaction(post.myReaction, 'CELEBRATE')}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-full border transition-colors ${
              post.myReaction === 'CELEBRATE' ? 'bg-amber-50 border-amber-300 text-amber-700 font-semibold' : 'hover:bg-gray-50'
            }`}
          >
            🎉 <span>{isVi ? 'Chúc mừng' : 'Celebrate'}</span>
          </button>
          <span className="text-gray-500 ml-3">
            {isVi ? `${post.reactionCount} lượt tương tác` : `${post.reactionCount} total reactions`}
          </span>
        </div>
      </article>

      <section className="space-y-6 pt-4">
        <h2 className="text-xl font-bold">
          {isVi ? `Bình luận (${comments.length})` : `Comments (${comments.length})`}
        </h2>

        <form onSubmit={(e) => handlePostComment(e, null)} className="space-y-3">
          <textarea
            rows={3}
            required
            value={commentBody}
            onChange={(e) => setCommentBody(e.target.value)}
            placeholder={isVi ? 'Viết bình luận hoặc đặt câu hỏi...' : 'Add a friendly comment or question...'}
            className="w-full border rounded-lg p-3 text-sm bg-background"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submittingComment}
              className="px-4 py-1.5 text-xs font-medium text-white bg-primary rounded-md hover:bg-primary/90 disabled:opacity-50"
            >
              {submittingComment
                ? isVi ? 'Đang đăng...' : 'Posting...'
                : isVi ? 'Đăng bình luận' : 'Post Comment'}
            </button>
          </div>
        </form>

        <div className="space-y-4 divide-y">
          {comments.map((c) => (
            <div key={c.id} className="pt-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{c.authorName}</span>
                  {c.isStaff && (
                    <span className="bg-blue-100 text-blue-800 text-[10px] px-1.5 py-0.2 rounded font-medium">
                      {isVi ? 'Đội ngũ Studio' : 'Studio Team'}
                    </span>
                  )}
                </div>
                <span className="text-gray-400">
                  {new Date(c.createdAt).toLocaleDateString(isVi ? 'vi-VN' : 'en-US')}
                </span>
              </div>

              <p className="text-sm text-gray-800 dark:text-gray-200">{c.body}</p>

              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setReplyingToId(replyingToId === c.id ? null : c.id)}
                  className="inline-flex items-center min-h-[44px] px-2 py-1 text-gray-500 hover:text-gray-800 font-medium"
                >
                  {isVi ? 'Trả lời' : 'Reply'}
                </button>
              </div>

              {replyingToId === c.id && (
                <form onSubmit={(e) => handlePostComment(e, c.id)} className="pl-4 border-l-2 border-gray-200 space-y-2 mt-2">
                  <textarea
                    rows={2}
                    required
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    placeholder={isVi ? `Trả lời ${c.authorName}...` : `Reply to ${c.authorName}...`}
                    className="w-full border rounded p-2 text-xs bg-background"
                  />
                  <div className="flex gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => setReplyingToId(null)}
                      className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 text-xs border rounded-lg hover:bg-gray-50"
                    >
                      {isVi ? 'Hủy' : 'Cancel'}
                    </button>
                    <button
                      type="submit"
                      disabled={submittingComment}
                      className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 text-xs font-medium text-white bg-primary rounded-lg disabled:opacity-50"
                    >
                      {isVi ? 'Trả lời' : 'Reply'}
                    </button>
                  </div>
                </form>
              )}

              {c.replies && c.replies.length > 0 && (
                <div className="pl-6 border-l-2 border-gray-100 space-y-3 mt-3">
                  {c.replies.map((reply) => (
                    <div key={reply.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold">{reply.authorName}</span>
                          {reply.isStaff && (
                            <span className="bg-blue-100 text-blue-800 text-[10px] px-1.5 py-0.2 rounded font-medium">
                              {isVi ? 'Đội ngũ Studio' : 'Studio Team'}
                            </span>
                          )}
                        </div>
                        <span className="text-gray-400">
                          {new Date(reply.createdAt).toLocaleDateString(isVi ? 'vi-VN' : 'en-US')}
                        </span>
                      </div>
                      <p className="text-xs text-gray-700 dark:text-gray-300">{reply.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
