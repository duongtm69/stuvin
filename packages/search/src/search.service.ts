import { SearchRepository } from './search.repository'
import type { UnifiedSearchResult, SearchOptions, SearchEntityType } from './search.types'

export class SearchService {
  private repo = new SearchRepository()

  /**
   * Performs unified multi-entity search strictly scoped to the requesting organization.
   */
  async search(
    organizationId: string,
    query: string,
    options: SearchOptions = {},
  ): Promise<UnifiedSearchResult[]> {
    const trimmed = query.trim()
    if (!trimmed) {
      return []
    }

    const limit = options.limit ?? 20
    const requestedTypes: SearchEntityType[] = options.types && options.types.length > 0
      ? options.types
      : ['customer', 'class', 'teacher', 'lead', 'invoice']

    const perTypeLimit = Math.max(3, Math.ceil(limit / requestedTypes.length))

    const promises: Promise<UnifiedSearchResult[]>[] = []

    if (requestedTypes.includes('customer')) {
      promises.push(this.repo.searchCustomers(organizationId, trimmed, perTypeLimit))
    }
    if (requestedTypes.includes('class')) {
      promises.push(this.repo.searchClasses(organizationId, trimmed, perTypeLimit))
    }
    if (requestedTypes.includes('teacher')) {
      promises.push(this.repo.searchTeachers(organizationId, trimmed, perTypeLimit))
    }
    if (requestedTypes.includes('lead')) {
      promises.push(this.repo.searchLeads(organizationId, trimmed, perTypeLimit))
    }
    if (requestedTypes.includes('invoice')) {
      promises.push(this.repo.searchInvoices(organizationId, trimmed, perTypeLimit))
    }

    const results = await Promise.all(promises)
    const flattened = results.flat()

    return flattened.slice(0, limit)
  }
}
