import type { Server } from 'node:http'
import express from 'express'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { CATALOG, POPULAR_IDS, type CatalogService } from '@subtrack/shared/catalog'

// Mirror the `catalog_services` database view from @subtrack/shared/catalog
// so tests run fast and deterministically without requiring network / .env.
const VIEW_ROWS = CATALOG.map((s) => {
  const rank = POPULAR_IDS.indexOf(s.id)
  return {
    id: s.id,
    name: s.name,
    category: s.category,
    color: s.color ?? null,
    overlap: s.overlap ?? null,
    popular_rank: rank >= 0 ? rank + 1 : null,
    defaults: s.defaults,
    student: s.student ?? null,
    cheaper: s.cheaper ?? null,
    annual: s.annual ?? null,
  }
})

type ViewRow = (typeof VIEW_ROWS)[number]

function createCatalogQuery() {
  let rows: ViewRow[] = [...VIEW_ROWS]
  const sorters: Array<(a: ViewRow, b: ViewRow) => number> = []
  const builder = {
    select() {
      return builder
    },
    eq(col: keyof ViewRow, val: unknown) {
      rows = rows.filter((r) => r[col] === val)
      return builder
    },
    not(col: keyof ViewRow, op: string, val: unknown) {
      if (op === 'is' && val === null) {
        rows = rows.filter((r) => r[col] !== null)
      }
      return builder
    },
    order(col: keyof ViewRow, opts?: { ascending?: boolean; nullsFirst?: boolean }) {
      const asc = opts?.ascending ?? true
      sorters.push((a, b) => {
        const av = a[col]
        const bv = b[col]
        if (av === bv) return 0
        if (av === null) return 1
        if (bv === null) return -1
        return (av < bv ? -1 : 1) * (asc ? 1 : -1)
      })
      return builder
    },
    async maybeSingle() {
      return { data: rows[0] ?? null, error: null }
    },
    // Allow `await query` directly like PostgrestFilterBuilder
    then(resolve: (value: { data: ViewRow[]; error: null }) => void) {
      if (sorters.length > 0) {
        rows = [...rows].sort((a, b) => {
          for (const cmp of sorters) {
            const diff = cmp(a, b)
            if (diff !== 0) return diff
          }
          return 0
        })
      }
      resolve({ data: rows, error: null })
    },
  }
  return builder
}

vi.mock('../src/supabase.ts', () => ({
  publicClient: {
    from(table: string) {
      if (table !== 'catalog_services') throw new Error(`Unexpected table: ${table}`)
      return createCatalogQuery()
    },
  },
}))

const { catalogRouter } = await import('../src/routes/catalog.ts')

describe('Catalog API (/api/catalog)', () => {
  let server: Server
  let baseUrl = ''

  beforeAll(async () => {
    const app = express()
    app.use('/api/catalog', catalogRouter)
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address()
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`
        }
        resolve()
      })
    })
  })

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  it('GET /api/catalog returns all services and popularIds in rank order', async () => {
    const res = await fetch(`${baseUrl}/api/catalog`)
    expect(res.status).toBe(200)

    const body = (await res.json()) as { services: CatalogService[]; popularIds: string[] }
    expect(body.services).toHaveLength(CATALOG.length)
    expect(body.popularIds).toEqual(POPULAR_IDS)
    // Popular services appear first
    expect(body.services.slice(0, POPULAR_IDS.length).map((s) => s.id)).toEqual(POPULAR_IDS)
  })

  it('GET /api/catalog?category=music filters services by category', async () => {
    const res = await fetch(`${baseUrl}/api/catalog?category=music`)
    expect(res.status).toBe(200)

    const body = (await res.json()) as { services: CatalogService[] }
    expect(body.services.length).toBeGreaterThan(0)
    expect(body.services.every((s) => s.category === 'music')).toBe(true)
  })

  it('GET /api/catalog?category=invalid rejects unknown categories with 400', async () => {
    const res = await fetch(`${baseUrl}/api/catalog?category=unknown`)
    expect(res.status).toBe(400)

    const body = (await res.json()) as { error: string }
    expect(body.error).toContain('invalid category')
  })

  it('GET /api/catalog?popular=true returns only popular services', async () => {
    const res = await fetch(`${baseUrl}/api/catalog?popular=true`)
    expect(res.status).toBe(200)

    const body = (await res.json()) as { services: CatalogService[]; popularIds: string[] }
    expect(body.services.map((s) => s.id)).toEqual(POPULAR_IDS)
  })

  it('GET /api/catalog?search=spot matches by name or id (case-insensitive)', async () => {
    const res = await fetch(`${baseUrl}/api/catalog?search=SPOT`)
    expect(res.status).toBe(200)

    const body = (await res.json()) as { services: CatalogService[] }
    expect(body.services.map((s) => s.id)).toEqual(['spotify'])
  })

  it('GET /api/catalog/:id returns a single service with its plan offers', async () => {
    const res = await fetch(`${baseUrl}/api/catalog/notion`)
    expect(res.status).toBe(200)

    const service = (await res.json()) as CatalogService
    expect(service.id).toBe('notion')
    expect(service.name).toBe('Notion')
    expect(service.defaults).toEqual({ plan: 'Plus', price: 12, currency: 'USD', cycle: 'monthly' })
    expect(service.annual).toEqual({ price: 120, currency: 'USD' })
    expect(service.student).toBeDefined()
  })

  it('GET /api/catalog/:id returns 404 for an unknown service and 400 for invalid id syntax', async () => {
    const missing = await fetch(`${baseUrl}/api/catalog/nonexistent-service`)
    expect(missing.status).toBe(404)

    const invalid = await fetch(`${baseUrl}/api/catalog/bad$id!`)
    expect(invalid.status).toBe(400)
  })
})
