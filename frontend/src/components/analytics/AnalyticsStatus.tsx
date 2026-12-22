// FE4: shared loading / error look for the analytics cards.

import { Button } from '../ui/Button'
import { useI18n } from '../../i18n'

export function AnalyticsLoading({ lines = 2 }: { lines?: number }) {
  const { lang } = useI18n()
  return (
    <div role="status" className="flex flex-col gap-2.5 px-5 pt-4 pb-5">
      <span className="sr-only">{lang === 'ro' ? 'Se încarcă...' : 'Loading...'}</span>
      {Array.from({ length: lines }, (_, i) => (
        <span
          key={i}
          aria-hidden
          className="h-4 animate-pulse rounded-md bg-surface-2"
          style={{ width: `${90 - i * 25}%` }}
        />
      ))}
    </div>
  )
}

export function AnalyticsError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { lang } = useI18n()
  const ro = lang === 'ro'
  return (
    <div role="alert" className="flex flex-col items-start gap-3 px-5 pt-4 pb-5">
      <div>
        <p className="text-sm text-fg">
          {ro ? 'Datele nu au putut fi încărcate.' : 'Unable to load this data.'}
        </p>
        <p className="mt-0.5 text-[13px] text-fg-3">{message}</p>
      </div>
      <Button size="sm" onClick={onRetry}>
        {ro ? 'Încearcă din nou' : 'Try again'}
      </Button>
    </div>
  )
}