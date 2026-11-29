import { Router } from 'express'
import type { SupabaseClient } from '@supabase/supabase-js'
import { totals } from '@subtrack/shared/analytics'
import { fromISO } from '@subtrack/shared/dates'
import { currentTerms, effectiveStatus, monthlyIn } from '@subtrack/shared/schedule'
import type { CategoryId, Status, Subscription } from '@subtrack/shared/types'
import { requireUser } from '../auth.ts'
import { badRequest, notFound, throwDbError } from '../lib/httpErrors.ts'
import { loadBillingContext, resolveToday } from '../lib/profileContext.ts'
import {
  CATEGORIES,
  mergeUpdateInput,
  parseCreateInput,
  parseImportInput,
  parseOptionalNumberQuery,
  parseOptionalToday,
  parseSnapshotInput,
  parseSwitchPlanInput,
  parseUuid,
  STATUSES,
} from '../lib/subscriptionValidation.ts'

/**
 * Subscription management routes for the signed-in user.
 *
 * Every request runs through `req.db` (created from the caller's Bearer JWT),
 * so Postgres row level security and SECURITY INVOKER RPCs isolate data per user.
 */
export const subscriptionsRouter = Router()
subscriptionsRouter.use(requireUser)

type SortKey = 'next' | 'cost' | 'name'
const SORT_KEYS: readonly SortKey[] = ['next', 'cost', 'name']

const normalizeText = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

async function listUserSubscriptions(db: SupabaseClient): Promise<Subscription[]> {
  const { data, error } = await db.rpc('get_subscriptions')
  if (error) throwDbError(error)
  return (data ?? []) as Subscription[]
}

async function getUserSubscription(db: SupabaseClient, id: string): Promise<Subscription> {
  const { data, error } = await db.rpc('get_subscription', { p_id: id })
  if (error) throwDbError(error)
  if (!data) throw notFound('subscription not found')
  return data as Subscription
}

function readExplicitToday(body: unknown, queryToday: unknown) {
  const fromBody =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>).today
      : undefined
  return parseOptionalToday(fromBody !== undefined ? fromBody : queryToday)
}

// GET /api/subscriptions?status=active&category=video&search=net&sort=cost&order=desc&today=2026-11-25
subscriptionsRouter.get('/', async (req, res) => {
  const { status, category, serviceId, search, q, minMonthly, maxMonthly, sort, order, today } = req.query

  if (typeof status === 'string' && status !== '' && status !== 'all') {
    if (!STATUSES.includes(status as Status)) {
      throw badRequest(`invalid status (expected one of: all, ${STATUSES.join(', ')})`)
    }
  }
  if (typeof category === 'string' && category !== '' && category !== 'all') {
    if (!CATEGORIES.includes(category as CategoryId)) {
      throw badRequest(`invalid category (expected one of: all, ${CATEGORIES.join(', ')})`)
    }
  }
  if (typeof sort === 'string' && sort !== '' && !SORT_KEYS.includes(sort as SortKey)) {
    throw badRequest(`invalid sort (expected one of: ${SORT_KEYS.join(', ')})`)
  }
  if (typeof order === 'string' && order !== '' && order !== 'asc' && order !== 'desc') {
    throw badRequest('invalid order (expected asc or desc)')
  }

  const minCost = parseOptionalNumberQuery(minMonthly, 'minMonthly')
  const maxCost = parseOptionalNumberQuery(maxMonthly, 'maxMonthly')
  if (minCost !== undefined && maxCost !== undefined && minCost > maxCost) {
    throw badRequest('minMonthly cannot be greater than maxMonthly')
  }

  const explicitToday = parseOptionalToday(today)
  const [subs, ctx] = await Promise.all([
    listUserSubscriptions(req.db!),
    loadBillingContext(req.db!),
  ])

  const todayDate = fromISO(resolveToday(explicitToday, ctx.timezone))
  const rawQuery = typeof search === 'string' ? search : typeof q === 'string' ? q : ''
  const needle = normalizeText(rawQuery.trim())

  let rows = subs.map((sub) => {
    const terms = currentTerms(sub, todayDate)
    const effStatus = effectiveStatus(sub, todayDate)
    const monthly =
      effStatus === 'active' || effStatus === 'trial'
        ? monthlyIn(terms.price, terms.cycle, sub.currency, ctx.baseCurrency, ctx.rates)
        : 0
    const next = effStatus === 'cancelled' || effStatus === 'paused' ? undefined : terms.next
    return { sub, status: effStatus, monthly, next }
  })

  if (typeof status === 'string' && status !== '' && status !== 'all') {
    rows = rows.filter((r) => r.status === status)
  }
  if (typeof category === 'string' && category !== '' && category !== 'all') {
    rows = rows.filter((r) => r.sub.category === category)
  }
  if (typeof serviceId === 'string' && serviceId.trim() !== '') {
    const target = serviceId.trim().toLowerCase()
    rows = rows.filter((r) => r.sub.serviceId?.toLowerCase() === target)
  }
  if (needle) {
    rows = rows.filter(
      (r) =>
        normalizeText(r.sub.name).includes(needle) ||
        normalizeText(r.sub.plan ?? '').includes(needle),
    )
  }
  if (minCost !== undefined) {
    rows = rows.filter((r) => r.monthly >= minCost)
  }
  if (maxCost !== undefined) {
    rows = rows.filter((r) => r.monthly <= maxCost)
  }

  if (typeof sort === 'string' && sort !== '') {
    const sortKey = sort as SortKey
    const defaultDir = sortKey === 'cost' ? -1 : 1
    const dir = order === 'asc' ? 1 : order === 'desc' ? -1 : defaultDir

    rows = [...rows].sort((a, b) => {
      if (sortKey === 'name') {
        return a.sub.name.localeCompare(b.sub.name) * dir
      }
      if (sortKey === 'cost') {
        const diff = (a.monthly - b.monthly) * dir
        return diff !== 0 ? diff : a.sub.name.localeCompare(b.sub.name)
      }
      const at = a.next?.getTime()
      const bt = b.next?.getTime()
      if (at === undefined && bt === undefined) return a.sub.name.localeCompare(b.sub.name)
      if (at === undefined) return 1
      if (bt === undefined) return -1
      return (at - bt) * dir || a.sub.name.localeCompare(b.sub.name)
    })
  }

  const subscriptions = rows.map((r) => r.sub)
  res.json({
    subscriptions,
    totals: totals(subscriptions, todayDate, ctx.baseCurrency, ctx.rates),
    baseCurrency: ctx.baseCurrency,
  })
})

// POST /api/subscriptions  ->  201 Subscription
subscriptionsRouter.post('/', async (req, res) => {
  const ctx = await loadBillingContext(req.db!)
  const { input, today } = parseCreateInput(req.body, ctx.defaultReminderDays)
  const effectiveToday = resolveToday(today, ctx.timezone)

  const { data, error } = await req.db!.rpc('create_subscription', {
    p_input: input,
    p_today: effectiveToday,
  })
  if (error) throwDbError(error)

  res.status(201).json(data)
})

// DELETE /api/subscriptions  ->  { cleared: true }
subscriptionsRouter.delete('/', async (req, res) => {
  const { error } = await req.db!.rpc('clear_my_data')
  if (error) throwDbError(error)

  res.json({ cleared: true })
})

// POST /api/subscriptions/restore  ->  Subscription (undo for delete, cancel, pause, switch-plan)
subscriptionsRouter.post('/restore', async (req, res) => {
  const snapshot = parseSnapshotInput(req.body)
  const { data, error } = await req.db!.rpc('restore_subscription', { p_snapshot: snapshot })
  if (error) throwDbError(error)

  res.json(data)
})

// POST /api/subscriptions/import  ->  201 { subscriptions, imported }
subscriptionsRouter.post('/import', async (req, res) => {
  const list = parseImportInput(req.body)
  const { data, error } = await req.db!.rpc('import_subscriptions', { p_subscriptions: list })
  if (error) throwDbError(error)

  const subscriptions = (data ?? []) as Subscription[]
  res.status(201).json({ subscriptions, imported: subscriptions.length })
})

// POST /api/subscriptions/demo  ->  { subscriptions }
subscriptionsRouter.post('/demo', async (req, res) => {
  const explicitToday = readExplicitToday(req.body, req.query.today)
  const ctx = await loadBillingContext(req.db!)
  const effectiveToday = resolveToday(explicitToday, ctx.timezone)

  const { data, error } = await req.db!.rpc('seed_demo_data', { p_today: effectiveToday })
  if (error) throwDbError(error)

  res.json({ subscriptions: (data ?? []) as Subscription[] })
})

// GET /api/subscriptions/:id  ->  Subscription
subscriptionsRouter.get('/:id', async (req, res) => {
  const id = parseUuid(req.params.id)
  const sub = await getUserSubscription(req.db!, id)
  res.json(sub)
})

// PATCH /api/subscriptions/:id  ->  Subscription (accepts full or partial fields)
subscriptionsRouter.patch('/:id', async (req, res) => {
  const id = parseUuid(req.params.id)
  const [existing, ctx] = await Promise.all([
    getUserSubscription(req.db!, id),
    loadBillingContext(req.db!),
  ])
  const fallbackToday = resolveToday(undefined, ctx.timezone)
  const { input, today } = mergeUpdateInput(existing, req.body, fallbackToday)

  const { data, error } = await req.db!.rpc('update_subscription', {
    p_id: id,
    p_input: input,
    p_today: today ?? fallbackToday,
  })
  if (error) throwDbError(error)

  res.json(data)
})

// PUT /api/subscriptions/:id  ->  Subscription (full replacement input)
subscriptionsRouter.put('/:id', async (req, res) => {
  const id = parseUuid(req.params.id)
  const ctx = await loadBillingContext(req.db!)
  const { input, today } = parseCreateInput(req.body, ctx.defaultReminderDays)
  const effectiveToday = resolveToday(today, ctx.timezone)

  const { data, error } = await req.db!.rpc('update_subscription', {
    p_id: id,
    p_input: input,
    p_today: effectiveToday,
  })
  if (error) throwDbError(error)

  res.json(data)
})

// DELETE /api/subscriptions/:id  ->  { deleted: Subscription } (snapshot for undo)
subscriptionsRouter.delete('/:id', async (req, res) => {
  const id = parseUuid(req.params.id)
  const { data, error } = await req.db!.rpc('delete_subscription', { p_id: id })
  if (error) throwDbError(error)

  res.json({ deleted: data })
})

// POST /api/subscriptions/:id/pause  ->  Subscription
subscriptionsRouter.post('/:id/pause', async (req, res) => {
  const id = parseUuid(req.params.id)
  const explicitToday = readExplicitToday(req.body, req.query.today)
  const ctx = await loadBillingContext(req.db!)

  const { data, error } = await req.db!.rpc('pause_subscription', {
    p_id: id,
    p_today: resolveToday(explicitToday, ctx.timezone),
  })
  if (error) throwDbError(error)

  res.json(data)
})

// POST /api/subscriptions/:id/resume  ->  Subscription
subscriptionsRouter.post('/:id/resume', async (req, res) => {
  const id = parseUuid(req.params.id)
  const explicitToday = readExplicitToday(req.body, req.query.today)
  const ctx = await loadBillingContext(req.db!)

  const { data, error } = await req.db!.rpc('resume_subscription', {
    p_id: id,
    p_today: resolveToday(explicitToday, ctx.timezone),
  })
  if (error) throwDbError(error)

  res.json(data)
})

// POST /api/subscriptions/:id/cancel  ->  Subscription
subscriptionsRouter.post('/:id/cancel', async (req, res) => {
  const id = parseUuid(req.params.id)
  const explicitToday = readExplicitToday(req.body, req.query.today)
  const ctx = await loadBillingContext(req.db!)

  const { data, error } = await req.db!.rpc('cancel_subscription', {
    p_id: id,
    p_today: resolveToday(explicitToday, ctx.timezone),
  })
  if (error) throwDbError(error)

  res.json(data)
})

// POST /api/subscriptions/:id/switch-plan  ->  Subscription
subscriptionsRouter.post('/:id/switch-plan', async (req, res) => {
  const id = parseUuid(req.params.id)
  const { plan, price, cycle, today } = parseSwitchPlanInput(req.body)
  const ctx = await loadBillingContext(req.db!)

  const { data, error } = await req.db!.rpc('switch_plan', {
    p_id: id,
    p_plan: plan,
    p_price: price,
    p_cycle: cycle,
    p_today: resolveToday(today, ctx.timezone),
  })
  if (error) throwDbError(error)

  res.json(data)
})
