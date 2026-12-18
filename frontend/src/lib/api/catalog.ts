import type { CatalogService } from '@subtrack/shared/catalog'
import { apiRequest } from './client'

export interface CatalogResponse {
  services: CatalogService[]
  popularIds: string[]
}

export function fetchCatalog(signal?: AbortSignal) {
  return apiRequest<CatalogResponse>('/api/catalog', { authenticated: false, signal })
}
