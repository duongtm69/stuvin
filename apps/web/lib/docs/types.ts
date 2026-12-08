/**
 * apps/web/lib/docs/types.ts
 *
 * Typed structured documentation schema for STUVIN Docs (docs.stuvin.com).
 * Zero raw HTML interpolation — all prose, code, tables, callouts, and cards
 * render safely via React components.
 */

export type DocLocale = 'vi' | 'en'

export type DocGroupId = 'getting-started' | 'self-hosting' | 'integrations' | 'developers'

export type DocBlock =
  | {
      type: 'paragraph'
      text: string
    }
  | {
      type: 'list'
      ordered?: boolean
      items: string[]
    }
  | {
      type: 'code'
      language: string
      title?: string
      code: string
    }
  | {
      type: 'callout'
      tone: 'info' | 'tip' | 'warning'
      title: string
      text: string
    }
  | {
      type: 'table'
      headers: string[]
      rows: string[][]
    }
  | {
      type: 'cards'
      items: Array<{
        title: string
        description: string
        href: string
        external?: boolean
      }>
    }

export interface DocSection {
  id: string
  heading: string
  blocks: DocBlock[]
}

export interface LocalizedDocContent {
  title: string
  sidebarTitle: string
  description: string
  badge?: string
  sections: DocSection[]
}

export interface DocPageDefinition {
  /** Empty string "" represents the Docs home page (/docs or docs.stuvin.com/). */
  slug: string
  groupId: DocGroupId
  order: number
  /** Repository-relative path used for the "Edit this page on GitHub" link. */
  githubEditPath: string
  vi: LocalizedDocContent
  en: LocalizedDocContent
}

export interface DocGroupDefinition {
  id: DocGroupId
  order: number
  titleVi: string
  titleEn: string
}
