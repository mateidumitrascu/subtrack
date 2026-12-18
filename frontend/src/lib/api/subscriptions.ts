import type { CategoryId, Currency, Status, Subscription } from '@subtrack/shared/types'
import type { SubscriptionInput } from '../../store/store'
import { apiRequest } from './client'

export interface SubscriptionFilters {
  status?: Status | 'all'
  category?: CategoryId | 'all'
  search?: string
  minMonthly?: number
  maxMonthly?: number
  sort?: 'next' | 'cost' | 'name'
  order?: 'asc' | 'desc'
}

export interface SubscriptionList {
  subscriptions: Subscription[]
  baseCurrency: Currency
}

const path = (id: string) => '/api/subscriptions/' + encodeURIComponent(id)

export function listSubscriptions(expectedUserId: string, filters: SubscriptionFilters = {}, signal?: AbortSignal) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') params.set(key, String(value))
  }
  const query = params.toString()
  return apiRequest<SubscriptionList>('/api/subscriptions' + (query ? '?' + query : ''), { expectedUserId, signal })
}

export function getSubscription(id: string, expectedUserId: string, signal?: AbortSignal) {
  return apiRequest<Subscription>(path(id), { expectedUserId, signal })
}

export function createSubscription(input: SubscriptionInput, expectedUserId: string) {
  return apiRequest<Subscription>('/api/subscriptions', {
    method: 'POST', body: JSON.stringify(input), expectedUserId,
  })
}

export function updateSubscription(id: string, input: SubscriptionInput, expectedUserId: string) {
  return apiRequest<Subscription>(path(id), {
    method: 'PATCH', body: JSON.stringify({ ...input, serviceId: input.serviceId ?? null }), expectedUserId,
  })
}

export function deleteSubscription(id: string, expectedUserId: string) {
  return apiRequest<{ deleted: Subscription }>(path(id), { method: 'DELETE', expectedUserId })
}

export function changeStatus(id: string, action: 'pause' | 'resume' | 'cancel', expectedUserId: string) {
  return apiRequest<Subscription>(path(id) + '/' + action, { method: 'POST', expectedUserId })
}

export function restoreSubscription(snapshot: Subscription, expectedUserId: string) {
  return apiRequest<Subscription>('/api/subscriptions/restore', {
    method: 'POST', body: JSON.stringify(snapshot), expectedUserId,
  })
}

export function switchPlan(id: string, payload: { plan?: string; price: number; cycle: SubscriptionInput['cycle'] }, expectedUserId: string) {
  return apiRequest<Subscription>(path(id) + '/switch-plan', {
    method: 'POST', body: JSON.stringify(payload), expectedUserId,
  })
}

export function seedDemo(expectedUserId: string) {
  return apiRequest<{ subscriptions: Subscription[] }>('/api/subscriptions/demo', { method: 'POST', expectedUserId })
}

export function clearSubscriptions(expectedUserId: string) {
  return apiRequest<{ cleared: boolean }>('/api/subscriptions', { method: 'DELETE', expectedUserId })
}
