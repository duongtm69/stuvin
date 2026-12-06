import { sanitizeDisplayHtml } from '@stuvin/ui/html-sanitizer'

const ALLOWED_TAGS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'span', 'b', 'i', 'strong', 'em', 'strike', 's', 'u', 'sub', 'sup',
  'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'hr', 'br',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'img', 'a', 'div', 'iframe', 'figure', 'figcaption',
]

const ALLOWED_ATTRIBUTES = {
  a: ['href', 'name', 'target', 'rel', 'title', 'class'],
  img: ['src', 'alt', 'title', 'width', 'height', 'loading', 'class'],
  iframe: ['src', 'width', 'height', 'frameborder', 'allow', 'allowfullscreen', 'class'],
  table: ['class', 'border'],
  th: ['colspan', 'rowspan', 'scope', 'class'],
  td: ['colspan', 'rowspan', 'class'],
  div: ['class', 'data-type', 'data-callout-type'],
  p: ['class'],
  span: ['class'],
  code: ['class'],
  pre: ['class'],
  h2: ['id', 'class'],
  h3: ['id', 'class'],
  h4: ['id', 'class'],
}

const ALLOWED_IFRAME_HOSTNAMES = [
  'www.youtube.com',
  'youtube.com',
  'www.youtube-nocookie.com',
  'player.vimeo.com',
]

/** Old stored HTML must pass today's policy as well as newly edited content. */
export function renderBlogDisplayHtml(post: { content?: unknown; contentHtml?: string | null }): string {
  if (post.content && typeof post.content === 'object') {
    const rendered = renderStructuredDocToHtml(post.content)
    if (rendered.trim()) return rendered
  }
  return sanitizeRichHtml(post.contentHtml ?? '')
}

/**
 * Sanitizes arbitrary HTML using strict whitelist rules.
 * Strips script tags, unsafe protocols (javascript:), inline event handlers, and unauthorized iframes.
 */
export function sanitizeRichHtml(rawHtml: string): string {
  if (!rawHtml || typeof rawHtml !== 'string') return ''

  return sanitizeDisplayHtml(rawHtml, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTRIBUTES,
    allowedIframeHostnames: ALLOWED_IFRAME_HOSTNAMES,
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    exclusiveFilter: (frame) => {
      if (frame.tag === 'iframe') {
        try {
          const u = new URL(frame.attribs.src || '')
          return !ALLOWED_IFRAME_HOSTNAMES.includes(u.hostname)
        } catch {
          return true
        }
      }
      return false
    },
    transformTags: {
      a: (tagName, attribs) => {
        const href = attribs.href || ''
        const appDomain = (process.env.APP_DOMAIN || process.env.NEXT_PUBLIC_APP_DOMAIN || 'stuvin.com').toLowerCase()
        const isExternal =
          href.startsWith('http') &&
          !href.includes(appDomain) &&
          !href.includes('stuvin.com') &&
          !href.includes('localhost')
        return {
          tagName,
          attribs: {
            ...attribs,
            ...(isExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {}),
          },
        }
      },
    },
  })
}

/**
 * Converts TipTap / ProseMirror structured JSON document into sanitized HTML string.
 */
interface TipTapNode {
  type?: string
  text?: string
  marks?: Array<{ type?: string; attrs?: Record<string, unknown> }>
  attrs?: Record<string, unknown>
  content?: TipTapNode[]
}

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const attribute = (value: unknown, fallback = '') => escapeText(typeof value === 'string' ? value : fallback).replace(/"/g, '&quot;').replace(/'/g, '&#39;')
function plainStructuredText(root: TipTapNode): string {
  const pending = [root], seen = new Set<TipTapNode>(), text: string[] = []
  while (pending.length) {
    const node = pending.pop()!
    if (!node || typeof node !== 'object' || seen.has(node)) continue
    seen.add(node)
    if (typeof node.text === 'string') text.push(node.text)
    if (Array.isArray(node.content)) for (let index = node.content.length - 1; index >= 0; index--) pending.push(node.content[index]!)
  }
  return escapeText(text.join(' '))
}

export function renderStructuredDocToHtml(doc: unknown): string {
  if (!doc) return ''
  let parsedDoc: TipTapNode
  if (typeof doc === 'string') {
    try {
      parsedDoc = JSON.parse(doc)
    } catch {
      return sanitizeRichHtml(doc)
    }
  } else if (typeof doc === 'object') {
    parsedDoc = doc as TipTapNode
  } else {
    return ''
  }

  if (!parsedDoc || parsedDoc.type !== 'doc' || !Array.isArray(parsedDoc.content)) {
    return ''
  }

  let visited = 0
  function renderNode(node: TipTapNode | null | undefined, depth = 0): string {
    if (!node) return ''
    if (depth >= 128 || ++visited > 50000) return plainStructuredText(node)

    if (node.type === 'text') {
      let text = typeof node.text === 'string' ? node.text : ''
      // Escape HTML entities in raw text
      text = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

      if (Array.isArray(node.marks)) {
        for (const mark of node.marks) {
          if (!mark) continue
          if (mark.type === 'bold') text = `<strong>${text}</strong>`
          if (mark.type === 'italic') text = `<em>${text}</em>`
          if (mark.type === 'underline') text = `<u>${text}</u>`
          if (mark.type === 'strike') text = `<s>${text}</s>`
          if (mark.type === 'code') text = `<code>${text}</code>`
          if (mark.type === 'link') {
            const href = attribute(mark.attrs?.href, '#')
            text = `<a href="${href}">${text}</a>`
          }
        }
      }
      return text
    }

    const children = Array.isArray(node.content) ? node.content.map(child => renderNode(child, depth + 1)).join('') : ''

    switch (node.type) {
      case 'heading': {
        const candidate = node.attrs?.level
        const level = typeof candidate === 'number' && Number.isInteger(candidate) && candidate >= 1 && candidate <= 6
          ? candidate : typeof candidate === 'string' && /^[1-6]$/.test(candidate) ? Number(candidate) : 2
        return `<h${level}>${children}</h${level}>`
      }
      case 'paragraph':
        return `<p>${children}</p>`
      case 'bulletList':
        return `<ul>${children}</ul>`
      case 'orderedList':
        return `<ol>${children}</ol>`
      case 'listItem':
        return `<li>${children}</li>`
      case 'blockquote':
        return `<blockquote>${children}</blockquote>`
      case 'codeBlock':
        return `<pre><code>${children}</code></pre>`
      case 'horizontalRule':
        return `<hr />`
      case 'image': {
        const src = attribute(node.attrs?.src)
        const alt = attribute(node.attrs?.alt)
        const title = attribute(node.attrs?.title)
        return `<img src="${src}" alt="${alt}" title="${title}" />`
      }
      case 'table':
        return `<div class="blog-table-wrapper"><table>${children}</table></div>`
      case 'tableRow':
        return `<tr>${children}</tr>`
      case 'tableHeader':
        return `<th>${children}</th>`
      case 'tableCell':
        return `<td>${children}</td>`
      case 'callout': {
        const type = attribute(node.attrs?.type, 'info')
        return `<div class="blog-callout blog-callout-${type}" data-type="callout">${children}</div>`
      }
      case 'ctaButton': {
        const text = escapeText(typeof node.attrs?.text === 'string' ? node.attrs.text : 'Tìm hiểu thêm')
        const href = attribute(node.attrs?.href, '#')
        return `<div class="blog-cta-wrapper"><a href="${href}" class="blog-cta-button">${text}</a></div>`
      }
      default:
        return children
    }
  }

  const rawHtml = parsedDoc.content.map(node => renderNode(node)).join('')
  return sanitizeRichHtml(rawHtml)
}
