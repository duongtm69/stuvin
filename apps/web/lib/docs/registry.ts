import { GETTING_STARTED_DOCS } from './content-getting-started'
import { INTEGRATIONS_AND_DEV_DOCS } from './content-integrations-dev'
import { SELF_HOSTING_DOCS } from './content-self-hosting'
import type { DocGroupDefinition, DocLocale, DocPageDefinition } from './types'

export const DOC_GROUPS: DocGroupDefinition[] = [
  {
    id: 'getting-started',
    order: 1,
    titleVi: 'Bắt đầu',
    titleEn: 'Getting Started',
  },
  {
    id: 'self-hosting',
    order: 2,
    titleVi: 'Tự vận hành (Self-Hosting)',
    titleEn: 'Self-Hosting',
  },
  {
    id: 'integrations',
    order: 3,
    titleVi: 'Tích hợp & Cấu hình',
    titleEn: 'Integrations',
  },
  {
    id: 'developers',
    order: 4,
    titleVi: 'Lập trình viên & Đóng góp',
    titleEn: 'Developers & Contributing',
  },
]

export const ALL_DOCS: DocPageDefinition[] = [
  ...GETTING_STARTED_DOCS,
  ...SELF_HOSTING_DOCS,
  ...INTEGRATIONS_AND_DEV_DOCS,
]

const GROUP_ORDER = new Map(DOC_GROUPS.map((g) => [g.id, g.order]))

export const ORDERED_DOCS: DocPageDefinition[] = [...ALL_DOCS].sort((a, b) => {
  const groupDiff = (GROUP_ORDER.get(a.groupId) ?? 99) - (GROUP_ORDER.get(b.groupId) ?? 99)
  if (groupDiff !== 0) return groupDiff
  return a.order - b.order
})

export function normalizeDocSlug(slugSegments?: string[] | string): string {
  if (!slugSegments) return ''
  const raw = Array.isArray(slugSegments) ? slugSegments.join('/') : slugSegments
  return raw.trim().replace(/^\/+|\/+$/g, '').toLowerCase()
}

export function getDocBySlug(slugSegments?: string[] | string): DocPageDefinition | null {
  const normalized = normalizeDocSlug(slugSegments)
  return ORDERED_DOCS.find((doc) => doc.slug === normalized) ?? null
}

export function getGroupedDocs(): Array<{
  group: DocGroupDefinition
  docs: DocPageDefinition[]
}> {
  return [...DOC_GROUPS]
    .sort((a, b) => a.order - b.order)
    .map((group) => ({
      group,
      docs: ORDERED_DOCS.filter((doc) => doc.groupId === group.id),
    }))
}

export function getAdjacentDocs(slug: string): {
  prev: DocPageDefinition | null
  next: DocPageDefinition | null
} {
  const normalized = normalizeDocSlug(slug)
  const index = ORDERED_DOCS.findIndex((doc) => doc.slug === normalized)
  if (index === -1) return { prev: null, next: null }
  return {
    prev: index > 0 ? (ORDERED_DOCS[index - 1] ?? null) : null,
    next: index < ORDERED_DOCS.length - 1 ? (ORDERED_DOCS[index + 1] ?? null) : null,
  }
}

export interface DocSearchResult {
  slug: string
  groupTitle: string
  title: string
  description: string
  matchedHeading?: string
}

export function searchDocs(query: string, locale: DocLocale): DocSearchResult[] {
  const q = query.trim().toLowerCase()
  const groupTitleMap = new Map(
    DOC_GROUPS.map((g) => [g.id, locale === 'vi' ? g.titleVi : g.titleEn]),
  )

  if (!q) {
    return ORDERED_DOCS.slice(0, 8).map((doc) => {
      const content = locale === 'vi' ? doc.vi : doc.en
      return {
        slug: doc.slug,
        groupTitle: groupTitleMap.get(doc.groupId) ?? '',
        title: content.title,
        description: content.description,
      }
    })
  }

  const results: DocSearchResult[] = []

  for (const doc of ORDERED_DOCS) {
    const content = locale === 'vi' ? doc.vi : doc.en
    const inTitle = content.title.toLowerCase().includes(q) || content.sidebarTitle.toLowerCase().includes(q)
    const inDesc = content.description.toLowerCase().includes(q)
    const matchedSection = content.sections.find(
      (section) =>
        section.heading.toLowerCase().includes(q) ||
        section.blocks.some((block) => {
          if (block.type === 'paragraph') return block.text.toLowerCase().includes(q)
          if (block.type === 'callout')
            return block.title.toLowerCase().includes(q) || block.text.toLowerCase().includes(q)
          if (block.type === 'list') return block.items.some((item) => item.toLowerCase().includes(q))
          if (block.type === 'code') return block.code.toLowerCase().includes(q)
          if (block.type === 'table')
            return block.rows.some((row) => row.some((cell) => cell.toLowerCase().includes(q)))
          return false
        }),
    )

    if (inTitle || inDesc || matchedSection) {
      results.push({
        slug: doc.slug,
        groupTitle: groupTitleMap.get(doc.groupId) ?? '',
        title: content.title,
        description: content.description,
        ...(matchedSection ? { matchedHeading: matchedSection.heading } : {}),
      })
    }
  }

  return results
}
