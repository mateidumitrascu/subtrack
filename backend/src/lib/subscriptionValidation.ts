import { fromISO, toISO } from '@subtrack/shared/dates'
import { currentTerms, effectiveStatus } from '@subtrack/shared/schedule'
import {
  CATEGORIES,
  CURRENCIES,
  CYCLES,
  REMINDER_OPTIONS,
  USAGES,
  type CategoryId,
  type Currency,
  type Cycle,
  type ISODate,
  type PausePeriod,
  type PricePoint,
  type ScheduleSegment,
  type Status,
  type Subscription,
  type Usage,
} from '@subtrack/shared/types'
import { badRequest } from './httpErrors.ts'

export interface SubscriptionWritePayload {
  serviceId?: string
  name: string
  plan?: string
  price: number
  currency: Currency
  cycle: Cycle
  nextDate: ISODate
  isTrial: boolean
  category: CategoryId
  paymentMethod?: string
  reminderDays: number
  usage: Usage
  notes?: string
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const STATUSES: Status[] = ['active', 'trial', 'paused', 'cancelled']
const MAX_AMOUNT = 9_999_999_999.99

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function parseUuid(raw: unknown, label = 'subscription id'): string {
  if (typeof raw !== 'string' || !UUID_RE.test(raw.trim())) {
    throw badRequest(`invalid ${label}`)
  }
  return raw.trim().toLowerCase()
}

export function parseIsoDate(raw: unknown, label = 'date'): ISODate {
  if (typeof raw !== 'string' || !ISO_DATE_RE.test(raw)) {
    throw badRequest(`invalid ${label} (expected yyyy-MM-dd)`)
  }
  const parsed = fromISO(raw)
  if (Number.isNaN(parsed.getTime()) || toISO(parsed) !== raw) {
    throw badRequest(`invalid calendar ${label}`)
  }
  return raw
}

export function parseOptionalToday(raw: unknown): ISODate | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  return parseIsoDate(raw, 'today')
}

function parseAmount(raw: unknown, label = 'price'): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > MAX_AMOUNT) {
    throw badRequest(`invalid ${label} (expected a non-negative number)`)
  }
  return Math.round(raw * 100) / 100
}

function parseOptionalText(raw: unknown, label: string, maxLength: number): string | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'string') throw badRequest(`invalid ${label}`)
  const trimmed = raw.trim()
  if (trimmed.length > maxLength) {
    throw badRequest(`${label} must be at most ${maxLength} characters`)
  }
  return trimmed.length > 0 ? trimmed : undefined
}

function parseEnum<T extends string>(raw: unknown, allowed: readonly T[], label: string): T {
  if (typeof raw !== 'string' || !allowed.includes(raw as T)) {
    throw badRequest(`invalid ${label} (expected one of: ${allowed.join(', ')})`)
  }
  return raw as T
}

function parseReminderDays(raw: unknown, fallback: number): number {
  if (raw === undefined || raw === null) return fallback
  if (typeof raw !== 'number' || !REMINDER_OPTIONS.includes(raw as (typeof REMINDER_OPTIONS)[number])) {
    throw badRequest(`invalid reminderDays (expected one of: ${REMINDER_OPTIONS.join(', ')})`)
  }
  return raw
}

export function parseCreateInput(
  body: unknown,
  defaultReminderDays = 3,
): { input: SubscriptionWritePayload; today?: ISODate } {
  if (!isRecord(body)) throw badRequest('expected a JSON object')

  if (typeof body.name !== 'string' || body.name.trim().length === 0) {
    throw badRequest('name is required')
  }
  const name = body.name.trim()
  if (name.length > 100) throw badRequest('name must be at most 100 characters')

  if (body.isTrial !== undefined && typeof body.isTrial !== 'boolean') {
    throw badRequest('invalid isTrial (expected boolean)')
  }

  const input: SubscriptionWritePayload = {
    serviceId: parseOptionalText(body.serviceId, 'serviceId', 100),
    name,
    plan: parseOptionalText(body.plan, 'plan', 100),
    price: parseAmount(body.price, 'price'),
    currency: parseEnum(body.currency, CURRENCIES, 'currency'),
    cycle: parseEnum(body.cycle, CYCLES, 'cycle'),
    nextDate: parseIsoDate(body.nextDate, 'nextDate'),
    isTrial: body.isTrial ?? false,
    category: body.category === undefined ? 'other' : parseEnum(body.category, CATEGORIES, 'category'),
    paymentMethod: parseOptionalText(body.paymentMethod, 'paymentMethod', 100),
    reminderDays: parseReminderDays(body.reminderDays, defaultReminderDays),
    usage: body.usage === undefined ? 'weekly' : parseEnum(body.usage, USAGES, 'usage'),
    notes: parseOptionalText(body.notes, 'notes', 2000),
  }

  return { input, today: parseOptionalToday(body.today) }
}

/**
 * Merges a full or partial PATCH body onto the current subscription state so
 * omitted fields (plan, notes, paymentMethod, serviceId, isTrial, etc.) are
 * preserved when calling the `update_subscription` RPC.
 */
export function mergeUpdateInput(
  existing: Subscription,
  body: unknown,
  todayIso: ISODate,
): { input: SubscriptionWritePayload; today?: ISODate } {
  if (!isRecord(body)) throw badRequest('expected a JSON object')

  const explicitToday = parseOptionalToday(body.today)
  const refDate = fromISO(explicitToday ?? todayIso)
  const terms = currentTerms(existing, refDate)
  const isCurrentlyTrial = effectiveStatus(existing, refDate) === 'trial'
  const fallbackNext =
    isCurrentlyTrial && existing.trialEndsAt
      ? existing.trialEndsAt
      : terms.next
        ? toISO(terms.next)
        : (explicitToday ?? todayIso)

  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key)

  const merged: Record<string, unknown> = {
    serviceId: has('serviceId') ? body.serviceId : existing.serviceId,
    name: has('name') ? body.name : existing.name,
    plan: has('plan') ? body.plan : existing.plan,
    price: has('price') ? body.price : terms.price,
    currency: has('currency') ? body.currency : existing.currency,
    cycle: has('cycle') ? body.cycle : terms.cycle,
    nextDate: has('nextDate') ? body.nextDate : fallbackNext,
    isTrial: has('isTrial') ? body.isTrial : isCurrentlyTrial,
    category: has('category') ? body.category : existing.category,
    paymentMethod: has('paymentMethod') ? body.paymentMethod : existing.paymentMethod,
    reminderDays: has('reminderDays') ? body.reminderDays : existing.reminderDays,
    usage: has('usage') ? body.usage : existing.usage,
    notes: has('notes') ? body.notes : existing.notes,
    today: explicitToday,
  }

  return parseCreateInput(merged, existing.reminderDays)
}

export function parseSwitchPlanInput(body: unknown): {
  plan: string | null
  price: number
  cycle: Cycle
  today?: ISODate
} {
  if (!isRecord(body)) throw badRequest('expected a JSON object')
  return {
    plan: parseOptionalText(body.plan, 'plan', 100) ?? null,
    price: parseAmount(body.price, 'price'),
    cycle: parseEnum(body.cycle, CYCLES, 'cycle'),
    today: parseOptionalToday(body.today),
  }
}

export function parsePricePointInput(
  body: unknown,
  defaultDate: ISODate,
): { amount: number; effectiveDate: ISODate; isPlanChange: boolean } {
  if (!isRecord(body)) throw badRequest('expected a JSON object')
  const rawAmount = body.amount !== undefined ? body.amount : body.price
  const rawDate = body.effectiveDate !== undefined ? body.effectiveDate : body.date

  let isPlanChange = false
  if (body.isPlanChange !== undefined) {
    if (typeof body.isPlanChange !== 'boolean') {
      throw badRequest('invalid isPlanChange (expected boolean)')
    }
    isPlanChange = body.isPlanChange
  } else if (body.kind !== undefined) {
    if (body.kind !== 'plan' && body.kind !== 'provider') {
      throw badRequest('invalid kind (expected plan or provider)')
    }
    isPlanChange = body.kind === 'plan'
  }

  return {
    amount: parseAmount(rawAmount, 'amount'),
    effectiveDate: rawDate !== undefined ? parseIsoDate(rawDate, 'effectiveDate') : defaultDate,
    isPlanChange,
  }
}

function validateSubscriptionObject(raw: unknown, requireUuid: boolean): Subscription {
  if (!isRecord(raw)) throw badRequest('invalid subscription object')

  const id = requireUuid
    ? parseUuid(raw.id, 'snapshot id')
    : typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim()
      : 'imported'

  if (typeof raw.name !== 'string' || raw.name.trim().length === 0 || raw.name.trim().length > 100) {
    throw badRequest('subscription name must be 1..100 characters')
  }

  const currency = parseEnum(raw.currency, CURRENCIES, 'currency')
  const category = raw.category === undefined ? 'other' : parseEnum(raw.category, CATEGORIES, 'category')
  const status = raw.status === undefined ? 'active' : parseEnum(raw.status, STATUSES, 'status')
  const usage = raw.usage === undefined ? 'weekly' : parseEnum(raw.usage, USAGES, 'usage')
  const reminderDays = parseReminderDays(raw.reminderDays, 3)

  if (!Array.isArray(raw.schedule) || raw.schedule.length === 0) {
    throw badRequest('subscription schedule must contain at least one segment')
  }
  const schedule: ScheduleSegment[] = raw.schedule.map((seg) => {
    if (!isRecord(seg)) throw badRequest('invalid schedule segment')
    const from = parseIsoDate(seg.from, 'schedule.from')
    const start = parseIsoDate(seg.start, 'schedule.start')
    if (start < from) throw badRequest('schedule.start must be on or after schedule.from')
    return { from, start, cycle: parseEnum(seg.cycle, CYCLES, 'schedule.cycle') }
  })

  if (!Array.isArray(raw.priceHistory) || raw.priceHistory.length === 0) {
    throw badRequest('subscription priceHistory must contain at least one price point')
  }
  const priceHistory: PricePoint[] = raw.priceHistory.map((pt) => {
    if (!isRecord(pt)) throw badRequest('invalid price point')
    const point: PricePoint = {
      date: parseIsoDate(pt.date, 'priceHistory.date'),
      amount: parseAmount(pt.amount, 'priceHistory.amount'),
    }
    if (pt.kind === 'plan') point.kind = 'plan'
    return point
  })

  const trialEndsAt = raw.trialEndsAt !== undefined && raw.trialEndsAt !== null
    ? parseIsoDate(raw.trialEndsAt, 'trialEndsAt')
    : undefined
  if (status === 'trial' && !trialEndsAt) {
    throw badRequest('trial subscriptions require trialEndsAt')
  }

  const cancelledAt = raw.cancelledAt !== undefined && raw.cancelledAt !== null
    ? parseIsoDate(raw.cancelledAt, 'cancelledAt')
    : undefined
  if (status === 'cancelled' && !cancelledAt) {
    throw badRequest('cancelled subscriptions require cancelledAt')
  }

  let pauses: PausePeriod[] | undefined
  if (raw.pauses !== undefined && raw.pauses !== null) {
    if (!Array.isArray(raw.pauses)) throw badRequest('invalid pauses list')
    pauses = raw.pauses.map((p) => {
      if (!isRecord(p)) throw badRequest('invalid pause period')
      const from = parseIsoDate(p.from, 'pauses.from')
      const to = p.to !== undefined && p.to !== null ? parseIsoDate(p.to, 'pauses.to') : undefined
      if (to && to < from) throw badRequest('pauses.to must be on or after pauses.from')
      return to ? { from, to } : { from }
    })
  }

  const createdAt = raw.createdAt !== undefined && raw.createdAt !== null
    ? parseIsoDate(raw.createdAt, 'createdAt')
    : schedule[0].from

  const sub: Subscription = {
    id,
    name: raw.name.trim(),
    category,
    currency,
    schedule,
    priceHistory,
    status,
    reminderDays,
    usage,
    createdAt,
  }
  const serviceId = parseOptionalText(raw.serviceId, 'serviceId', 100)
  const plan = parseOptionalText(raw.plan, 'plan', 100)
  const paymentMethod = parseOptionalText(raw.paymentMethod, 'paymentMethod', 100)
  const notes = parseOptionalText(raw.notes, 'notes', 2000)

  if (serviceId) sub.serviceId = serviceId
  if (plan) sub.plan = plan
  if (trialEndsAt) sub.trialEndsAt = trialEndsAt
  if (cancelledAt) sub.cancelledAt = cancelledAt
  if (pauses && pauses.length > 0) sub.pauses = pauses
  if (paymentMethod) sub.paymentMethod = paymentMethod
  if (notes) sub.notes = notes

  return sub
}

export function parseSnapshotInput(body: unknown): Subscription {
  if (!isRecord(body)) throw badRequest('expected a subscription snapshot')
  const candidate = isRecord(body.snapshot)
    ? body.snapshot
    : isRecord(body.subscription)
      ? body.subscription
      : body
  return validateSubscriptionObject(candidate, true)
}

export function parseImportInput(body: unknown): Subscription[] {
  const list = Array.isArray(body)
    ? body
    : isRecord(body) && Array.isArray(body.subscriptions)
      ? body.subscriptions
      : null
  if (!list) throw badRequest('expected a subscriptions array')
  if (list.length > 500) throw badRequest('cannot import more than 500 subscriptions at once')
  return list.map((item) => validateSubscriptionObject(item, false))
}

export function parseOptionalNumberQuery(raw: unknown, label: string): number | undefined {
  if (raw === undefined || raw === '') return undefined
  if (typeof raw !== 'string') throw badRequest(`invalid ${label}`)
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) throw badRequest(`invalid ${label}`)
  return n
}

export { CATEGORIES, STATUSES }
