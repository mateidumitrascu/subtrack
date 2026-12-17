import { REMINDER_OPTIONS } from '@subtrack/shared/types'
import { badRequest } from './httpErrors.ts'

/**
 * What the user can configure about notifications (API shape).
 * Stored as columns of the `profiles` table.
 */
export interface NotificationPreferences {
  /** Days before a payment or trial end (1, 3 or 7). Used for NEW subscriptions;
   *  each subscription keeps its own reminderDays (PATCH /api/subscriptions/{id}). */
  defaultReminderDays: number
  /** Which kinds of notifications to create. */
  types: { renewal: boolean; trial: boolean; price: boolean; budget: boolean }
  /** Where to deliver them, besides the in-app list. */
  channels: { email: boolean; push: boolean; digest: boolean }
}

const TYPE_KEYS = ['renewal', 'trial', 'price', 'budget'] as const
const CHANNEL_KEYS = ['email', 'push', 'digest'] as const

/** The `profiles` columns that hold the preferences. */
export const PREFERENCE_COLUMNS =
  'default_reminder_days, notify_renewals, notify_trials, notify_price_changes, notify_budget, notify_email, notify_push, notify_digest'

/** Database row (snake_case columns) -> API shape. */
export function fromRow(row: Record<string, any>): NotificationPreferences {
  return {
    defaultReminderDays: row.default_reminder_days,
    types: {
      renewal: row.notify_renewals,
      trial: row.notify_trials,
      price: row.notify_price_changes,
      budget: row.notify_budget,
    },
    channels: {
      email: row.notify_email,
      push: row.notify_push,
      digest: row.notify_digest,
    },
  }
}

/** API shape -> database columns. */
export function toRow(prefs: NotificationPreferences) {
  return {
    default_reminder_days: prefs.defaultReminderDays,
    notify_renewals: prefs.types.renewal,
    notify_trials: prefs.types.trial,
    notify_price_changes: prefs.types.price,
    notify_budget: prefs.types.budget,
    notify_email: prefs.channels.email,
    notify_push: prefs.channels.push,
    notify_digest: prefs.channels.digest,
  }
}

/**
 * Checks a PUT body. PUT replaces everything, so every field is required.
 * Throws a 400 error that says exactly which field is wrong.
 */
export function parsePreferences(body: unknown): NotificationPreferences {
  if (!isObject(body)) throw badRequest('expected a JSON object')

  const days = body.defaultReminderDays
  if (!(REMINDER_OPTIONS as readonly unknown[]).includes(days)) {
    throw badRequest('defaultReminderDays must be 1, 3 or 7')
  }

  return {
    defaultReminderDays: days as number,
    types: readSwitches(body.types, TYPE_KEYS, 'types'),
    channels: readSwitches(body.channels, CHANNEL_KEYS, 'channels'),
  }
}

/** Reads an object of on/off switches, e.g. { email: true, push: false, digest: true }. */
function readSwitches<K extends string>(value: unknown, keys: readonly K[], field: string): Record<K, boolean> {
  if (!isObject(value)) throw badRequest(`${field} must be an object`)

  const result = {} as Record<K, boolean>
  for (const key of keys) {
    if (typeof value[key] !== 'boolean') throw badRequest(`${field}.${key} must be true or false`)
    result[key] = value[key]
  }
  return result
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
