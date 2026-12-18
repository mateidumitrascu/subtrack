import { describe, expect, it } from 'vitest'
import type { Subscription } from '@subtrack/shared/types'
import { upsertSubscription, removeSubscription, restoreRemovedSubscription } from './subscriptionMutations'
import { parsePrice, isValidDate } from './subscriptionFormValidation'

const sub = (id: string, name = id) => ({ id, name }) as Subscription

describe('subscription state reconciliation', () => {
  it('inserts a saved subscription', () => expect(upsertSubscription([sub('a')], sub('b'))).toEqual([sub('a'), sub('b')]))
  it('replaces an existing subscription without duplication', () => expect(upsertSubscription([sub('a'), sub('b')], sub('a', 'updated'))).toEqual([sub('a', 'updated'), sub('b')]))
  it('removes only the requested item', () => expect(removeSubscription([sub('a'), sub('b')], 'a')).toEqual([sub('b')]))
  it('rolls back an optimistic delete in the original position', () => expect(restoreRemovedSubscription([sub('a'), sub('c')], sub('b'), 1)).toEqual([sub('a'), sub('b'), sub('c')]))
  it('does not duplicate a restored item', () => expect(restoreRemovedSubscription([sub('a')], sub('a'), 0)).toEqual([sub('a')]))
})

describe('subscription form validation', () => {
  it.each(['0', '25.99', '25,99'])('accepts price %s', (value) => expect(Number.isFinite(parsePrice(value))).toBe(true))
  it.each(['', '-1', 'Infinity', '1e3', '0x10', '1.234', '10000000000'])('rejects price %s', (value) => expect(Number.isNaN(parsePrice(value))).toBe(true))
  it('accepts leap day', () => expect(isValidDate('2028-02-29')).toBe(true))
  it('rejects nonexistent days', () => expect(isValidDate('2026-02-29')).toBe(false))
})
