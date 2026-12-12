import { Router, type Request, type RequestHandler } from 'express'
import { CURRENCIES, type Currency } from '@subtrack/shared/types'
import { budgetSummary, categoryAnalytics, efficiencyScore, monthlyAnalytics, overviewAnalytics, priceAnalytics, recommendationsAnalytics, trendAnalytics, type AnalyticsData, type AnnualOffer, type MoneyInput } from './service.ts'

export interface Be4Store {
  load(req: Request): Promise<AnalyticsData>
  setBudget(req: Request, budget: MoneyInput | null): Promise<void>
  setAnnualOffer(req: Request, offer: AnnualOffer): Promise<void>
  deleteAnnualOffer(req: Request, id: string): Promise<void>
}

function money(body: unknown): MoneyInput | undefined {
  if (!body || typeof body !== 'object') return undefined
  const { amount, currency } = body as { amount?: unknown; currency?: unknown }
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || amount > 9999999999.99 ||
      Math.abs(amount * 100 - Math.round(amount * 100)) > 0.001 ||
      typeof currency !== 'string' || !CURRENCIES.includes(currency as Currency)) return undefined
  return { amount, currency: currency as Currency }
}

export function createBe4Router(store: Be4Store, authenticate: RequestHandler) {
  const router = Router()
  router.use(['/analytics', '/recommendations'], authenticate)

  router.get('/analytics/overview', async (req, res) => res.json(overviewAnalytics(await store.load(req))))
  router.get('/analytics/by-category', async (req, res) => res.json(categoryAnalytics(await store.load(req))))
  router.get('/analytics/price-changes', async (req, res) => res.json(priceAnalytics(await store.load(req))))
  router.get('/analytics/efficiency', async (req, res) => res.json(efficiencyScore(await store.load(req))))
  router.get('/analytics/budget', async (req, res) => res.json(budgetSummary(await store.load(req))))
  router.get('/recommendations', async (req, res) => res.json(recommendationsAnalytics(await store.load(req))))

  for (const [path, calculate] of [['/analytics/monthly', monthlyAnalytics], ['/analytics/trends', trendAnalytics]] as const) {
    router.get(path, async (req, res) => {
      const months = req.query.months === undefined ? 12 : req.query.months === '6' ? 6 : req.query.months === '12' ? 12 : null
      if (months === null) return res.status(400).json({ error: 'months must be 6 or 12' })
      res.json(calculate(await store.load(req), months))
    })
  }

  router.patch('/analytics/budget', async (req, res) => {
    const budget = req.body?.amount === null ? null : money(req.body)
    if (budget === undefined) return res.status(400).json({ error: 'expected { amount: nonnegative number, currency: RON|EUR|USD } or { amount: null }' })
    const data = await store.load(req)
    if (!data.budgetAvailable) return res.status(503).json({ error: 'BE4 budget migration has not been applied' })
    await store.setBudget(req, budget)
    res.json(budgetSummary({ ...data, budget }))
  })

  router.put('/recommendations/annual-offers/:subscriptionId', async (req, res) => {
    const input = money(req.body)
    if (!input || req.body?.samePlan !== true) return res.status(400).json({ error: 'expected { amount, currency, samePlan: true } for the same plan' })
    const data = await store.load(req)
    if (!data.annualOffersAvailable) return res.status(503).json({ error: 'BE4 annual offers migration has not been applied' })
    const sub = data.subscriptions.find(s => s.id === req.params.subscriptionId)
    if (!sub) return res.status(404).json({ error: 'subscription not found' })
    const offer = { ...input, subscriptionId: sub.id, plan: sub.plan ?? null }
    await store.setAnnualOffer(req, offer)
    res.json({ offer })
  })

  router.delete('/recommendations/annual-offers/:subscriptionId', async (req, res) => {
    const data = await store.load(req)
    if (!data.annualOffersAvailable) return res.status(503).json({ error: 'BE4 annual offers migration has not been applied' })
    if (!data.subscriptions.some(s => s.id === req.params.subscriptionId)) return res.status(404).json({ error: 'subscription not found' })
    await store.deleteAnnualOffer(req, req.params.subscriptionId)
    res.sendStatus(204)
  })

  return router
}
