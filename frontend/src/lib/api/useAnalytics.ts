// FE4: loads one BE4 endpoint and tracks loading / error state for a page or card.

import { useCallback, useEffect, useState } from 'react'
import { useStore } from '../../store/store'

export interface AnalyticsState<T> {
  data: T | null
  loading: boolean
  error: string | null
  /** Ask again (e.g. a "Try again" button). */
  reload: () => void
  /** Replace the data without a request (e.g. with the result of a PATCH). */
  setData: (data: T) => void
}

/**
 * Usage:
 *   const overview = useAnalytics(getOverview)
 *   const monthly = useAnalytics((signal) => getMonthly(range, signal), [range])
 *
 * Reloads automatically when the user's subscriptions change (add, edit,
 * cancel...), so the numbers always match the list.
 */
export function useAnalytics<T>(
  load: (signal: AbortSignal) => Promise<T>,
  deps: readonly unknown[] = [],
): AnalyticsState<T> {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const subscriptions = useStore((s) => s.subscriptions)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    load(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setData(result)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'API error')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
    // `load` is a new function on every render; `deps` says when it really changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, subscriptions, ...deps])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  return { data, loading, error, reload, setData }
}