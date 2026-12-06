import React from 'react'

export interface ParsedHeading {
  id: string
  text: string
  level: number
}

/**
 * Injects deterministic slug IDs into <h2> and <h3> tags in the HTML string,
 * and extracts the list of headings for Table of Contents.
 */
export function injectHeadingIds(html: string): { htmlWithIds: string; headings: ParsedHeading[] } {
  const headings: ParsedHeading[] = []
  const usedSlugs = new Set<string>()

  const htmlWithIds = html.replace(
    /<h([23])(\s+[^>]*)?>(.*?)<\/h\1>/gi,
    (match, levelStr, existingAttrs = '', innerContent) => {
      const level = parseInt(levelStr, 10)
      // Strip HTML tags from inner content for clean text
      const cleanText = innerContent.replace(/<[^>]*>/g, '').trim()
      if (!cleanText) return match

      // Create slug ID
      let slug = cleanText
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')

      if (!slug) slug = `section-${headings.length + 1}`

      // Deduplicate slug
      let uniqueSlug = slug
      let counter = 1
      while (usedSlugs.has(uniqueSlug)) {
        uniqueSlug = `${slug}-${counter++}`
      }
      usedSlugs.add(uniqueSlug)

      headings.push({
        id: uniqueSlug,
        text: cleanText,
        level,
      })

      // Check if existingAttrs already has an id
      if (/id=["'][^"']*["']/i.test(existingAttrs)) {
        return match
      }

      return `<h${level}${existingAttrs} id="${uniqueSlug}">${innerContent}</h${level}>`
    }
  )

  return { htmlWithIds, headings }
}

export function ArticleContentRenderer({ html }: { html: string }) {
  return (
    <div
      style={{
        fontFamily: 'var(--font-inter)',
        color: '#334155',
        fontSize: '17px',
        lineHeight: 1.8,
        overflowWrap: 'anywhere',
      }}
      className="stuvin-article-body max-w-none space-y-6"
    >
      <style>{`
        .stuvin-article-body h2 {
          font-family: var(--font-manrope);
          font-size: clamp(24px, 3vw, 32px);
          font-weight: 800;
          color: #0F172A;
          letter-spacing: -0.025em;
          line-height: 1.25;
          margin-top: 48px;
          margin-bottom: 20px;
          padding-top: 16px;
          border-top: 1px solid #F1F5F9;
        }
        .stuvin-article-body h3 {
          font-family: var(--font-manrope);
          font-size: clamp(20px, 2.5vw, 24px);
          font-weight: 800;
          color: #0F172A;
          letter-spacing: -0.02em;
          line-height: 1.3;
          margin-top: 36px;
          margin-bottom: 16px;
        }
        .stuvin-article-body h4 {
          font-family: var(--font-manrope);
          font-size: 18px;
          font-weight: 700;
          color: #1E293B;
          margin-top: 24px;
          margin-bottom: 12px;
        }
        .stuvin-article-body p {
          margin-top: 18px;
          margin-bottom: 18px;
          color: #334155;
          font-size: 17px;
          line-height: 1.8;
        }
        .stuvin-article-body a {
          color: #0D9488;
          font-weight: 600;
          text-decoration: underline;
          text-underline-offset: 3px;
          transition: color 0.15s ease;
        }
        .stuvin-article-body a:hover {
          color: #0F172A;
        }
        .stuvin-article-body strong {
          font-weight: 700;
          color: #0F172A;
        }
        .stuvin-article-body ul {
          list-style-type: disc;
          padding-left: 24px;
          margin-top: 18px;
          margin-bottom: 18px;
          space-y: 8px;
        }
        .stuvin-article-body ol {
          list-style-type: decimal;
          padding-left: 24px;
          margin-top: 18px;
          margin-bottom: 18px;
          space-y: 8px;
        }
        .stuvin-article-body li {
          margin-top: 6px;
          margin-bottom: 6px;
          color: #334155;
          line-height: 1.7;
        }
        .stuvin-article-body blockquote {
          border-left: 4px solid #2DD4BF;
          background-color: #F8FAFC;
          border-radius: 0 16px 16px 0;
          padding: 20px 24px;
          margin-top: 28px;
          margin-bottom: 28px;
          font-style: italic;
          color: #1E293B;
          font-size: 17px;
          line-height: 1.75;
        }
        .stuvin-article-body img {
          border-radius: 20px;
          border: 1px solid #E2E8F0;
          box-shadow: 0 4px 12px rgba(0,0,0,0.04);
          margin-top: 32px;
          margin-bottom: 32px;
          width: 100%;
          height: auto;
        }
        .stuvin-article-body table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 32px;
          margin-bottom: 32px;
          border-radius: 12px;
          overflow: hidden;
          border: 1px solid #E2E8F0;
        }
        .stuvin-article-body th {
          background-color: #F8FAFC;
          color: #0F172A;
          font-family: var(--font-manrope);
          font-weight: 700;
          font-size: 14px;
          text-align: left;
          padding: 14px 18px;
          border-bottom: 2px solid #E2E8F0;
        }
        .stuvin-article-body td {
          padding: 14px 18px;
          border-bottom: 1px solid #E2E8F0;
          font-size: 15px;
          color: #334155;
        }
        .stuvin-article-body hr {
          border: 0;
          border-top: 1px solid #E2E8F0;
          margin-top: 40px;
          margin-bottom: 40px;
        }
      `}</style>
      <div dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  )
}
