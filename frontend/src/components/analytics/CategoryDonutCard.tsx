// FE4 - cerinta 4: pie (donut) chart of the monthly cost per category.
// Data: GET /api/analytics/by-category (BE4). Hand-written SVG, like the other charts in the app.

import { CATEGORIES, type CategoryId } from '@subtrack/shared/types'
import { useState } from 'react'
import { useFormat } from '../../hooks'
import { getByCategory } from '../../lib/api/analytics'
import { useAnalytics } from '../../lib/api/useAnalytics'
import { cn } from '../../lib/cn'
import { categoryColor } from '../charts/Mini'
import { Card, CardHeader } from '../ui/Card'
import { AnalyticsError, AnalyticsLoading } from './AnalyticsStatus'

const SIZE = 168
const RADIUS = 62
const STROKE = 22
const CIRCUMFERENCE = 2 * Math.PI * RADIUS
/** Gap between two slices, in px along the ring. */
const GAP = 2.5

export function CategoryDonutCard() {
  const f = useFormat()
  const ro = f.lang === 'ro'
  const { data, loading, error, reload } = useAnalytics(getByCategory)
  const [active, setActive] = useState<CategoryId | null>(null)

  // Fixed category order keeps the colors in the same place as in the rest of the app.
  const slices = [...(data?.categories ?? [])]
    .filter((c) => c.monthly > 0)
    .sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category))
  const total = slices.reduce((sum, c) => sum + c.monthly, 0)
  const selected = slices.find((c) => c.category === active)

    const arcs = slices.map((c, i) => {
    // Where this slice starts on the ring: the sum of the slices before it.
    const offset = slices.slice(0, i).reduce((sum, x) => sum + x.share, 0) * CIRCUMFERENCE
    const length = c.share * CIRCUMFERENCE
    const dash = slices.length > 1 ? Math.max(0, length - GAP) : length
    return { ...c, dash, offset }
  })

  return (
    <Card aria-labelledby="dash-cats">
      <CardHeader
        id="dash-cats"
        title={ro ? 'Distribuție pe categorii' : 'Spending by category'}
        description={ro ? 'Cost lunar, abonamente active' : 'Monthly cost, active subscriptions'}
      />

      {loading && !data ? (
        <AnalyticsLoading lines={3} />
      ) : error && !data ? (
        <AnalyticsError message={error} onRetry={reload} />
      ) : slices.length === 0 ? (
        <p className="px-5 pt-4 pb-5 text-sm text-fg-2">
          {ro ? 'Nu ai abonamente active cu cost.' : 'No active paid subscriptions.'}
        </p>
      ) : (
        <div className="flex flex-col items-center gap-4 px-5 pt-4 pb-5">
          <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }}>
            <svg
              width={SIZE}
              height={SIZE}
              viewBox={`0 0 ${SIZE} ${SIZE}`}
              role="img"
              aria-label={slices
                .map((c) => `${f.t.category[c.category]} ${f.pct(c.share)}`)
                .join(', ')}
            >
              {arcs.map((a) => (
                <circle
                  key={a.category}
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={RADIUS}
                  fill="none"
                  stroke={categoryColor(a.category)}
                  strokeWidth={a.category === active ? STROKE + 6 : STROKE}
                  strokeDasharray={`${a.dash} ${CIRCUMFERENCE - a.dash}`}
                  strokeDashoffset={-a.offset}
                  transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
                  opacity={active && a.category !== active ? 0.3 : 1}
                  className="cursor-pointer transition-[opacity,stroke-width] duration-200"
                  onMouseEnter={() => setActive(a.category)}
                  onMouseLeave={() => setActive(null)}
                />
              ))}
            </svg>

            {/* Center: the total, or the hovered category. */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
              <span className="line-clamp-2 text-[12px] leading-tight text-fg-3">
                {selected ? f.t.category[selected.category] : ro ? 'Total pe lună' : 'Total a month'}
              </span>
              <span className="mt-0.5 text-[17px] font-semibold tracking-tight text-fg tabular">
                {f.money(selected ? selected.monthly : total, data!.currency, { decimals: 0 })}
              </span>
              {selected && (
                <span className="text-[12px] text-fg-3 tabular">{f.pct(selected.share)}</span>
              )}
            </div>
          </div>

          {/* Legend: hovering or focusing a row highlights its slice. */}
          <ul className="grid w-full min-w-0 grid-cols-1 gap-0.5">
            {slices.map((c) => (
              <li key={c.category}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(c.category)}
                  onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(c.category)}
                  onBlur={() => setActive(null)}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors',
                    c.category === active ? 'bg-surface-2' : 'hover:bg-surface-2',
                  )}
                >
                  <span
                    aria-hidden
                    className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
                    style={{ background: categoryColor(c.category) }}
                  />
                  <span className="min-w-0 flex-1 truncate text-fg-2">
                    {f.t.category[c.category]}
                    <span className="text-fg-3"> · {c.count}</span>
                  </span>
                  <span className="text-fg-3 tabular">{f.pct(c.share)}</span>
                  <span className="w-20 text-right font-medium text-fg tabular">
                    {f.money(c.monthly, data!.currency, { decimals: 0 })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}