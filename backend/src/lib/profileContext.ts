import type { SupabaseClient } from '@supabase/supabase-js'
import { DEFAULT_SETTINGS } from '@subtrack/shared/seed'
import { CURRENCIES, type Currency, type ISODate, type Rates } from '@subtrack/shared/types'

export interface UserBillingContext {
  baseCurrency: Currency
  rates: Rates
  defaultReminderDays: number
  timezone: string
}

const DEFAULT_TIMEZONE = 'Europe/Bucharest'

export async function loadBillingContext(db: SupabaseClient): Promise<UserBillingContext> {
  const { data, error } = await db
    .from('profiles')
    .select('base_currency, rate_eur, rate_usd, default_reminder_days, timezone')
    .maybeSingle()
  if (error) throw error

  const base =
    data?.base_currency && CURRENCIES.includes(data.base_currency as Currency)
      ? (data.base_currency as Currency)
      : DEFAULT_SETTINGS.baseCurrency

  const eur = Number(data?.rate_eur)
  const usd = Number(data?.rate_usd)
  const reminder = Number(data?.default_reminder_days)

  return {
    baseCurrency: base,
    rates: {
      EUR: Number.isFinite(eur) && eur > 0 ? eur : DEFAULT_SETTINGS.rates.EUR,
      USD: Number.isFinite(usd) && usd > 0 ? usd : DEFAULT_SETTINGS.rates.USD,
    },
    defaultReminderDays: reminder === 1 || reminder === 3 || reminder === 7 ? reminder : 3,
    timezone: typeof data?.timezone === 'string' && data.timezone ? data.timezone : DEFAULT_TIMEZONE,
  }
}

/** Formats the current calendar date (`yyyy-MM-dd`) in the user's profile time zone. */
export function resolveToday(explicitToday: ISODate | undefined, timezone: string): ISODate {
  if (explicitToday) return explicitToday
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: DEFAULT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())
  }
}
