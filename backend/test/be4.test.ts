import express from 'express'
import type { Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { allRecommendations, budgetSummary, categoryAnalytics, efficiencyScore, monthlyAnalytics, overviewAnalytics, priceAnalytics, recommendationsAnalytics, userToday } from '../src/be4/service.ts'
import { createBe4Router } from '../src/be4/router.ts'
import { fixture, memoryStore } from './be4-fixture.ts'

describe('BE4 financial calculations', () => {
  it('normalizes monthly, quarterly, yearly and weekly charges', () => {
    const d = fixture()
    const base = d.subscriptions[0]
    d.subscriptions = [
      { ...base, id: 'monthly', priceHistory: [{ date: '2026-07-01', amount: 40 }] },
      { ...base, id: 'yearly', schedule: [{ from: '2026-07-01', start: '2026-07-01', cycle: 'yearly' }], priceHistory: [{ date: '2026-07-01', amount: 120 }] },
      { ...base, id: 'quarterly', schedule: [{ from: '2026-07-01', start: '2026-07-01', cycle: 'quarterly' }], priceHistory: [{ date: '2026-07-01', amount: 90 }] },
      { ...base, id: 'weekly', currency: 'EUR', schedule: [{ from: '2026-07-01', start: '2026-07-01', cycle: 'weekly' }], priceHistory: [{ date: '2026-07-01', amount: 6 }] },
    ]
    expect(overviewAnalytics(d).monthlyCost).toBe(210)
    expect(overviewAnalytics(d).yearlyCost).toBe(2520)
  })
  it('calculates totals, categories and budget', () => {
    const d = fixture()
    expect(overviewAnalytics(d)).toMatchObject({ monthlyCost: 120, yearlyCost: 1440, activeSubscriptions: 3 })
    expect(categoryAnalytics(d).categories[0]).toMatchObject({ category: 'video', monthly: 75, percentage: 62.5 })
    expect(budgetSummary(d)).toMatchObject({ exceededBy: 20, remaining: 0, usedPercentage: 120, overBudget: true })
    d.budget = { amount: 0, currency: 'RON' }
    expect(budgetSummary(d).usedPercentage).toBeNull()
    d.budget = null
    expect(budgetSummary(d).remaining).toBeNull()
  })
  it('uses the historical price and separates scheduled from elapsed charges', () => {
    const m = monthlyAnalytics(fixture(), 6).months
    expect(m).toHaveLength(6)
    expect(m[0]).toMatchObject({ month: '2026-07', total: 110, percentageChange: null })
    expect(m[3]).toMatchObject({ month: '2026-10', total: 120, difference: 10, percentageChange: 9.09 })
    expect(m[5]).toMatchObject({ month: '2026-12', paid: 95, scheduled: 25, total: 120 })
  })
  it('retains historic charges after cancellation, stops subsequent charges', () => {
    const d = fixture()
    d.subscriptions[0] = { ...d.subscriptions[0], status: 'cancelled', cancelledAt: '2026-10-05' }
    const months = monthlyAnalytics(d, 6).months
    expect(months[3].total).toBe(120)
    expect(months[4].total).toBe(70)
    expect(overviewAnalytics(d).monthlyCost).toBe(70)
  })
  it('does not count a plan switch as provider inflation', () => {
    const d = fixture()
    expect(priceAnalytics(d).changes[0]).toMatchObject({ percentageChange: 25, yearlyImpact: 120, direction: 'increase' })
    d.subscriptions[0].priceHistory[1].kind = 'plan'
    expect(priceAnalytics(d).changes).toHaveLength(0)
  })
  it('detects duplicates and user-entered annual offers, avoids demo catalog pricing', () => {
    const d = fixture()
    const r = recommendationsAnalytics(d)
    expect(r.recommendations.find(x => x.kind === 'duplicate')).toMatchObject({ monthlySavings: 25, yearlySavings: 300 })
    expect(r.recommendations.find(x => x.kind === 'annual')).toMatchObject({ monthlySavings: 7.5, yearlySavings: 90 })
    expect(r.potentialYearlySavings).toBe(390)
    d.annualOffers = []
    expect(allRecommendations(d).some(x => ['annual','student','downgrade'].includes(x.kind))).toBe(false)
  })
  it('does not double-count savings or apply old annual offers to a changed plan', () => {
    const d = fixture()
    d.subscriptions[2].usage = 'rarely'
    expect(recommendationsAnalytics(d).potentialMonthlySavings).toBe(70)
    d.subscriptions[2].plan = 'Other'
    expect(allRecommendations(d).some(x => x.kind === 'annual')).toBe(false)
  })
  it('score handles missing budget and does not change just by dismissing a tip', () => {
    const d = fixture()
    const score = efficiencyScore(d).score!
    expect(score).toBeGreaterThanOrEqual(0)
    expect(score).toBeLessThanOrEqual(100)
    d.dismissedIds = allRecommendations(d).map(x => x.id)
    expect(efficiencyScore(d).score).toBe(score)
    expect(recommendationsAnalytics(d).recommendations).toHaveLength(0)
    d.budget = null
    expect(efficiencyScore(d).criteria[0].applicable).toBe(false)
    d.subscriptions = []
    expect(efficiencyScore(d).score).toBeNull()
  })
  it('uses the profile timezone for the calendar date', () => {
    expect(userToday('Europe/Bucharest', new Date('2026-12-08T23:30:00Z')).getDate()).toBe(9)
  })
})

describe('BE4 HTTP routes (in-memory, no Supabase)', () => {
  let server: Server
  let url: string
  beforeAll(async () => {
    const app = express()
    app.use(express.json())
    // Test middleware only. Production imports the real requireUser instead.
    app.use('/api', createBe4Router(memoryStore(), (req, res, next) => {
      if (req.headers.authorization !== 'Bearer test') { res.sendStatus(401); return }
      next()
    }))
await new Promise<void>((resolve, reject) => {
  server = app.listen(0, '127.0.0.1', error => {
    if (error) reject(error)
    else resolve()
  })
})
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('test server unavailable')
    url = `http://127.0.0.1:${address.port}/api`
  })
  afterAll(async () => { if (server) await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve())) })
  const call = (path: string, method = 'GET', body?: unknown) => fetch(`${url}${path}`, {
    method, headers: { Authorization: 'Bearer test', 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  it('requires middleware and returns every read endpoint', async () => {
    expect((await fetch(`${url}/analytics/overview`)).status).toBe(401)
    for (const p of ['/analytics/overview', '/analytics/monthly', '/analytics/by-category', '/analytics/trends', '/analytics/budget', '/analytics/efficiency', '/analytics/price-changes', '/recommendations']) {
      expect((await call(p)).status).toBe(200)
    }
  })
  it('validates months and budget; persists updates in test storage', async () => {
    expect((await call('/analytics/monthly?months=7')).status).toBe(400)
const monthlyResponse = await call('/analytics/monthly?months=6')
const monthlyData = await monthlyResponse.json() as { months: unknown[] }
expect(monthlyData.months).toHaveLength(6)
    expect((await call('/analytics/budget', 'PATCH', { amount: -1, currency: 'RON' })).status).toBe(400)
    expect((await call('/analytics/budget', 'PATCH', { amount: 200, currency: 'RON' })).status).toBe(200)
    expect(await (await call('/analytics/budget')).json()).toMatchObject({ monthlyBudget: 200, remaining: 80 })
  })
  it('validates annual offers and rejects unknown subscriptions', async () => {
    expect((await call('/recommendations/annual-offers/software-demo', 'PUT', { amount: 400, currency: 'RON' })).status).toBe(400)
    expect((await call('/recommendations/annual-offers/missing', 'PUT', { amount: 400, currency: 'RON', samePlan: true })).status).toBe(404)
    expect((await call('/recommendations/annual-offers/software-demo', 'PUT', { amount: 420, currency: 'RON', samePlan: true })).status).toBe(200)
    expect(await (await call('/recommendations')).json()).toMatchObject({ potentialYearlySavings: 420 })
    expect((await call('/recommendations/annual-offers/software-demo', 'DELETE')).status).toBe(204)
  })
})
