import { useEffect, useState, type ReactNode } from 'react'
import { useStore } from '../../store/store'
import { useI18n } from '../../i18n'
import { useAuth } from '../../store/auth'
import { Button } from '../ui/Button'

export function SubscriptionDataGate({ userId, children }: { userId: string; children: ReactNode }) {
  const { lang } = useI18n()
  const ro = lang === 'ro'
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const ownerId = useStore((s) => s.subscriptionOwnerId)
  const signOut = useAuth((s) => s.signOut)

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    void useStore.getState().loadSubscriptions(userId, controller.signal).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'API error')
    })
    return () => {
      controller.abort()
      useStore.getState().resetSubscriptionSession()
    }
  }, [userId, attempt])

  if (ownerId === userId && !error) return <>{children}</>
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-page p-6 text-fg">
      {error ? (
        <>
          <p role="alert">{ro ? 'Abonamentele nu au putut fi încărcate.' : 'Unable to load subscriptions.'}</p>
          <p className="text-sm text-fg-2">{error}</p>
          <Button onClick={() => setAttempt((n) => n + 1)}>{ro ? 'Încearcă din nou' : 'Try again'}</Button>
          <Button variant="secondary" onClick={() => void signOut().catch(() => setError(ro ? 'Deconectare eșuată.' : 'Sign out failed.'))}>{ro ? 'Deconectare' : 'Sign out'}</Button>
        </>
      ) : <p role="status">{ro ? 'Se încarcă abonamentele...' : 'Loading subscriptions...'}</p>}
    </main>
  )
}
