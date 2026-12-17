import { adminClient } from '../supabase.ts'
import type { Job } from './runJob.ts'

/**
 * A job that calls one of the SQL generator functions. All the logic (which
 * events, when, no duplicates) is in the database, next to the data; see
 * supabase/migrations/*_notifications.sql and *_notification_types_and_preferences.sql.
 */
function sqlJob(name: string, sqlFunction: string): Job {
  return {
    name,
    async run() {
      const { data, error } = await adminClient.rpc(sqlFunction)
      if (error) throw new Error(error.message)
      return data as number // how many new notifications were created
    },
  }
}

/** Every notification job, in the order the scheduler runs them. */
export const notificationJobs: Job[] = [
  sqlJob('renewal-reminders', 'generate_renewal_notifications'),
  sqlJob('trial-reminders', 'generate_trial_notifications'),
  sqlJob('price-change-alerts', 'generate_price_change_notifications'),
  sqlJob('budget-alerts', 'generate_budget_notifications'),
]
