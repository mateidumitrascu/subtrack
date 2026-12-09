import { categoryBreakdown, monthSeries, priceChanges, totals, yearSeries } from '@subtrack/shared/analytics'
import { catalogLookup, type CatalogService } from '@subtrack/shared/catalog'
import { fromISO, toISO } from '@subtrack/shared/dates'
import { convert } from '@subtrack/shared/money'
import { buildRecommendations, potentialSavings, type Recommendation } from '@subtrack/shared/recommendations'
import { currentTerms, effectiveStatus, monthlyCost } from '@subtrack/shared/schedule'
import type { Currency, Rates, Subscription } from '@subtrack/shared/types'

export interface MoneyInput { amount: number; currency: Currency }
export interface AnnualOffer extends MoneyInput { subscriptionId: string; plan: string | null }
export interface AnalyticsData {
  subscriptions: Subscription[]
  currency: Currency
  rates: Rates
  date: Date
  isStudent: boolean
  catalog: CatalogService[]
  dismissedIds: string[]
  budget: MoneyInput | null
  annualOffers: AnnualOffer[]
  budgetAvailable: boolean
  annualOffersAvailable: boolean
}

const round = (n: number) => Number(n.toFixed(2))
const clamp = (n: number) => Math.max(0, Math.min(1, n))

// A calendar date in the user's configured timezone, not the server's UTC day.
export function userToday(timezone: string, now = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const part = (type: string) => parts.find(p => p.type === type)!.value
  return fromISO(`${part('year')}-${part('month')}-${part('day')}`)
}

export function budgetSummary(d: AnalyticsData) {
  const cost = totals(d.subscriptions, d.date, d.currency, d.rates).monthly
  const budget = d.budget === null ? null : convert(d.budget.amount, d.budget.currency, d.currency, d.rates)
  return {
    currency: d.currency,
    configured: d.budget !== null,
    available: d.budgetAvailable,
    originalBudget: d.budget,
    monthlyBudget: budget === null ? null : round(budget),
    monthlyCost: round(cost),
    remaining: budget === null ? null : round(Math.max(0, budget - cost)),
    exceededBy: budget === null ? null : round(Math.max(0, cost - budget)),
    usedPercentage: budget === null || budget === 0 ? null : round(cost / budget * 100),
    overBudget: budget === null ? null : cost > budget,
  }
}

export function monthlyAnalytics(d: AnalyticsData, months: number) {
  // Fetch one additional bucket so the first visible month also has a comparison.
  const buckets = monthSeries(d.subscriptions, d.date, d.currency, d.rates, months + 1)
  const points = buckets.slice(1).map((b, i) => {
    const previous = buckets[i]
    // Compare full calendar-month totals, including scheduled charges in the current month.
    const total = b.paid + b.scheduled
    const prev = previous.paid + previous.scheduled
    const delta = total - prev
    return {
      month: toISO(b.start).slice(0, 7), start: toISO(b.start),
      paid: round(b.paid), scheduled: round(b.scheduled), total: round(total),
      previousMonthTotal: round(prev), difference: round(delta),
      percentageChange: prev === 0 ? (total === 0 ? 0 : null) : round(delta / prev * 100),
      isCurrentMonth: toISO(b.start).slice(0, 7) === toISO(d.date).slice(0, 7),
    }
  })
  return { currency: d.currency, asOf: toISO(d.date), comparisonBasis: 'calendar_month_total', months: points }
}

export function categoryAnalytics(d: AnalyticsData) {
  return { currency: d.currency, categories: categoryBreakdown(d.subscriptions, d.date, d.currency, d.rates)
    .map(c => ({ ...c, monthly: round(c.monthly), yearly: round(c.monthly * 12), percentage: round(c.share * 100) })) }
}

export function trendAnalytics(d: AnalyticsData, months: number) {
  const monthly = monthlyAnalytics(d, months)
  return {
    ...monthly,
    totalPaid: round(monthly.months.reduce((sum, m) => sum + m.paid, 0)),
    totalScheduled: round(monthly.months.reduce((sum, m) => sum + m.scheduled, 0)),
    years: yearSeries(d.subscriptions, d.date, d.currency, d.rates, 3).map(y => ({
      year: toISO(y.start).slice(0, 4), start: toISO(y.start), paid: round(y.paid),
      scheduled: round(y.scheduled), total: round(y.paid + y.scheduled),
    })),
  }
}

export function priceAnalytics(d: AnalyticsData) {
  const changes = priceChanges(d.subscriptions, d.currency, d.rates).filter(c => c.date <= d.date)
  return { currency: d.currency, changes: changes.map(c => ({
    ...c, date: toISO(c.date), percentageChange: round(c.pct * 100), yearlyImpact: round(c.yearlyImpact),
    direction: c.to > c.from ? 'increase' : 'decrease', priceCurrency: c.sub.currency,
  })) }
}

export function allRecommendations(d: AnalyticsData): Recommendation[] {
  // The repository explicitly describes catalog prices as prototype/demo values.
  // Keep the overlap classification, but NEVER use those prices for savings claims.
  const safeCatalog = d.catalog.map(({ id, name, category, overlap, defaults }) => ({ id, name, category, overlap, defaults }))
  const recs = buildRecommendations(d.subscriptions, d.date, {
    baseCurrency: d.currency, rates: d.rates, isStudent: d.isStudent,
  }, catalogLookup(safeCatalog)).filter(r => r.monthlySavings > 0)

  // Additional exact-service duplicates, for services outside known overlap groups.
  // Prefer higher usage, then lower monthly cost, then a stable id.
  const ranks = { daily: 0, weekly: 1, monthly: 2, rarely: 3 }
  const lookup = catalogLookup(safeCatalog)
  const groups = new Map<string, Subscription[]>()
  for (const sub of d.subscriptions) {
    if (effectiveStatus(sub, d.date) !== 'active' || lookup(sub.serviceId)?.overlap) continue
    const key = sub.serviceId ? `service:${sub.serviceId}` : `custom:${sub.name.trim().toLowerCase()}`
    const group = groups.get(key) ?? []
    group.push(sub)
    groups.set(key, group)
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue
    group.sort((a, b) => ranks[a.usage] - ranks[b.usage] ||
      monthlyCost(a, d.date, d.currency, d.rates) - monthlyCost(b, d.date, d.currency, d.rates) || a.id.localeCompare(b.id))
    const keep = group[0]
    for (const sub of group.slice(1)) {
      const savings = monthlyCost(sub, d.date, d.currency, d.rates)
      if (savings <= 0) continue
      const unused = recs.findIndex(r => r.sub.id === sub.id && r.kind === 'unused')
      if (unused >= 0) recs.splice(unused, 1)
      recs.push({ id: `duplicate:${sub.id}:${keep.id}`, kind: 'duplicate', sub, keep,
        monthlySavings: savings, action: { type: 'cancel' } })
    }
  }

  // Annual offer explicitly entered by the user for the SAME plan.
  // If the plan later changes, the old comparison is no longer applicable.
  for (const offer of d.annualOffers) {
    const sub = d.subscriptions.find(s => s.id === offer.subscriptionId)
    if (!sub || (sub.plan ?? null) !== offer.plan || effectiveStatus(sub, d.date) !== 'active') continue
    const terms = currentTerms(sub, d.date)
    if (terms.cycle !== 'monthly') continue
    const target = convert(offer.amount, offer.currency, sub.currency, d.rates)
    const targetInSubscriptionCurrency = round(target)
    const yearlySaving = convert(terms.price * 12 - targetInSubscriptionCurrency, sub.currency, d.currency, d.rates)
    if (yearlySaving <= 0.01) continue
    recs.push({ id: `annual:${sub.id}`, kind: 'annual', sub,
      monthlySavings: yearlySaving / 12,
      action: { type: 'switch', plan: sub.plan, price: targetInSubscriptionCurrency, cycle: 'yearly' } })
  }

  return recs.sort((a, b) => {
    if (a.kind === 'trial' && b.kind === 'trial') return a.date!.getTime() - b.date!.getTime()
    if (a.kind === 'trial') return -1
    if (b.kind === 'trial') return 1
    return b.monthlySavings - a.monthlySavings || a.id.localeCompare(b.id)
  })
}

export function recommendationsAnalytics(d: AnalyticsData) {
  const recs = allRecommendations(d).filter(r => !d.dismissedIds.includes(r.id))
  const saving = potentialSavings(recs)
  return {
    currency: d.currency, asOf: toISO(d.date), annualOffersAvailable: d.annualOffersAvailable,
    potentialMonthlySavings: round(saving), potentialYearlySavings: round(saving * 12),
    annualOffers: d.annualOffers,
    recommendations: recs.map(r => ({ ...r, date: r.date ? toISO(r.date) : undefined,
      monthlySavings: round(r.monthlySavings), yearlySavings: round(r.monthlySavings * 12),
      source: r.kind === 'annual' ? 'user_entered_same_plan' : 'rule_based',
    })),
  }
}

export function efficiencyScore(d: AnalyticsData, recs = allRecommendations(d)) {
  const t = totals(d.subscriptions, d.date, d.currency, d.rates)
  const b = budgetSummary(d)
  const active = d.subscriptions.filter(s => effectiveStatus(s, d.date) === 'active')
  const rareCost = active.filter(s => s.usage === 'rarely').reduce((n, s) => n + monthlyCost(s, d.date, d.currency, d.rates), 0)
  const duplicateCost = potentialSavings(recs.filter(r => r.kind === 'duplicate'))
  const annualSavings = potentialSavings(recs.filter(r => r.kind === 'annual'))
  const trials = recs.filter(r => r.kind === 'trial').length
  const ratio = (value: number) => t.monthly > 0 ? clamp(1 - value / t.monthly) : 1
  const budgetRatio = d.budget === null ? null : t.monthly === 0 ? 1 : clamp(convert(d.budget.amount, d.budget.currency, d.currency, d.rates) / t.monthly)
  const criteria: { key: string; weight: number; ratio: number | null }[] = [
    { key: 'budget', weight: 30, ratio: b.configured ? budgetRatio : null },
    { key: 'usage', weight: 25, ratio: active.length ? ratio(rareCost) : null },
    { key: 'redundancy', weight: 20, ratio: active.length ? ratio(duplicateCost) : null },
    { key: 'optimization', weight: 15, ratio: d.annualOffersAvailable && d.annualOffers.length && active.length ? ratio(annualSavings) : null },
    { key: 'trials', weight: 10, ratio: t.trials ? clamp(1 - trials / t.trials) : null },
  ]
  const max = criteria.reduce((n, c) => n + (c.ratio === null ? 0 : c.weight), 0)
  const points = criteria.reduce((n, c) => n + c.weight * (c.ratio ?? 0), 0)
  return { score: max === 0 ? null : Math.round(100 * points / max), applicableWeight: max,
    criteria: criteria.map(c => ({ key: c.key, weight: c.weight, applicable: c.ratio !== null,
      points: c.ratio === null ? null : round(c.weight * c.ratio) })) }
}

export function overviewAnalytics(d: AnalyticsData) {
  const t = totals(d.subscriptions, d.date, d.currency, d.rates)
  const recommendations = recommendationsAnalytics(d)
  return {
    currency: d.currency, asOf: toISO(d.date), monthlyCost: round(t.monthly), yearlyCost: round(t.yearly),
    activeSubscriptions: t.active, trialSubscriptions: t.trials, extraMonthlyAfterTrials: round(t.afterTrials),
    budget: budgetSummary(d), potentialMonthlySavings: recommendations.potentialMonthlySavings,
    potentialYearlySavings: recommendations.potentialYearlySavings,
    efficiency: efficiencyScore(d),
  }
}
