// FE4 - cerinta 5: current month compared with the previous one.
// Data: GET /api/analytics/monthly?months=6 (BE4), which already holds the difference and %.

import { fromISO, toISO } from '@subtrack/shared/dates'
import { subMonths } from 'date-fns'
import { useFormat } from '../../hooks'
import { capitalize, formatDate } from '../../i18n'
import { getMonthly } from '../../lib/api/analytics'
import { useAnalytics } from '../../lib/api/useAnalytics'
import { DeltaBadge } from '../ui/Badge'
import { Card, CardHeader } from '../ui/Card'
import { AnalyticsError, AnalyticsLoading } from './AnalyticsStatus'

export function MonthComparisonCard() {
  const f = useFormat()
  const ro = f.lang === 'ro'
  const { data, loading, error, reload } = useAnalytics((signal) => getMonthly(6, signal))

  const months = data?.months ?? []
  const current = months.find((m) => m.isCurrentMonth) ?? months[months.length - 1]
  const monthName = (iso: string) => capitalize(formatDate(fromISO(iso), 'LLLL', f.lang))

  return (
    <Card aria-labelledby="dash-compare">
      <CardHeader
        id="dash-compare"
        title={ro ? 'Luna aceasta vs. luna trecută' : 'This month vs. last month'}
        description={
          ro
            ? 'Include și plățile care mai urmează luna aceasta.'
            : 'Includes the payments still to come this month.'
        }
      />

      {loading && !data ? (
        <AnalyticsLoading />
      ) : error && !data ? (
        <AnalyticsError message={error} onRetry={reload} />
      ) : !current ? (
        <p className="px-5 pt-4 pb-5 text-sm text-fg-2">
          {ro ? 'Nu există încă date despre cheltuieli.' : 'No spending data yet.'}
        </p>
      ) : (
        <div className="px-5 pt-3 pb-5">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-[13px] text-fg-3">{monthName(current.start)}</p>
              <p className="text-2xl font-semibold tracking-tight text-fg tabular">
                {f.money(current.total, data!.currency)}
              </p>
            </div>
            <div>
              <p className="text-[13px] text-fg-3">
                {monthName(previousMonthStart(current.start))}
              </p>
              <p className="text-2xl font-semibold tracking-tight text-fg-2 tabular">
                {f.money(current.previousMonthTotal, data!.currency)}
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-fg-2">
            {current.percentageChange === null ? (
              // Previous month was 0: a percentage would be infinite.
              <span>
                {ro ? 'Luna trecută nu ai avut cheltuieli.' : 'You had no spending last month.'}
              </span>
            ) : current.difference === 0 ? (
              <span>{ro ? 'La fel ca luna trecută.' : 'Same as last month.'}</span>
            ) : (
              <>
                <DeltaBadge pct={current.percentageChange / 100} />
                <span>
                  {f.money(current.difference, data!.currency, { sign: true })}{' '}
                  {ro ? 'față de luna trecută' : 'compared with last month'}
                </span>
              </>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}

/** "2026-12-01" -> "2026-11-01" */
const previousMonthStart = (iso: string) => toISO(subMonths(fromISO(iso), 1))