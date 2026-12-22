// FE4 - cerinta 8: personalised savings recommendations, from the BE4 API
// (GET /api/recommendations), plus the savings simulator.

import { Info, PiggyBank } from '@phosphor-icons/react'
import { AnimatePresence } from 'motion/react'
import { useMemo } from 'react'
import { AnalyticsError, AnalyticsLoading } from '../components/analytics/AnalyticsStatus'
import { SavingsSimulator } from '../components/analytics/SavingsSimulator'
import { RecommendationCard } from '../components/RecommendationCard'
import { Card, PageHeader } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { useDocumentTitle, useFormat } from '../hooks'
import { getRecommendations, type ApiRecommendation } from '../lib/api/analytics'
import { useAnalytics } from '../lib/api/useAnalytics'
import { useStore } from '../store/store'
import { fromISO } from '@subtrack/shared/dates'
import { potentialSavings, type Recommendation } from '@subtrack/shared/recommendations'

/** The API sends dates as yyyy-MM-dd strings; the shared components expect Date. */
function toRecommendation(r: ApiRecommendation): Recommendation {
  return { ...r, date: r.date ? fromISO(r.date) : undefined }
}

export function Savings() {
  const f = useFormat()
  const { t } = f
  const ro = f.lang === 'ro'
  const dismissedIds = useStore((s) => s.dismissedRecIds)
  const restore = useStore((s) => s.restoreRecommendations)
  const { data, loading, error, reload } = useAnalytics(getRecommendations)
  useDocumentTitle(t.savings.title)

  const view = useMemo(() => {
    const all = (data?.recommendations ?? []).map((r) => ({ rec: toRecommendation(r), source: r.source }))
    const visible = all.filter((x) => !dismissedIds.includes(x.rec.id))
    return {
      visible,
      dismissedCount: all.length - visible.length,
      // Same rule as the backend: at most one tip per subscription counts.
      potential: potentialSavings(visible.map((x) => x.rec)),
      // Subscriptions the tips suggest cancelling, for the simulator.
      cancelIds: [...new Set(visible.filter((x) => x.rec.action.type === 'cancel').map((x) => x.rec.sub.id))],
    }
  }, [data, dismissedIds])

  const money = (n: number, decimals = 0) =>
    f.money(n, data?.currency ?? f.base, { decimals })

  return (
    <>
      <PageHeader title={t.savings.title} description={t.savings.subtitle} />

      <Card className="dot-grid relative mb-6 overflow-hidden p-6 sm:p-8">
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-fg-2">{t.savings.potential}</p>
            {loading && !data ? (
              <span className="mt-3 block h-12 w-48 animate-pulse rounded-lg bg-surface-2" />
            ) : (
              <>
                <p className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-5xl font-semibold tracking-tight text-fg md:text-6xl">
                    {money(view.potential)}
                  </span>
                  <span className="text-lg text-fg-2">{t.savings.perMonth}</span>
                </p>
                <p className="mt-2 text-sm text-good-text">
                  {t.savings.perYear(money(view.potential * 12))}
                </p>
              </>
            )}
          </div>
          <p className="max-w-xs text-[13px] leading-relaxed text-fg-3">
            {ro
              ? 'Estimare maximă: se numără cel mult o recomandare pe abonament. Prețurile și cursurile pot varia.'
              : 'Upper estimate: at most one tip per subscription counts. Prices and rates may vary.'}
          </p>
        </div>
      </Card>

      {loading && !data ? (
        <Card>
          <AnalyticsLoading lines={3} />
        </Card>
      ) : error && !data ? (
        <Card>
          <AnalyticsError message={error} onRetry={reload} />
        </Card>
      ) : view.visible.length === 0 ? (
        <Card>
          <EmptyState icon={<PiggyBank size={22} weight="bold" />} title={t.savings.empty} />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <AnimatePresence mode="popLayout">
            {view.visible.map(({ rec, source }) => (
              <RecommendationCard key={rec.id} rec={rec} source={source} />
            ))}
          </AnimatePresence>
        </div>
      )}

      {view.dismissedCount > 0 && (
        <p className="mt-6 flex flex-wrap items-center gap-2 text-sm text-fg-3">
          <Info size={16} weight="bold" aria-hidden />
          {t.savings.dismissed(view.dismissedCount)}.
          <button type="button" onClick={restore} className="font-medium text-accent hover:underline">
            {t.savings.restore}
          </button>
        </p>
      )}

      <div className="mt-8">
        <SavingsSimulator suggestedIds={view.cancelIds} />
      </div>
    </>
  )
}