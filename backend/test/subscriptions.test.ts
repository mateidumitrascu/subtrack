import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import express, { type NextFunction, type Request, type Response } from 'express'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CATALOG } from '@subtrack/shared/catalog'
import { fromISO, toISO } from '@subtrack/shared/dates'
import { convert } from '@subtrack/shared/money'
import { currentTerms, nextCharge } from '@subtrack/shared/schedule'
import { createSeed, DEFAULT_SETTINGS } from '@subtrack/shared/seed'
import type { Cycle, ISODate, PricePoint, Subscription } from '@subtrack/shared/types'
import { HttpError } from '../src/lib/httpErrors.ts'
import type { SubscriptionWritePayload } from '../src/lib/subscriptionValidation.ts'

// In-memory simulation of the per-user RLS client and SQL subscription RPCs
// (20261116120400_subscription_api.sql) so the suite runs deterministically offline.
const USERS: Record<string, string> = {
  'token-alice': '11111111-0000-4000-8000-000000000001',
  'token-bob': '22222222-0000-4000-8000-000000000002',
}

const KNOWN_SERVICE_IDS = new Set(CATALOG.map((s) => s.id))

interface ProfileRow {
  base_currency: 'RON' | 'EUR' | 'USD'
  rate_eur: number
  rate_usd: number
  default_reminder_days: number
  timezone: string
}

const storeByUser = new Map<string, Subscription[]>()
const profileByUser = new Map<string, ProfileRow>()

function resetMockDb() {
  storeByUser.clear()
  profileByUser.clear()
  for (const userId of Object.values(USERS)) {
    storeByUser.set(userId, [])
    profileByUser.set(userId, {
      base_currency: 'RON',
      rate_eur: DEFAULT_SETTINGS.rates.EUR,
      rate_usd: DEFAULT_SETTINGS.rates.USD,
      default_reminder_days: 3,
      timezone: 'Europe/Bucharest',
    })
  }
}

function addDayIso(iso: ISODate, days: number): ISODate {
  const d = fromISO(iso)
  return toISO(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days))
}

function withPrice(history: PricePoint[], point: PricePoint): PricePoint[] {
  const kept = history.filter((p) => p.date < point.date)
  return [...kept, point].sort((a, b) => a.date.localeCompare(b.date))
}

function reschedule(sub: Subscription, start: ISODate, cycle: Cycle, todayIso: ISODate): Subscription {
  const tomorrow = addDayIso(todayIso, 1)
  const from = start < tomorrow ? start : tomorrow
  const kept = sub.schedule.filter((s) => s.from < from)
  return { ...sub, schedule: [...kept, { from, start, cycle }] }
}

function cleanSubscription(sub: Subscription): Subscription {
  const out: Subscription = {
    id: sub.id,
    name: sub.name.trim(),
    category: sub.category,
    currency: sub.currency,
    schedule: sub.schedule.map((s) => ({ ...s })),
    priceHistory: sub.priceHistory.map((p) => (p.kind ? { date: p.date, amount: p.amount, kind: p.kind } : { date: p.date, amount: p.amount })),
    status: sub.status,
    reminderDays: sub.reminderDays,
    usage: sub.usage,
    createdAt: sub.createdAt,
  }
  if (sub.serviceId && KNOWN_SERVICE_IDS.has(sub.serviceId)) out.serviceId = sub.serviceId
  if (sub.plan?.trim()) out.plan = sub.plan.trim()
  if (sub.trialEndsAt) out.trialEndsAt = sub.trialEndsAt
  if (sub.cancelledAt) out.cancelledAt = sub.cancelledAt
  if (sub.pauses && sub.pauses.length > 0) out.pauses = sub.pauses.map((p) => ({ ...p }))
  if (sub.paymentMethod?.trim()) out.paymentMethod = sub.paymentMethod.trim()
  if (sub.notes?.trim()) out.notes = sub.notes.trim()
  return out
}

function createMockUserClient(token: string) {
  const userId = USERS[token]

  return {
    auth: {
      async getClaims(t: string) {
        const uid = USERS[t]
        if (!uid) return { data: null, error: { message: 'invalid token' } }
        return { data: { claims: { sub: uid } }, error: null }
      },
    },
    from(table: string) {
      if (table === 'profiles') {
        return {
          select() {
            return {
              async maybeSingle() {
                return { data: profileByUser.get(userId) ?? null, error: null }
              },
            }
          },
        }
      }
      if (table === 'price_points') {
        return {
          async upsert(row: {
            subscription_id: string
            effective_date: ISODate
            amount: number
            is_plan_change: boolean
          }) {
            const subs = storeByUser.get(userId) ?? []
            const idx = subs.findIndex((s) => s.id === row.subscription_id)
            if (idx < 0) return { data: null, error: { code: '23503', message: 'subscription not found' } }
            const sub = subs[idx]
            const nextPts = sub.priceHistory.filter((p) => p.date !== row.effective_date)
            const pt: PricePoint = row.is_plan_change
              ? { date: row.effective_date, amount: row.amount, kind: 'plan' }
              : { date: row.effective_date, amount: row.amount }
            nextPts.push(pt)
            nextPts.sort((a, b) => a.date.localeCompare(b.date))
            subs[idx] = cleanSubscription({ ...sub, priceHistory: nextPts })
            return { data: null, error: null }
          },
          delete() {
            let subId = ''
            return {
              eq(_col: string, val: string) {
                subId = val
                return {
                  async gt(_dateCol: string, dateVal: ISODate) {
                    const subs = storeByUser.get(userId) ?? []
                    const idx = subs.findIndex((s) => s.id === subId)
                    if (idx >= 0) {
                      const kept = subs[idx].priceHistory.filter((p) => p.date <= dateVal)
                      if (kept.length === 0) {
                        return { error: { code: '23514', message: 'subscription must have at least one price point' } }
                      }
                      subs[idx] = cleanSubscription({ ...subs[idx], priceHistory: kept })
                    }
                    return { error: null }
                  },
                }
              },
            }
          },
        }
      }
      throw new Error(`Unexpected table: ${table}`)
    },
    async rpc(fn: string, args: Record<string, any> = {}) {
      const subs = storeByUser.get(userId) ?? []
      const profile = profileByUser.get(userId)!

      if (fn === 'get_subscriptions') {
        return { data: subs.map(cleanSubscription), error: null }
      }
      if (fn === 'get_subscription') {
        const found = subs.find((s) => s.id === args.p_id)
        return { data: found ? cleanSubscription(found) : null, error: null }
      }
      if (fn === 'create_subscription') {
        const input = args.p_input as SubscriptionWritePayload
        const todayIso: ISODate = args.p_today
        const created = cleanSubscription({
          id: randomUUID(),
          serviceId: input.serviceId,
          name: input.name,
          plan: input.plan,
          category: input.category ?? 'other',
          currency: input.currency,
          schedule: [{ from: input.nextDate, start: input.nextDate, cycle: input.cycle }],
          priceHistory: [{ date: todayIso, amount: input.price }],
          status: input.isTrial ? 'trial' : 'active',
          trialEndsAt: input.isTrial ? input.nextDate : undefined,
          reminderDays: input.reminderDays ?? profile.default_reminder_days,
          usage: input.usage ?? 'weekly',
          paymentMethod: input.paymentMethod,
          notes: input.notes,
          createdAt: todayIso,
        })
        subs.push(created)
        return { data: created, error: null }
      }
      if (fn === 'update_subscription') {
        const idx = subs.findIndex((s) => s.id === args.p_id)
        if (idx < 0) return { data: null, error: { code: 'P0002', message: 'subscription not found' } }
        const old = subs[idx]
        const input = args.p_input as SubscriptionWritePayload
        const todayIso: ISODate = args.p_today
        const todayDate = fromISO(todayIso)

        let next: Subscription = {
          ...old,
          serviceId: input.serviceId && KNOWN_SERVICE_IDS.has(input.serviceId) ? input.serviceId : undefined,
          name: input.name.trim(),
          plan: input.plan?.trim() || undefined,
          category: input.category ?? old.category,
          reminderDays: input.reminderDays ?? old.reminderDays,
          usage: input.usage ?? old.usage,
          paymentMethod: input.paymentMethod?.trim() || undefined,
          notes: input.notes?.trim() || undefined,
        }

        if (input.currency !== old.currency) {
          const rates = { EUR: profile.rate_eur, USD: profile.rate_usd }
          next.currency = input.currency
          next.priceHistory = old.priceHistory.map((p) => ({
            ...p,
            amount: Math.round(convert(p.amount, old.currency, input.currency, rates) * 100) / 100,
          }))
        }

        const terms = currentTerms(next, todayDate)
        const planChanged = (input.plan?.trim() || undefined) !== old.plan || input.cycle !== terms.cycle
        if (Math.abs(input.price - terms.price) > 0.001) {
          next.priceHistory = withPrice(next.priceHistory, {
            date: todayIso,
            amount: input.price,
            ...(planChanged ? { kind: 'plan' as const } : {}),
          })
        }

        const curNext = nextCharge(next, todayDate)
        if (!curNext || toISO(curNext) !== input.nextDate || input.cycle !== terms.cycle) {
          next = reschedule(next, input.nextDate, input.cycle, todayIso)
        }

        if (input.isTrial) {
          next.status = 'trial'
          next.trialEndsAt = input.nextDate
        } else if (old.status === 'trial') {
          next.status = 'active'
          next.trialEndsAt = undefined
        }

        const cleaned = cleanSubscription(next)
        subs[idx] = cleaned
        return { data: cleaned, error: null }
      }
      if (fn === 'delete_subscription') {
        const idx = subs.findIndex((s) => s.id === args.p_id)
        if (idx < 0) return { data: null, error: { code: 'P0002', message: 'subscription not found' } }
        const [removed] = subs.splice(idx, 1)
        return { data: cleanSubscription(removed), error: null }
      }
      if (fn === 'restore_subscription') {
        const snap = cleanSubscription(args.p_snapshot as Subscription)
        const idx = subs.findIndex((s) => s.id === snap.id)
        if (idx >= 0) subs[idx] = snap
        else subs.push(snap)
        return { data: snap, error: null }
      }
      if (fn === 'pause_subscription') {
        const idx = subs.findIndex((s) => s.id === args.p_id)
        if (idx < 0) return { data: null, error: { code: 'P0002', message: 'subscription not found' } }
        const sub = subs[idx]
        if (sub.status === 'paused' || sub.status === 'cancelled') {
          return {
            data: null,
            error: {
              code: '22023',
              message: `only active or trial subscriptions can be paused (status is ${sub.status})`,
            },
          }
        }
        const updated = cleanSubscription({
          ...sub,
          status: 'paused',
          pauses: [...(sub.pauses ?? []), { from: args.p_today }],
        })
        subs[idx] = updated
        return { data: updated, error: null }
      }
      if (fn === 'resume_subscription') {
        const idx = subs.findIndex((s) => s.id === args.p_id)
        if (idx < 0) return { data: null, error: { code: 'P0002', message: 'subscription not found' } }
        const sub = subs[idx]
        if (sub.status !== 'paused') {
          return {
            data: null,
            error: { code: '22023', message: `subscription is not paused (status is ${sub.status})` },
          }
        }
        const todayIso: ISODate = args.p_today
        const pauses = (sub.pauses ?? []).map((p) => (p.to ? p : { ...p, to: todayIso }))
        const status = sub.trialEndsAt && sub.trialEndsAt > todayIso ? 'trial' : 'active'
        const updated = cleanSubscription({ ...sub, status, pauses })
        subs[idx] = updated
        return { data: updated, error: null }
      }
      if (fn === 'cancel_subscription') {
        const idx = subs.findIndex((s) => s.id === args.p_id)
        if (idx < 0) return { data: null, error: { code: 'P0002', message: 'subscription not found' } }
        const updated = cleanSubscription({
          ...subs[idx],
          status: 'cancelled',
          cancelledAt: args.p_today,
        })
        subs[idx] = updated
        return { data: updated, error: null }
      }
      if (fn === 'switch_plan') {
        const idx = subs.findIndex((s) => s.id === args.p_id)
        if (idx < 0) return { data: null, error: { code: 'P0002', message: 'subscription not found' } }
        const sub = subs[idx]
        const todayIso: ISODate = args.p_today
        const terms = currentTerms(sub, fromISO(todayIso))
        const from = terms.next ? toISO(terms.next) : todayIso
        let updated: Subscription = {
          ...sub,
          plan: args.p_plan?.trim() || sub.plan,
          priceHistory: withPrice(sub.priceHistory, {
            date: from,
            amount: args.p_price,
            kind: 'plan',
          }),
        }
        if (args.p_cycle !== terms.cycle) {
          updated = reschedule(updated, from, args.p_cycle, todayIso)
        }
        const cleaned = cleanSubscription(updated)
        subs[idx] = cleaned
        return { data: cleaned, error: null }
      }
      if (fn === 'import_subscriptions') {
        const items = args.p_subscriptions as Subscription[]
        const created = items.map((item) => cleanSubscription({ ...item, id: randomUUID() }))
        subs.push(...created)
        return { data: created, error: null }
      }
      if (fn === 'seed_demo_data') {
        const seeded = createSeed(fromISO(args.p_today)).map((item) =>
          cleanSubscription({ ...item, id: randomUUID() }),
        )
        storeByUser.set(userId, seeded)
        return { data: seeded, error: null }
      }
      if (fn === 'clear_my_data') {
        storeByUser.set(userId, [])
        return { data: null, error: null }
      }
      throw new Error(`Unexpected RPC: ${fn}`)
    },
  }
}

vi.mock('../src/supabase.ts', () => ({
  userClient: (token: string) => createMockUserClient(token),
}))

const { subscriptionsRouter } = await import('../src/routes/subscriptions.ts')

describe('Subscriptions & Billing API (/api/subscriptions)', () => {
  let server: Server
  let baseUrl = ''

  const aliceHeaders = {
    Authorization: 'Bearer token-alice',
    'Content-Type': 'application/json',
  }
  const bobHeaders = {
    Authorization: 'Bearer token-bob',
    'Content-Type': 'application/json',
  }

  beforeAll(async () => {
    const app = express()
    app.use(express.json())
    app.use('/api/subscriptions', subscriptionsRouter)
    app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof HttpError) {
        return res.status(err.status).json({ error: err.message })
      }
      res.status(500).json({ error: 'internal server error' })
    })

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

  beforeEach(() => {
    resetMockDb()
  })

  it('rejects unauthenticated or invalid-token requests with 401', async () => {
    const noAuth = await fetch(`${baseUrl}/api/subscriptions`)
    expect(noAuth.status).toBe(401)

    const badAuth = await fetch(`${baseUrl}/api/subscriptions`, {
      headers: { Authorization: 'Bearer bad-token' },
    })
    expect(badAuth.status).toBe(401)
  })

  it('creates, fetches and isolates subscriptions per user, validating input strictly', async () => {
    const invalidDate = await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        name: 'Netflix',
        price: 10.99,
        currency: 'EUR',
        cycle: 'monthly',
        nextDate: '2026-02-30',
      }),
    })
    expect(invalidDate.status).toBe(400)

    const createdRes = await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        serviceId: 'netflix',
        name: '  Netflix  ',
        plan: 'Standard',
        price: 10.99,
        currency: 'EUR',
        cycle: 'monthly',
        nextDate: '2026-12-15',
        isTrial: false,
        category: 'video',
        paymentMethod: '   ',
        notes: 'Cont partajat cu Andrei.',
        today: '2026-11-25',
      }),
    })
    expect(createdRes.status).toBe(201)
    const created = (await createdRes.json()) as Subscription
    expect(created.name).toBe('Netflix')
    expect(created.paymentMethod).toBeUndefined()
    expect(created.notes).toBe('Cont partajat cu Andrei.')
    expect(created.schedule).toEqual([{ from: '2026-12-15', start: '2026-12-15', cycle: 'monthly' }])
    expect(created.priceHistory).toEqual([{ date: '2026-11-25', amount: 10.99 }])

    // Alice can fetch it; Bob cannot see or delete Alice's subscription (RLS isolation).
    const getAlice = await fetch(`${baseUrl}/api/subscriptions/${created.id}`, { headers: aliceHeaders })
    expect(getAlice.status).toBe(200)

    const getBob = await fetch(`${baseUrl}/api/subscriptions/${created.id}`, { headers: bobHeaders })
    expect(getBob.status).toBe(404)

    const delBob = await fetch(`${baseUrl}/api/subscriptions/${created.id}`, {
      method: 'DELETE',
      headers: bobHeaders,
    })
    expect(delBob.status).toBe(404)
  })

  it('filters by effective status (promoting expired trials), category, diacritic search and sorts by cost/next', async () => {
    // 1. Active EUR subscription
    await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        serviceId: 'netflix',
        name: 'Netflix',
        plan: 'Standard',
        price: 10,
        currency: 'EUR',
        cycle: 'monthly',
        nextDate: '2026-12-10',
        category: 'video',
        today: '2026-11-15',
      }),
    })
    // 2. Trial that expires on 2026-11-20 (becomes active on 2026-11-25)
    await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        name: 'Rețea Fitness Crăciun',
        plan: 'Abonament Full',
        price: 120,
        currency: 'RON',
        cycle: 'monthly',
        nextDate: '2026-11-20',
        isTrial: true,
        category: 'fitness',
        today: '2026-11-10',
      }),
    })
    // 3. Running trial ending 2026-12-05
    await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        serviceId: 'duolingo',
        name: 'Duolingo',
        plan: 'Super',
        price: 60,
        currency: 'EUR',
        cycle: 'yearly',
        nextDate: '2026-12-05',
        isTrial: true,
        category: 'education',
        today: '2026-11-20',
      }),
    })

    // On 2026-11-25, the 2026-11-20 trial has converted to active -> 2 active, 1 trial
    const activeRes = await fetch(`${baseUrl}/api/subscriptions?status=active&sort=cost&today=2026-11-25`, {
      headers: aliceHeaders,
    })
    expect(activeRes.status).toBe(200)
    const activeBody = (await activeRes.json()) as {
      subscriptions: Subscription[]
      totals: { active: number; trials: number; monthly: number }
    }
    expect(activeBody.subscriptions.map((s) => s.name)).toEqual(['Rețea Fitness Crăciun', 'Netflix'])
    expect(activeBody.totals.active).toBe(2)

    // Diacritic-insensitive search ("craciun" matches "Crăciun")
    const searchRes = await fetch(`${baseUrl}/api/subscriptions?search=craciun&today=2026-11-25`, {
      headers: aliceHeaders,
    })
    const searchBody = (await searchRes.json()) as { subscriptions: Subscription[] }
    expect(searchBody.subscriptions).toHaveLength(1)
    expect(searchBody.subscriptions[0].name).toBe('Rețea Fitness Crăciun')
  })

  it('supports partial PATCH without wiping optional fields, tracks provider vs plan price changes, and converts currency history', async () => {
    const createRes = await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        serviceId: 'netflix',
        name: 'Netflix',
        plan: 'Standard',
        price: 10,
        currency: 'EUR',
        cycle: 'monthly',
        nextDate: '2026-12-01',
        category: 'video',
        paymentMethod: 'Visa 4417',
        notes: 'Family TV',
        today: '2026-11-10',
      }),
    })
    const sub = (await createRes.json()) as Subscription

    // Partial PATCH: only price changes -> provider price increase, optional fields untouched
    const patchPrice = await fetch(`${baseUrl}/api/subscriptions/${sub.id}`, {
      method: 'PATCH',
      headers: aliceHeaders,
      body: JSON.stringify({ price: 12, today: '2026-11-20' }),
    })
    expect(patchPrice.status).toBe(200)
    const afterHike = (await patchPrice.json()) as Subscription
    expect(afterHike.plan).toBe('Standard')
    expect(afterHike.paymentMethod).toBe('Visa 4417')
    expect(afterHike.notes).toBe('Family TV')
    expect(afterHike.priceHistory).toEqual([
      { date: '2026-11-10', amount: 10 },
      { date: '2026-11-20', amount: 12 },
    ])

    // Plan + cycle change -> recorded with kind: 'plan' and new schedule segment
    const patchPlan = await fetch(`${baseUrl}/api/subscriptions/${sub.id}`, {
      method: 'PATCH',
      headers: aliceHeaders,
      body: JSON.stringify({
        plan: 'Premium Yearly',
        price: 120,
        cycle: 'yearly',
        nextDate: '2027-01-15',
        today: '2026-11-22',
      }),
    })
    const afterPlan = (await patchPlan.json()) as Subscription
    expect(afterPlan.priceHistory.at(-1)).toEqual({ date: '2026-11-22', amount: 120, kind: 'plan' })

    // Currency switch EUR -> RON converts historical points at profile rate (5.08)
    const patchCurrency = await fetch(`${baseUrl}/api/subscriptions/${sub.id}`, {
      method: 'PATCH',
      headers: aliceHeaders,
      body: JSON.stringify({ currency: 'RON', price: 609.6, today: '2026-11-22' }),
    })
    const afterCurrency = (await patchCurrency.json()) as Subscription
    expect(afterCurrency.currency).toBe('RON')
    expect(afterCurrency.priceHistory[0].amount).toBeCloseTo(50.8, 2)
    expect(afterCurrency.priceHistory[1].amount).toBeCloseTo(60.96, 2)
  })

  it('handles pause, resume, cancel, switch-plan, conflict 409s, and delete + undo restore', async () => {
    const createRes = await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        serviceId: 'spotify',
        name: 'Spotify',
        plan: 'Premium Individual',
        price: 25.99,
        currency: 'RON',
        cycle: 'monthly',
        nextDate: '2026-12-05',
        category: 'music',
        today: '2026-11-16',
      }),
    })
    const sub = (await createRes.json()) as Subscription

    // Pause
    const pause1 = await fetch(`${baseUrl}/api/subscriptions/${sub.id}/pause`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({ today: '2026-11-22' }),
    })
    expect(pause1.status).toBe(200)
    const paused = (await pause1.json()) as Subscription
    expect(paused.status).toBe('paused')
    expect(paused.pauses).toEqual([{ from: '2026-11-22' }])

    // Pausing again -> 409 Conflict
    const pause2 = await fetch(`${baseUrl}/api/subscriptions/${sub.id}/pause`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({ today: '2026-11-23' }),
    })
    expect(pause2.status).toBe(409)

    // Resume
    const resume1 = await fetch(`${baseUrl}/api/subscriptions/${sub.id}/resume`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({ today: '2026-11-25' }),
    })
    expect(resume1.status).toBe(200)
    const resumed = (await resume1.json()) as Subscription
    expect(resumed.status).toBe('active')
    expect(resumed.pauses).toEqual([{ from: '2026-11-22', to: '2026-11-25' }])

    // Resuming an active subscription -> 409 Conflict
    const resume2 = await fetch(`${baseUrl}/api/subscriptions/${sub.id}/resume`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({ today: '2026-11-26' }),
    })
    expect(resume2.status).toBe(409)

    // Apply recommendation via switch-plan (effective from next charge 2026-12-05)
    const switchRes = await fetch(`${baseUrl}/api/subscriptions/${sub.id}/switch-plan`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        plan: 'Premium Student',
        price: 12.99,
        cycle: 'monthly',
        today: '2026-11-26',
      }),
    })
    expect(switchRes.status).toBe(200)
    const switched = (await switchRes.json()) as Subscription
    expect(switched.plan).toBe('Premium Student')
    expect(switched.priceHistory.at(-1)).toEqual({
      date: '2026-12-05',
      amount: 12.99,
      kind: 'plan',
    })

    // Delete returns snapshot; restore brings the exact snapshot back
    const delRes = await fetch(`${baseUrl}/api/subscriptions/${sub.id}`, {
      method: 'DELETE',
      headers: aliceHeaders,
    })
    expect(delRes.status).toBe(200)
    const { deleted } = (await delRes.json()) as { deleted: Subscription }
    expect(deleted.id).toBe(sub.id)

    const missing = await fetch(`${baseUrl}/api/subscriptions/${sub.id}`, { headers: aliceHeaders })
    expect(missing.status).toBe(404)

    const restoreRes = await fetch(`${baseUrl}/api/subscriptions/restore`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify(deleted),
    })
    expect(restoreRes.status).toBe(200)
    const restored = (await restoreRes.json()) as Subscription
    expect(restored).toEqual(deleted)
  })

  it('computes month-end recurrence clamping (Jan 31 -> Feb 28), pause skipping, upcoming charges and scheduled price hikes', async () => {
    // Import a subscription anchored on Jan 31 with a March pause
    const importRes = await fetch(`${baseUrl}/api/subscriptions/import`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        subscriptions: [
          {
            name: 'Cloud Pro',
            serviceId: 'dropbox',
            plan: 'Plus',
            category: 'cloud',
            currency: 'EUR',
            schedule: [{ from: '2026-01-31', start: '2026-01-31', cycle: 'monthly' }],
            priceHistory: [
              { date: '2026-01-31', amount: 10 },
              { date: '2026-04-30', amount: 12 },
            ],
            pauses: [{ from: '2026-03-01', to: '2026-04-10' }],
            status: 'active',
            reminderDays: 3,
            usage: 'weekly',
            createdAt: '2026-01-31',
          },
        ],
      }),
    })
    expect(importRes.status).toBe(201)
    const { subscriptions } = (await importRes.json()) as { subscriptions: Subscription[] }
    const sub = subscriptions[0]

    // Calendar range charges: Jan 31, Feb 28, (Mar 31 skipped by pause), Apr 30 at new price 12 EUR
    const rangeRes = await fetch(
      `${baseUrl}/api/subscriptions/charges?from=2026-01-01&to=2026-05-15&today=2026-03-10`,
      { headers: aliceHeaders },
    )
    expect(rangeRes.status).toBe(200)
    const rangeBody = (await rangeRes.json()) as {
      charges: Array<{ date: string; amount: number; state: string }>
      summary: { count: number; paidBase: number; scheduledBase: number }
    }
    expect(rangeBody.charges.map((c) => ({ date: c.date, amount: c.amount, state: c.state }))).toEqual([
      { date: '2026-01-31', amount: 10, state: 'paid' },
      { date: '2026-02-28', amount: 10, state: 'paid' },
      { date: '2026-04-30', amount: 12, state: 'scheduled' },
    ])

    // Record a future scheduled provider price increase via POST /:id/price-history
    const addFuturePrice = await fetch(`${baseUrl}/api/subscriptions/${sub.id}/price-history`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({ amount: 15, effectiveDate: '2026-06-30' }),
    })
    expect(addFuturePrice.status).toBe(201)

    const historyRes = await fetch(
      `${baseUrl}/api/subscriptions/${sub.id}/price-history?today=2026-05-01`,
      { headers: aliceHeaders },
    )
    expect(historyRes.status).toBe(200)
    const historyBody = (await historyRes.json()) as {
      initialPrice: number
      currentPrice: number
      changes: Array<{ date: string; from: number; to: number; upcoming: boolean }>
    }
    expect(historyBody.initialPrice).toBe(10)
    expect(historyBody.currentPrice).toBe(12)
    expect(historyBody.changes).toEqual([
      {
        date: '2026-04-30',
        from: 10,
        to: 12,
        delta: 2,
        pct: 0.2,
        cycle: 'monthly',
        yearlyImpact: Math.round(2 * 12 * 5.08 * 100) / 100,
        baseCurrency: 'RON',
        isPlanChange: false,
        upcoming: false,
      },
      {
        date: '2026-06-30',
        from: 12,
        to: 15,
        delta: 3,
        pct: 0.25,
        cycle: 'monthly',
        yearlyImpact: Math.round(3 * 12 * 5.08 * 100) / 100,
        baseCurrency: 'RON',
        isPlanChange: false,
        upcoming: true,
      },
    ])

    // Upcoming renewals & per-subscription payments endpoint
    const upcomingRes = await fetch(
      `${baseUrl}/api/subscriptions/upcoming?days=35&today=2026-05-01`,
      { headers: aliceHeaders },
    )
    expect(upcomingRes.status).toBe(200)
    const upcomingBody = (await upcomingRes.json()) as {
      charges: Array<{ date: string; daysUntil: number; amount: number }>
    }
    expect(upcomingBody.charges).toHaveLength(1)
    expect(upcomingBody.charges[0]).toMatchObject({ date: '2026-05-31', daysUntil: 30, amount: 12 })

    const paymentsRes = await fetch(
      `${baseUrl}/api/subscriptions/${sub.id}/payments?today=2026-05-01&upcomingLimit=2`,
      { headers: aliceHeaders },
    )
    expect(paymentsRes.status).toBe(200)
    const paymentsBody = (await paymentsRes.json()) as {
      totalPaid: number
      pastCount: number
      upcoming: Array<{ date: string; amount: number }>
    }
    expect(paymentsBody.pastCount).toBe(3)
    expect(paymentsBody.totalPaid).toBe(32)
    expect(paymentsBody.upcoming.map((p) => ({ date: p.date, amount: p.amount }))).toEqual([
      { date: '2026-05-31', amount: 12 },
      { date: '2026-06-30', amount: 15 },
    ])
  })

  it('seeds demo data, lists provider price changes, and clears user data', async () => {
    const demoRes = await fetch(`${baseUrl}/api/subscriptions/demo`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({ today: '2026-12-01' }),
    })
    expect(demoRes.status).toBe(200)
    const demoBody = (await demoRes.json()) as { subscriptions: Subscription[] }
    expect(demoBody.subscriptions.length).toBeGreaterThan(10)

    const changesRes = await fetch(`${baseUrl}/api/subscriptions/price-changes?today=2026-12-01`, {
      headers: aliceHeaders,
    })
    expect(changesRes.status).toBe(200)
    const changesBody = (await changesRes.json()) as {
      changes: unknown[]
      summary: { recentIncreasesCount: number; annualImpactBase: number }
    }
    expect(changesBody.changes.length).toBeGreaterThan(0)
    expect(changesBody.summary.recentIncreasesCount).toBeGreaterThan(0)
    expect(changesBody.summary.annualImpactBase).toBeGreaterThan(0)

    const clearRes = await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'DELETE',
      headers: aliceHeaders,
    })
    expect(clearRes.status).toBe(200)

    const afterClear = await fetch(`${baseUrl}/api/subscriptions`, { headers: aliceHeaders })
    const afterClearBody = (await afterClear.json()) as { subscriptions: Subscription[] }
    expect(afterClearBody.subscriptions).toEqual([])
  })
})
