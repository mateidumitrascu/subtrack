// FE4 - cerinta 6: monthly budget progress bar, with a warning when it is exceeded.
// Data: GET /api/analytics/budget (BE4). The budget itself is set in Settings (FE1).

import { Warning } from '@phosphor-icons/react'
import { Link } from 'react-router'
import { useFormat } from '../../hooks'
import { getBudget } from '../../lib/api/analytics'
import { useAnalytics } from '../../lib/api/useAnalytics'
import { cn } from '../../lib/cn'
import { Card, CardHeader } from '../ui/Card'
import { AnalyticsError, AnalyticsLoading } from './AnalyticsStatus'

/** From this share of the budget on, the bar turns yellow. */
const WARN_FROM = 80

export function BudgetCard() {
  const f = useFormat()
  const ro = f.lang === 'ro'
  const { data, loading, error, reload } = useAnalytics(getBudget)

  const settingsLink = (
    <Link to="/app/settings" className="text-[13px] font-medium text-accent hover:underline">
      {ro ? 'Setează bugetul' : 'Set budget'}
    </Link>
  )

  return (
    <Card aria-labelledby="dash-budget">
      <CardHeader
        id="dash-budget"
        title={ro ? 'Buget lunar' : 'Monthly budget'}
        action={data?.configured ? settingsLink : undefined}
      />

      {loading && !data ? (
        <AnalyticsLoading />
      ) : error && !data ? (
        <AnalyticsError message={error} onRetry={reload} />
      ) : !data || !data.configured || data.monthlyBudget === null ? (
        // Empty state: no budget yet.
        <div className="flex flex-col items-start gap-3 px-5 pt-4 pb-5">
          <p className="text-sm text-fg-2">
            {ro
              ? 'Nu ai setat încă un buget lunar. Setează unul ca să vezi cât mai poți cheltui pe abonamente.'
              : 'You have not set a monthly budget yet. Set one to see how much you can still spend on subscriptions.'}
          </p>
          {settingsLink}
        </div>
      ) : (
        <BudgetBody
          spent={data.monthlyCost}
          budget={data.monthlyBudget}
          used={data.usedPercentage}
          remaining={data.remaining ?? 0}
          exceededBy={data.exceededBy ?? 0}
          over={data.overBudget === true}
          money={(n) => f.money(n, data.currency)}
          ro={ro}
        />
      )}
    </Card>
  )
}

function BudgetBody({
  spent,
  budget,
  used,
  remaining,
  exceededBy,
  over,
  money,
  ro,
}: {
  spent: number
  budget: number
  used: number | null
  remaining: number
  exceededBy: number
  over: boolean
  money: (n: number) => string
  ro: boolean
}) {
  // A budget of 0 has no percentage: any spending is "over".
  const percent = used ?? (spent > 0 ? 100 : 0)
  const tone = over ? 'bad' : percent >= WARN_FROM ? 'warn' : 'good'

  return (
    <div className="px-5 pt-3 pb-5">
      <p className="text-sm text-fg-2">
        <span className="text-2xl font-semibold tracking-tight text-fg tabular">{money(spent)}</span>{' '}
        {ro ? 'din' : 'of'} <span className="tabular">{money(budget)}</span>
      </p>

      <div
        role="progressbar"
        aria-label={ro ? 'Buget folosit' : 'Budget used'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(percent))}
        aria-valuetext={used === null ? undefined : `${Math.round(used)}%`}
        className="mt-3 h-2.5 overflow-hidden rounded-full bg-surface-2"
      >
        <div
          className={cn(
            'h-full rounded-full transition-[width] duration-500',
            tone === 'bad' ? 'bg-bad' : tone === 'warn' ? 'bg-warn' : 'bg-good',
          )}
          style={{ width: `${Math.min(100, percent)}%` }}
        />
      </div>

      <div className="mt-2 flex justify-between text-[13px] text-fg-3">
        <span className="tabular">{used === null ? '' : `${Math.round(used)}%`}</span>
        <span>
          {over
            ? ro
              ? 'Buget depășit'
              : 'Over budget'
            : `${ro ? 'Mai ai' : 'Left'}: ${money(remaining)}`}
        </span>
      </div>

      {over && (
        <p
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-[10px] bg-bad-soft px-3 py-2 text-[13px] text-bad-text"
        >
          <Warning size={16} weight="bold" aria-hidden className="mt-px shrink-0" />
          {ro
            ? `Ai depășit bugetul cu ${money(exceededBy)} pe lună. Vezi recomandările ca să reduci costurile.`
            : `You are ${money(exceededBy)} a month over budget. Check the tips to cut costs.`}
        </p>
      )}
      {!over && tone === 'warn' && (
        <p className="mt-3 rounded-[10px] bg-warn-soft px-3 py-2 text-[13px] text-warn-text">
          {ro ? 'Te apropii de limita bugetului.' : 'You are getting close to your budget.'}
        </p>
      )}
    </div>
  )
}