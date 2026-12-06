import Link from 'next/link'
import Image from 'next/image'

interface BlogHeroProps {
  post: {
    id: string
    title: string
    slug: string
    featuredImage?: string | null
    coverImage?: string | null
    publishedAt: Date | string | null
    readingTimeMinutes: number
    category?: {
      name: string
      slug: string
    } | null
  }
}

export function BlogHero({ post }: BlogHeroProps) {
  const imageUrl = post.featuredImage || post.coverImage
  const formattedDate = post.publishedAt
    ? new Date(post.publishedAt).toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : ''

  return (
    <Link
      href={`/blog/${post.slug}`}
      className="group block relative w-full rounded-[24px] md:rounded-[32px] overflow-hidden bg-gray-900 shadow-lg hover:shadow-xl transition-all duration-300 aspect-[16/10] md:aspect-[21/9] min-h-[320px] md:min-h-[420px]"
    >
      {/* Background Image */}
      {imageUrl ? (
        <Image
          src={imageUrl}
          alt={post.title}
          fill
          priority
          sizes="(max-width: 1200px) 100vw, 1200px"
          className="object-cover object-center group-hover:scale-[1.02] transition-transform duration-500 ease-out"
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-emerald-900 to-gray-900" />
      )}

      {/* Gradient Overlay */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/10 transition-opacity" />

      {/* Content */}
      <div className="absolute inset-0 p-6 md:p-10 flex flex-col justify-end">
        <div className="max-w-3xl space-y-3">
          {post.category && (
            <span className="inline-block px-3 py-1 rounded-md bg-white/95 text-emerald-900 text-xs font-semibold tracking-wide backdrop-blur-sm shadow-sm">
              {post.category.name}
            </span>
          )}

          <h2 className="text-xl sm:text-2xl md:text-3xl lg:text-4xl font-bold text-white tracking-tight leading-tight group-hover:text-emerald-200 transition-colors">
            {post.title}
          </h2>

          <div className="flex items-center gap-3 text-xs md:text-sm text-gray-300 font-medium pt-1">
            {formattedDate && <span>{formattedDate}</span>}
            {formattedDate && <span>•</span>}
            <span>{post.readingTimeMinutes} min read</span>
          </div>
        </div>

        {/* Carousel / Dots Accent in bottom right (reference fidelity) */}
        <div className="absolute bottom-6 right-8 hidden sm:flex items-center gap-1.5 opacity-75">
          <span className="w-6 h-1 rounded-full bg-white/80" />
          <span className="w-6 h-1 rounded-full bg-white/40" />
          <span className="w-6 h-1 rounded-full bg-white/40" />
        </div>
      </div>
    </Link>
  )
}
