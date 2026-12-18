import { describe, expect, it } from 'vitest'
import { HttpError } from '../src/lib/httpErrors.ts'
import { fromRow, parsePreferences, toRow } from '../src/lib/notificationPreferences.ts'

const valid = {
  defaultReminderDays: 7,
  types: { renewal: true, trial: false, price: true, budget: false },
  channels: { email: true, push: false, digest: true },
}

/** Runs parsePreferences and returns the 400 message it throws. */
function errorFor(body: unknown): string {
  try {
    parsePreferences(body)
  } catch (err) {
    expect(err).toBeInstanceOf(HttpError)
    expect((err as HttpError).status).toBe(400)
    return (err as HttpError).message
  }
  throw new Error('expected parsePreferences to throw')
}

describe('parsePreferences', () => {
  it('accepts a complete body', () => {
    expect(parsePreferences(valid)).toEqual(valid)
  })

  it('ignores unknown fields', () => {
    expect(parsePreferences({ ...valid, extra: 1, types: { ...valid.types, other: true } })).toEqual(valid)
  })

  it('only allows 1, 3 or 7 reminder days', () => {
    expect(errorFor({ ...valid, defaultReminderDays: 5 })).toBe('defaultReminderDays must be 1, 3 or 7')
    expect(errorFor({ ...valid, defaultReminderDays: '3' })).toBe('defaultReminderDays must be 1, 3 or 7')
  })

  it('says which switch is missing or wrong', () => {
    expect(errorFor({ ...valid, types: { ...valid.types, budget: undefined } })).toBe('types.budget must be true or false')
    expect(errorFor({ ...valid, channels: { ...valid.channels, email: 'yes' } })).toBe('channels.email must be true or false')
    expect(errorFor({ ...valid, channels: undefined })).toBe('channels must be an object')
  })

  it('rejects a body that is not an object', () => {
    expect(errorFor(null)).toBe('expected a JSON object')
    expect(errorFor([valid])).toBe('expected a JSON object')
  })
})

describe('toRow / fromRow', () => {
  it('converts to database columns and back without losing anything', () => {
    expect(toRow(valid)).toEqual({
      default_reminder_days: 7,
      notify_renewals: true,
      notify_trials: false,
      notify_price_changes: true,
      notify_budget: false,
      notify_email: true,
      notify_push: false,
      notify_digest: true,
    })
    expect(fromRow(toRow(valid))).toEqual(valid)
  })
})
