export type SearchEntityType =
  | 'customer'
  | 'teacher'
  | 'class'
  | 'lead'
  | 'invoice'

export interface UnifiedSearchResult {
  id: string
  type: SearchEntityType
  title: string
  subtitle?: string | undefined
  meta?: Record<string, unknown> | undefined
  url: string
}

export interface SearchOptions {
  limit?: number | undefined
  types?: SearchEntityType[] | undefined
}
