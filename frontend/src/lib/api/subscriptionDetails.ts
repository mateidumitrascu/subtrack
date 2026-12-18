import type { Currency, Cycle, PricePoint, Status } from '@subtrack/shared/types'
import { apiRequest } from './client'

export interface PriceHistory {
  subscriptionId: string
  name: string
  currency: Currency
  initialPrice: number
  currentPrice: number
  points: PricePoint[]
  changes: Array<{
    date: string; from: number; to: number; delta: number; pct: number
    cycle: Cycle; yearlyImpact: number; baseCurrency: Currency; isPlanChange: boolean; upcoming: boolean
  }>
}

interface Payment {
  date: string
  amount: number
  currency: Currency
  baseAmount: number
  baseCurrency: Currency
}

export interface Payments {
  subscriptionId: string
  status: Status
  currency: Currency
  baseCurrency: Currency
  monthlyEquivalentBase: number
  yearlyEquivalentBase: number
  totalPaid: number
  totalPaidBase: number
  pastCount: number
  upcoming: Payment[]
  past: Payment[]
}

const path = (id: string) => '/api/subscriptions/' + encodeURIComponent(id)

export function fetchPriceHistory(id: string, expectedUserId: string, signal?: AbortSignal) {
  return apiRequest<PriceHistory>(path(id) + '/price-history', { expectedUserId, signal })
}
export function fetchPayments(id: string, expectedUserId: string, signal?: AbortSignal) {
  return apiRequest<Payments>(path(id) + '/payments?upcomingLimit=3&pastLimit=6', { expectedUserId, signal })
}
