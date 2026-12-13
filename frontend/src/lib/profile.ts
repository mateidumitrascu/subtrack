import type { Database } from '@subtrack/shared/database.types'
import type { Settings } from '@subtrack/shared/types'
import { supabase } from './supabase'

export type Profile =
  Database['public']['Tables']['profiles']['Row']

type ProfileUpdate =
  Database['public']['Tables']['profiles']['Update']

export async function getProfile(
  userId: string,
): Promise<Profile> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single()

  if (error) throw error

  return data
}

export async function updateProfile(
  userId: string,
  settings: Settings,
): Promise<void> {
  const patch: ProfileUpdate = {
    display_name: settings.userName.trim(),
    lang: settings.lang,
    base_currency: settings.baseCurrency,
    is_student: settings.isStudent,
    default_reminder_days: settings.defaultReminderDays,
    rate_eur: settings.rates.EUR,
    rate_usd: settings.rates.USD,
    notify_email: settings.channels.email,
    notify_push: settings.channels.push,
    notify_digest: settings.channels.digest,
  }

  const { error } = await supabase
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select('id')
    .single()

  if (error) throw error
}

export function profileToSettings(
  profile: Profile,
  email: string,
): Partial<Settings> {
  return {
    userName: profile.display_name || email,
    userEmail: email,
    lang: profile.lang,
    baseCurrency: profile.base_currency,
    isStudent: profile.is_student,
    defaultReminderDays: profile.default_reminder_days,

    rates: {
      EUR: profile.rate_eur,
      USD: profile.rate_usd,
    },

    channels: {
      email: profile.notify_email,
      push: profile.notify_push,
      digest: profile.notify_digest,
    },
  }
}