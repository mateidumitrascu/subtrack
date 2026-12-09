import { CATALOG } from '@subtrack/shared/catalog'
import { fromISO } from '@subtrack/shared/dates'
import type { Subscription } from '@subtrack/shared/types'
import type { Be4Store } from '../src/be4/router.ts'
import type { AnalyticsData } from '../src/be4/service.ts'

export function fixture(): AnalyticsData {
  const common = { currency: 'RON', category: 'video', status: 'active', usage: 'weekly',
    reminderDays: 3, createdAt: '2026-07-01' } as const
  const subscriptions: Subscription[] = [
    { ...common, id: 'netflix-demo', serviceId: 'netflix', name: 'Netflix', plan: 'Standard', usage: 'daily',
      schedule: [{ from: '2026-07-01', start: '2026-07-01', cycle: 'monthly' }],
      priceHistory: [{ date: '2026-07-01', amount: 40 }, { date: '2026-10-01', amount: 50 }] },
    { ...common, id: 'hbo-demo', serviceId: 'hbomax', name: 'HBO Max', plan: 'Standard',
      schedule: [{ from: '2026-07-01', start: '2026-07-15', cycle: 'monthly' }], priceHistory: [{ date: '2026-07-01', amount: 25 }] },
    { ...common, id: 'software-demo', name: 'Software', category: 'software', plan: 'Pro',
      schedule: [{ from: '2026-07-01', start: '2026-07-01', cycle: 'monthly' }], priceHistory: [{ date: '2026-07-01', amount: 45 }] },
  ]
  return { subscriptions, date: fromISO('2026-12-09'), currency: 'RON', rates: { EUR: 5, USD: 4.5 },
    isStudent: true, catalog: CATALOG, dismissedIds: [], budget: { amount: 100, currency: 'RON' },
    annualOffers: [{ subscriptionId: 'software-demo', plan: 'Pro', amount: 450, currency: 'RON' }],
    budgetAvailable: true, annualOffersAvailable: true }
}

export function memoryStore(data = fixture()): Be4Store {
  return {
    async load() { return data },
    async setBudget(_req, budget) { data.budget = budget },
    async setAnnualOffer(_req, offer) {
      data.annualOffers = [...data.annualOffers.filter(o => o.subscriptionId !== offer.subscriptionId), offer]
    },
    async deleteAnnualOffer(_req, id) { data.annualOffers = data.annualOffers.filter(o => o.subscriptionId !== id) },
  }
}
