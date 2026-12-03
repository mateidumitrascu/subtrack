import { Router } from 'express'
import type { SupabaseClient } from '@supabase/supabase-js'
import { priceChanges, totals } from '@subtrack/shared/analytics'
import { addCycle, CHARGES_PER_YEAR, daysBetween, fromISO, toISO } from '@subtrack/shared/dates'
import { convert } from '@subtrack/shared/money'
import {
  chargeDates,
  chargesBetween,
  currentTerms,
  effectiveStatus,
  monthlyIn,
  priceAt,
  segmentAt,
} from '@subtrack/shared/schedule'
import type { CategoryId, Status, Subscription } from '@subtrack/shared/types'
import { requireUser } from '../auth.ts'
import { badRequest, notFound, throwDbError } from '../lib/httpErrors.ts'
import { loadBillingContext, resolveToday } from '../lib/profileContext.ts'
import {
  CATEGORIES,
  mergeUpdateInput,
  parseCreateInput,
  parseImportInput,
  parseIsoDate,
  parseOptionalNumberQuery,
  parseOptionalToday,
  parsePricePointInput,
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

const round2 = (n: number) => Math.round(n * 100) / 100
const round4 = (n: number) => Math.round(n * 10000) / 10000
const addCalendarDays = (d: Date, days: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)

function parseBoundedInt(raw: unknown, fallback: number, min: number, max: number, label: string): number {
  if (raw === undefined || raw === '') return fallback
  if (typeof raw !== 'string') throw badRequest(`invalid ${label}`)
  const n = Number(raw)
  if (!Number.isInteger(n) || n < min || n > max) {
    throw badRequest(`${label} must be an integer between ${min} and ${max}`)
  }
  return n
}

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

// GET /api/subscriptions/upcoming?days=30&today=2026-12-03
subscriptionsRouter.get('/upcoming', async (req, res) => {
  const days = parseBoundedInt(req.query.days, 30, 1, 730, 'days')
  const explicitToday = parseOptionalToday(req.query.today)

  const [subs, ctx] = await Promise.all([
    listUserSubscriptions(req.db!),
    loadBillingContext(req.db!),
  ])
  const todayIso = resolveToday(explicitToday, ctx.timezone)
  const todayDate = fromISO(todayIso)
  const untilDate = addCalendarDays(todayDate, days)

  const billable = subs.filter((s) => {
    const st = effectiveStatus(s, todayDate)
    return st === 'active' || st === 'trial'
  })

  const rawCharges = chargesBetween(billable, todayDate, untilDate, ctx.baseCurrency, ctx.rates)
  const charges = rawCharges.map((c) => {
    const dateIso = toISO(c.date)
    return {
      date: dateIso,
      daysUntil: daysBetween(todayDate, c.date),
      amount: round2(c.amount),
      currency: c.sub.currency,
      baseAmount: round2(c.base),
      baseCurrency: ctx.baseCurrency,
      isTrialConversion: c.sub.status === 'trial' && c.sub.trialEndsAt === dateIso,
      subscription: {
        id: c.sub.id,
        name: c.sub.name,
        serviceId: c.sub.serviceId,
        plan: c.sub.plan,
        category: c.sub.category,
        status: effectiveStatus(c.sub, todayDate),
      },
    }
  })

  res.json({
    charges,
    summary: {
      from: todayIso,
      to: toISO(untilDate),
      windowDays: days,
      count: charges.length,
      totalBase: round2(charges.reduce((sum, c) => sum + c.baseAmount, 0)),
      baseCurrency: ctx.baseCurrency,
    },
  })
})

// GET /api/subscriptions/charges?from=2026-12-01&to=2026-12-31&today=2026-12-03
subscriptionsRouter.get('/charges', async (req, res) => {
  const fromIso = parseIsoDate(req.query.from, 'from')
  const toIso = parseIsoDate(req.query.to, 'to')
  if (toIso < fromIso) {
    throw badRequest('to date must be on or after from date')
  }
  const fromDate = fromISO(fromIso)
  const toDate = fromISO(toIso)
  if (daysBetween(fromDate, toDate) > 1850) {
    throw badRequest('charge window cannot exceed 5 years')
  }

  const explicitToday = parseOptionalToday(req.query.today)
  const [subs, ctx] = await Promise.all([
    listUserSubscriptions(req.db!),
    loadBillingContext(req.db!),
  ])
  const todayDate = fromISO(resolveToday(explicitToday, ctx.timezone))

  const rawCharges = chargesBetween(subs, fromDate, toDate, ctx.baseCurrency, ctx.rates)
  let paidBase = 0
  let scheduledBase = 0

  const charges = rawCharges.map((c) => {
    const paid = c.date <= todayDate
    if (paid) paidBase += c.base
    else scheduledBase += c.base
    return {
      date: toISO(c.date),
      amount: round2(c.amount),
      currency: c.sub.currency,
      baseAmount: round2(c.base),
      baseCurrency: ctx.baseCurrency,
      state: paid ? 'paid' : 'scheduled',
      subscription: {
        id: c.sub.id,
        name: c.sub.name,
        serviceId: c.sub.serviceId,
        plan: c.sub.plan,
        category: c.sub.category,
      },
    }
  })

  res.json({
    charges,
    summary: {
      from: fromIso,
      to: toIso,
      count: charges.length,
      totalBase: round2(paidBase + scheduledBase),
      paidBase: round2(paidBase),
      scheduledBase: round2(scheduledBase),
      baseCurrency: ctx.baseCurrency,
    },
  })
})

// GET /api/subscriptions/price-changes?today=2026-12-03
subscriptionsRouter.get('/price-changes', async (req, res) => {
  const explicitToday = parseOptionalToday(req.query.today)
  const [subs, ctx] = await Promise.all([
    listUserSubscriptions(req.db!),
    loadBillingContext(req.db!),
  ])
  const todayDate = fromISO(resolveToday(explicitToday, ctx.timezone))
  const yearAgo = addCycle(todayDate, 'yearly', -1)

  const allChanges = priceChanges(subs, ctx.baseCurrency, ctx.rates)
  const recentIncreases = allChanges.filter((c) => c.pct > 0 && c.date >= yearAgo)
  const annualImpact = recentIncreases.reduce((sum, c) => sum + c.yearlyImpact, 0)
  const avgPct =
    recentIncreases.length > 0
      ? recentIncreases.reduce((sum, c) => sum + c.pct, 0) / recentIncreases.length
      : 0

  res.json({
    changes: allChanges.map((c) => ({
      date: toISO(c.date),
      from: c.from,
      to: c.to,
      delta: round2(c.to - c.from),
      pct: round4(c.pct),
      cycle: c.cycle,
      currency: c.sub.currency,
      yearlyImpact: round2(c.yearlyImpact),
      baseCurrency: ctx.baseCurrency,
      upcoming: c.date > todayDate,
      subscription: {
        id: c.sub.id,
        name: c.sub.name,
        serviceId: c.sub.serviceId,
        plan: c.sub.plan,
        category: c.sub.category,
      },
    })),
    summary: {
      recentIncreasesCount: recentIncreases.length,
      annualImpactBase: round2(annualImpact),
      averageIncreasePct: round4(avgPct),
      baseCurrency: ctx.baseCurrency,
    },
  })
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

// GET /api/subscriptions/:id/price-history?today=2026-12-03
subscriptionsRouter.get('/:id/price-history', async (req, res) => {
  const id = parseUuid(req.params.id)
  const explicitToday = parseOptionalToday(req.query.today)
  const [sub, ctx] = await Promise.all([
    getUserSubscription(req.db!, id),
    loadBillingContext(req.db!),
  ])
  const todayDate = fromISO(resolveToday(explicitToday, ctx.timezone))
  const terms = currentTerms(sub, todayDate)

  const changes = []
  for (let i = 1; i < sub.priceHistory.length; i++) {
    const prev = sub.priceHistory[i - 1]
    const cur = sub.priceHistory[i]
    if (cur.amount === prev.amount || prev.amount <= 0) continue

    const dateObj = fromISO(cur.date)
    const cycle = segmentAt(sub, dateObj).cycle
    const delta = cur.amount - prev.amount
    changes.push({
      date: cur.date,
      from: prev.amount,
      to: cur.amount,
      delta: round2(delta),
      pct: round4(delta / prev.amount),
      cycle,
      yearlyImpact: round2(
        convert(delta * CHARGES_PER_YEAR[cycle], sub.currency, ctx.baseCurrency, ctx.rates),
      ),
      baseCurrency: ctx.baseCurrency,
      isPlanChange: cur.kind === 'plan',
      upcoming: dateObj > todayDate,
    })
  }

  res.json({
    subscriptionId: sub.id,
    name: sub.name,
    currency: sub.currency,
    initialPrice: sub.priceHistory[0]?.amount ?? terms.price,
    currentPrice: terms.price,
    points: sub.priceHistory,
    changes,
  })
})

// POST /api/subscriptions/:id/price-history  ->  Subscription
// Records an effective-dated price point (including scheduled future price hikes).
subscriptionsRouter.post('/:id/price-history', async (req, res) => {
  const id = parseUuid(req.params.id)
  const [, ctx] = await Promise.all([
    getUserSubscription(req.db!, id),
    loadBillingContext(req.db!),
  ])
  const defaultDate = resolveToday(undefined, ctx.timezone)
  const { amount, effectiveDate, isPlanChange } = parsePricePointInput(req.body, defaultDate)

  // Upsert first so the subscription never transiently drops to zero price points.
  const upsertRes = await req.db!.from('price_points').upsert(
    {
      subscription_id: id,
      effective_date: effectiveDate,
      amount,
      is_plan_change: isPlanChange,
    },
    { onConflict: 'subscription_id,effective_date' },
  )
  if (upsertRes.error) throwDbError(upsertRes.error)

  const cleanupRes = await req.db!
    .from('price_points')
    .delete()
    .eq('subscription_id', id)
    .gt('effective_date', effectiveDate)
  if (cleanupRes.error) throwDbError(cleanupRes.error)

  const updated = await getUserSubscription(req.db!, id)
  res.status(201).json(updated)
})

// GET /api/subscriptions/:id/payments?today=2026-12-03&upcomingLimit=6&pastLimit=12
subscriptionsRouter.get('/:id/payments', async (req, res) => {
  const id = parseUuid(req.params.id)
  const explicitToday = parseOptionalToday(req.query.today)
  const upcomingLimit = parseBoundedInt(req.query.upcomingLimit, 6, 1, 50, 'upcomingLimit')
  const pastLimit = parseBoundedInt(req.query.pastLimit, 12, 1, 100, 'pastLimit')

  const [sub, ctx] = await Promise.all([
    getUserSubscription(req.db!, id),
    loadBillingContext(req.db!),
  ])
  const todayDate = fromISO(resolveToday(explicitToday, ctx.timezone))
  const status = effectiveStatus(sub, todayDate)
  const terms = currentTerms(sub, todayDate)
  const monthlyBase =
    status === 'active' || status === 'trial'
      ? monthlyIn(terms.price, terms.cycle, sub.currency, ctx.baseCurrency, ctx.rates)
      : 0

  const yesterday = addCalendarDays(todayDate, -1)
  const pastDates = chargeDates(sub, addCycle(todayDate, 'yearly', -10), yesterday)
  const futureDates =
    status === 'cancelled' || status === 'paused'
      ? []
      : chargeDates(sub, todayDate, addCycle(todayDate, 'yearly', 2))

  const toPayment = (d: Date) => {
    const amount = round2(priceAt(sub, d))
    return {
      date: toISO(d),
      amount,
      currency: sub.currency,
      baseAmount: round2(convert(amount, sub.currency, ctx.baseCurrency, ctx.rates)),
      baseCurrency: ctx.baseCurrency,
    }
  }

  let totalPaid = 0
  let totalPaidBase = 0
  for (const d of pastDates) {
    const amt = priceAt(sub, d)
    totalPaid += amt
    totalPaidBase += convert(amt, sub.currency, ctx.baseCurrency, ctx.rates)
  }

  res.json({
    subscriptionId: sub.id,
    status,
    currency: sub.currency,
    baseCurrency: ctx.baseCurrency,
    monthlyEquivalentBase: round2(monthlyBase),
    yearlyEquivalentBase: round2(monthlyBase * 12),
    totalPaid: round2(totalPaid),
    totalPaidBase: round2(totalPaidBase),
    pastCount: pastDates.length,
    upcoming: futureDates.slice(0, upcomingLimit).map(toPayment),
    past: pastDates.slice(-pastLimit).reverse().map(toPayment),
  })
})
