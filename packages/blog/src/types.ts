import { z } from 'zod'

export const BlogPostStatusEnum = z.enum(['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'])
export type BlogPostStatus = z.infer<typeof BlogPostStatusEnum>

export const BlogAuditSourceEnum = z.enum(['ADMIN', 'API', 'AI', 'SYSTEM'])
export type BlogAuditSource = z.infer<typeof BlogAuditSourceEnum>

export const BlogApiKeyScopeEnum = z.enum([
  'blog:read',
  'blog:create',
  'blog:update',
  'blog:publish',
  'blog:delete',
])
export type BlogApiKeyScope = z.infer<typeof BlogApiKeyScopeEnum>

// Zod Schema for Structured Rich Text (TipTap ProseMirror JSON)
export const StructuredContentSchema = z.object({
  type: z.string().default('doc'),
  content: z.array(z.any()).optional().default([]),
})
export type StructuredContent = z.infer<typeof StructuredContentSchema>

// Zod Schema for BlogPost Translations (i18n)
export const BlogPostTranslationInputSchema = z.object({
  locale: z.string().min(2).max(10),
  title: z.string().min(1, 'Tiêu đề bản dịch không được để trống').max(300),
  excerpt: z.string().max(1000).optional().nullable(),
  content: z.union([z.string(), z.record(z.any()), z.array(z.any())]).optional().nullable(),
  contentHtml: z.string().optional().nullable(),
  seoTitle: z.string().max(200).optional().nullable(),
  seoDescription: z.string().max(500).optional().nullable(),
})
export type BlogPostTranslationInput = z.infer<typeof BlogPostTranslationInputSchema>

const urlOrPathSchema = z
  .string()
  .refine(
    (val) => !val || val.trim() === '' || val.startsWith('/') || /^https?:\/\//i.test(val),
    'Đường dẫn không hợp lệ (hỗ trợ URL https:// hoặc đường dẫn bắt đầu bằng /)'
  )
  .optional()
  .nullable()
  .or(z.literal(''))

// Create Blog Post Input Schema
export const CreateBlogPostSchema = z.object({
  title: z.string().min(1, 'Tiêu đề không được để trống').max(300, 'Tiêu đề tối đa 300 ký tự'),
  slug: z.string().optional(),
  excerpt: z.string().max(1000, 'Tóm tắt tối đa 1000 ký tự').optional().nullable(),
  content: z.union([z.string(), z.record(z.any()), z.array(z.any())]).optional().nullable(), // JSON or raw doc
  contentHtml: z.string().optional().nullable(),
  featuredImage: urlOrPathSchema,
  featuredImageAlt: z.string().max(300).optional().nullable(),
  featuredImageCaption: z.string().max(500).optional().nullable(),
  primaryCategoryId: z.string().min(1, 'Chuyên mục là bắt buộc'),
  tagIds: z.array(z.string()).optional().default([]),
  tagNames: z.array(z.string()).optional(), // for AI API that passes tag names
  isFeatured: z.boolean().optional().default(false),
  authorId: z.string().optional().nullable(),
  authorName: z.string().optional().nullable(),
  authorAvatar: z.string().optional().nullable(),
  seoTitle: z.string().max(200).optional().nullable(),
  seoDescription: z.string().max(500).optional().nullable(),
  canonicalUrl: urlOrPathSchema,
  ogTitle: z.string().max(200).optional().nullable(),
  ogDescription: z.string().max(500).optional().nullable(),
  ogImage: urlOrPathSchema,
  noIndex: z.boolean().optional().default(false),
  status: BlogPostStatusEnum.optional().default('DRAFT'),
  scheduledAt: z.string().datetime().optional().nullable().or(z.date().optional().nullable()),
  externalId: z.string().max(200).optional().nullable(),
  idempotencyKey: z.string().max(200).optional().nullable(),
  translations: z.array(BlogPostTranslationInputSchema).optional(),
})
export type CreateBlogPostInput = z.input<typeof CreateBlogPostSchema>

// Update Blog Post Input Schema
export const UpdateBlogPostSchema = CreateBlogPostSchema.partial()
export type UpdateBlogPostInput = z.input<typeof UpdateBlogPostSchema>

// Category Schemas
export const CreateBlogCategorySchema = z.object({
  name: z.string().min(1, 'Tên chuyên mục là bắt buộc').max(100),
  slug: z.string().optional(),
  description: z.string().max(500).optional().nullable(),
  sortOrder: z.number().int().optional().default(0),
  isActive: z.boolean().optional().default(true),
})
export type CreateBlogCategoryInput = z.infer<typeof CreateBlogCategorySchema>

export const UpdateBlogCategorySchema = CreateBlogCategorySchema.partial()
export type UpdateBlogCategoryInput = z.infer<typeof UpdateBlogCategorySchema>

// Tag Schemas
export const CreateBlogTagSchema = z.object({
  name: z.string().min(1, 'Tên thẻ là bắt buộc').max(50),
  slug: z.string().optional(),
})
export type CreateBlogTagInput = z.infer<typeof CreateBlogTagSchema>

// API Key Schemas
export const CreateApiKeySchema = z.object({
  name: z.string().min(1, 'Tên khóa là bắt buộc').max(100),
  scopes: z.array(BlogApiKeyScopeEnum).min(1, 'Cần ít nhất một quyền truy cập'),
})
export type CreateApiKeyInput = z.infer<typeof CreateApiKeySchema>

// Post Filter Criteria
export interface BlogPostFilter {
  status?: BlogPostStatus | undefined
  categorySlug?: string | undefined
  categoryId?: string | undefined
  tagSlug?: string | undefined
  search?: string | undefined
  isFeatured?: boolean | undefined
  page?: number | undefined
  limit?: number | undefined
  authorId?: string | undefined
  includeScheduledPast?: boolean | undefined // internal flag
  locale?: string | undefined // i18n filter / language selector
}

// Publish Validation Error Interface
export interface PublishValidationError {
  field: string
  message: string
}
