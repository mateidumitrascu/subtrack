import { Router } from 'express'
import type { CatalogService } from '@subtrack/shared/catalog'
import { CATEGORIES, type CategoryId } from '@subtrack/shared/types'
import { publicClient } from '../supabase.ts'

/**
 * Public service catalog (known services and their default / student / cheaper /
 * annual plans). Readable without signing in.
 */
export const catalogRouter = Router()

const COLUMNS = 'id, name, category, color, overlap, popular_rank, defaults, student, cheaper, annual'

// GET /api/catalog?category=video&popular=true&search=netf  ->  { services, popularIds }
catalogRouter.get('/', async (req, res) => {
  const { category, popular, search } = req.query

  if (typeof category === 'string' && category.length > 0) {
    if (!CATEGORIES.includes(category as CategoryId)) {
      return res.status(400).json({ error: `invalid category (expected one of: ${CATEGORIES.join(', ')})` })
    }
  }

  let query = publicClient.from('catalog_services').select(COLUMNS)

  if (typeof category === 'string' && category.length > 0) {
    query = query.eq('category', category)
  }
  if (popular === 'true') {
    query = query.not('popular_rank', 'is', null).order('popular_rank', { ascending: true })
  } else {
    query = query.order('popular_rank', { ascending: true, nullsFirst: false }).order('name', { ascending: true })
  }

  const { data, error } = await query
  if (error) throw error

  let rows = data ?? []
  if (typeof search === 'string' && search.trim().length > 0) {
    const q = search.trim().toLowerCase()
    rows = rows.filter(
      (r) => r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q),
    )
  }

  const popularIds = rows
    .filter((r) => r.popular_rank !== null)
    .sort((a, b) => a.popular_rank - b.popular_rank)
    .map((r) => r.id as string)

  res.json({
    services: rows.map(toApi),
    popularIds,
  })
})

// GET /api/catalog/:id  ->  CatalogService
catalogRouter.get('/:id', async (req, res) => {
  const id = req.params.id.trim().toLowerCase()
  if (!/^[a-z0-9-]+$/.test(id)) {
    return res.status(400).json({ error: 'invalid service id' })
  }

  const { data, error } = await publicClient
    .from('catalog_services')
    .select(COLUMNS)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!data) return res.status(404).json({ error: 'service not found' })

  res.json(toApi(data))
})

/** Database view row -> CatalogService shape from @subtrack/shared/catalog. */
function toApi(row: any): CatalogService {
  const service: CatalogService = {
    id: row.id,
    name: row.name,
    category: row.category,
    defaults: row.defaults,
  }
  if (row.color) service.color = row.color
  if (row.overlap) service.overlap = row.overlap
  if (row.annual) service.annual = row.annual
  if (row.student) service.student = row.student
  if (row.cheaper) service.cheaper = row.cheaper
  return service
}
