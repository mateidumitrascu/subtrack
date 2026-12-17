import cron from 'node-cron'
import { notificationJobs } from './jobs/notificationJobs.ts'
import { runJob } from './jobs/runJob.ts'

/** Runs every notification job, one after the other. A failing job does not stop the others. */
async function runAllJobs() {
  for (const job of notificationJobs) {
    await runJob(job)
  }
}

/**
 * Runs the background jobs on a timer.
 *
 * Every hour, because users live in different time zones: a new day starts
 * for someone every hour. Running more often than needed is harmless, since
 * the jobs never create the same notification twice.
 */
export function startScheduler() {
  cron.schedule('0 * * * *', runAllJobs, {
    name: 'notification-jobs',
    noOverlap: true, // skip a tick if the previous run is still going
  })

  // Also run once at startup, so a restart does not wait up to an hour.
  void runAllJobs()

  console.log('[scheduler] started')
}
