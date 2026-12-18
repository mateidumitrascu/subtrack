import type { Subscription } from '@subtrack/shared/types'

/** Integrates the authoritative server snapshot without losing unrelated rows. */
export function upsertSubscription(rows: Subscription[], sub: Subscription): Subscription[] {
  return rows.some((row) => row.id === sub.id)
    ? rows.map((row) => row.id === sub.id ? sub : row)
    : [...rows, sub]
}

export function removeSubscription(rows: Subscription[], id: string): Subscription[] {
  return rows.filter((row) => row.id !== id)
}

export function restoreRemovedSubscription(rows: Subscription[], sub: Subscription, index: number): Subscription[] {
  if (rows.some((row) => row.id === sub.id)) return rows
  const next = [...rows]
  next.splice(Math.max(0, Math.min(index, next.length)), 0, sub)
  return next
}
