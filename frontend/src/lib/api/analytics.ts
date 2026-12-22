// FE4: client for the BE4 analytics, budget and recommendations API.
// Contract: see BE4-README.md, section 4. Shapes below mirror backend/src/be4/service.ts.

import type { Recommendation } from '@subtrack/shared/recommendations'
import type { CategoryId, Currency, Cycle, ISODate, Subscription } from '@subtrack/shared/types'
import { supabase } from '../supabase'
import { ApiError } from './client'

/*
 * Where the analytics API lives.
 *  - VITE_ANALYTICS_API_URL (optional): e.g. http://127.0.0.1:3001 for the BE4 demo server
 *    (`node backend/test/be4-demo.ts`, fictional data, no login needed).
 *  - otherwise VITE_API_URL, otherwise http://localhost:3000: the real backend.
 * Switching between them only needs a change in frontend/.env, never in the components.
 */
const base = (
  import.meta.env.VITE_ANALYTICS_API_URL ||
  import.meta.env.VITE_API_URL ||
  'http://localhost:3000'
).replace(/\/+$/, '')

/* ---------------------------------- types ---------------------------------- */

export interface MoneyInput {
  amount: number
  currency: Currency
}

export interface BudgetSummary {
  currency: Currency
  /** The user has set a budget. */
  configured: boolean
  /** false: the budget migration is missing on the server, the budget cannot be saved. */
  available: boolean
  originalBudget: MoneyInput | null
  /** Budget converted to the display currency; null when not configured. */
  monthlyBudget: number | null
  monthlyCost: number
  remaining: number | null
  exceededBy: number | null
  /** 0-100+ ; null when there is no budget or the budget is 0. */
  usedPercentage: number | null
  overBudget: boolean | null
}

export interface EfficiencyCriterion {
  key: 'budget' | 'usage' | 'redundancy' | 'optimization' | 'trials'
  weight: number
  applicable: boolean
  points: number | null
}

export interface EfficiencyScore {
  /** 0-100, or null when no criterion applies. */
  score: number | null
  applicableWeight: number
  criteria: EfficiencyCriterion[]
}

export interface Overview {
  currency: Currency
  asOf: ISODate
  monthlyCost: number
  yearlyCost: number
  activeSubscriptions: number
  trialSubscriptions: number
  extraMonthlyAfterTrials: number
  budget: BudgetSummary
  potentialMonthlySavings: number
  potentialYearlySavings: number
  efficiency: EfficiencyScore
}

export interface MonthPoint {
  /** yyyy-MM */
  month: string
  /** yyyy-MM-dd, first day of the month */
  start: ISODate
  /** Charged on or before today. */
  paid: number
  /** Still to come in this month. */
  scheduled: number
  total: number
  previousMonthTotal: number
  difference: number
  /** e.g. 9.09 for +9.09%; null when the previous month was 0. */
  percentageChange: number | null
  isCurrentMonth: boolean
}

export type MonthRange = 6 | 12

export interface MonthlyAnalytics {
  currency: Currency
  asOf: ISODate
  comparisonBasis: 'calendar_month_total'
  months: MonthPoint[]
}

export interface YearPoint {
  /** four digits, e.g. "2026" */
  year: string
  start: ISODate
  paid: number
  scheduled: number
  total: number
}

export interface TrendAnalytics extends MonthlyAnalytics {
  totalPaid: number
  totalScheduled: number
  years: YearPoint[]
}

export interface CategoryPoint {
  category: CategoryId
  monthly: number
  yearly: number
  count: number
  /** 0-1 */
  share: number
  /** 0-100 */
  percentage: number
}

export interface CategoryAnalytics {
  currency: Currency
  categories: CategoryPoint[]
}

export interface PriceChangePoint {
  sub: Subscription
  date: ISODate
  /** Old and new price, in the subscription's own currency (priceCurrency). */
  from: number
  to: number
  /** Ratio, e.g. 0.25 */
  pct: number
  /** Percent, e.g. 25 */
  percentageChange: number
  direction: 'increase' | 'decrease'
  cycle: Cycle
  priceCurrency: Currency
  /** Extra (or saved) cost over one year, in the display currency. */
  yearlyImpact: number
}

export interface PriceChangeAnalytics {
  currency: Currency
  changes: PriceChangePoint[]
}

export interface AnnualOffer extends MoneyInput {
  subscriptionId: string
  plan: string | null
}

/** The shared Recommendation, with dates as yyyy-MM-dd strings (JSON). */
export type ApiRecommendation = Omit<Recommendation, 'date'> & {
  date?: ISODate
  yearlySavings: number
  source: 'rule_based' | 'user_entered_same_plan'
}

export interface RecommendationsResponse {
  currency: Currency
  asOf: ISODate
  /** false: the annual offers migration is missing on the server. */
  annualOffersAvailable: boolean
  potentialMonthlySavings: number
  potentialYearlySavings: number
  annualOffers: AnnualOffer[]
  recommendations: ApiRecommendation[]
}

/* --------------------------------- request --------------------------------- */

/**
 * Sends the signed-in user's token when there is a session. The real backend
 * requires it (401 otherwise); the demo server ignores it.
 */
async function request<T>(path: string, init: RequestInit = {}): Promise<T | null> {
  const headers = new Headers(init.headers)
  if (init.body != null) headers.set('Content-Type', 'application/json')
  const { data } = await supabase.auth.getSession()
  if (data.session) headers.set('Authorization', 'Bearer ' + data.session.access_token)

  let response: Response
  try {
    response = await fetch(base + '/api' + path, { ...init, headers })
  } catch (err) {
    if (init.signal?.aborted) throw err
    throw new ApiError(0, 'The analytics server is not reachable (' + base + ').')
  }
  if (response.status === 204) return null
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body
        ? String(body.error)
        : 'Request failed (' + response.status + ')'
    throw new ApiError(response.status, message)
  }
  if (body === null) throw new ApiError(response.status, 'Unexpected API response.')
  return body as T
}

const get = <T>(path: string, signal?: AbortSignal) =>
  request<T>(path, { signal }) as Promise<T>

/* --------------------------------- reading --------------------------------- */

export const getOverview = (signal?: AbortSignal) => get<Overview>('/analytics/overview', signal)

export const getMonthly = (months: MonthRange = 12, signal?: AbortSignal) =>
  get<MonthlyAnalytics>('/analytics/monthly?months=' + months, signal)

export const getTrends = (months: MonthRange = 12, signal?: AbortSignal) =>
  get<TrendAnalytics>('/analytics/trends?months=' + months, signal)

export const getByCategory = (signal?: AbortSignal) =>
  get<CategoryAnalytics>('/analytics/by-category', signal)

export const getPriceChanges = (signal?: AbortSignal) =>
  get<PriceChangeAnalytics>('/analytics/price-changes', signal)

export const getBudget = (signal?: AbortSignal) => get<BudgetSummary>('/analytics/budget', signal)

export const getEfficiency = (signal?: AbortSignal) =>
  get<EfficiencyScore>('/analytics/efficiency', signal)

export const getRecommendations = (signal?: AbortSignal) =>
  get<RecommendationsResponse>('/recommendations', signal)

/* --------------------------------- writing --------------------------------- */

/** Sets the monthly budget, or removes it with `null`. Returns the new summary. */
export const setBudget = (budget: MoneyInput | null) =>
  request<BudgetSummary>('/analytics/budget', {
    method: 'PATCH',
    body: JSON.stringify(budget ?? { amount: null }),
  }) as Promise<BudgetSummary>

/** Saves a yearly price the user found for the SAME plan of a subscription. */
export const saveAnnualOffer = (subscriptionId: string, offer: MoneyInput) =>
  request<{ offer: AnnualOffer }>(
    '/recommendations/annual-offers/' + encodeURIComponent(subscriptionId),
    { method: 'PUT', body: JSON.stringify({ ...offer, samePlan: true }) },
  ) as Promise<{ offer: AnnualOffer }>

export const deleteAnnualOffer = async (subscriptionId: string) => {
  await request<null>('/recommendations/annual-offers/' + encodeURIComponent(subscriptionId), {
    method: 'DELETE',
  })
}