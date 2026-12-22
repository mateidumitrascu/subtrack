// FE4 - cerinta 9: filter bar for period and category. Reads and writes the
// global filter store, so every chart on the page follows it.

import { Funnel, X } from '@phosphor-icons/react'
import { CATEGORIES, type CategoryId } from '@subtrack/shared/types'
import type { ReactNode } from 'react'
import { useFormat } from '../../hooks'
import { cn } from '../../lib/cn'
import { useAnalyticsFilters, type Period } from '../../store/analyticsFilters'
import { categoryColor } from '../charts/Mini'
import { Segmented } from '../ui/Segmented'

export function AnalyticsFilters({ categories }: { categories: CategoryId[] }) {
  const f = useFormat()
  const ro = f.lang === 'ro'
  const { period, category, setPeriod, setCategory, reset } = useAnalyticsFilters()
  // Same order as everywhere else in the app.
  const shown = CATEGORIES.filter((c) => categories.includes(c) || c === category)
  const filtered = period !== 12 || category !== 'all'

  return (
    <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3 shadow-sm sm:flex-row sm:items-center">
      <Segmented<Period>
        label={ro ? 'Perioadă' : 'Period'}
        value={period}
        onChange={setPeriod}
        size="sm"
        options={[
          { value: 6, label: ro ? '6 luni' : '6 months' },
          { value: 12, label: ro ? '12 luni' : '12 months' },
          { value: 'years', label: ro ? 'Anual' : 'Yearly' },
        ]}
      />

      <div
        role="group"
        aria-label={ro ? 'Categorie' : 'Category'}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5"
      >
        <Funnel size={15} weight="bold" aria-hidden className="mr-0.5 text-fg-3" />
        <Chip active={category === 'all'} onClick={() => setCategory('all')}>
          {ro ? 'Toate' : 'All'}
        </Chip>
        {shown.map((c) => (
          <Chip key={c} active={category === c} onClick={() => setCategory(c)}>
            <span
              aria-hidden
              className="h-2 w-2 shrink-0 rounded-[2px]"
              style={{ background: categoryColor(c) }}
            />
            {f.t.category[c]}
          </Chip>
        ))}
      </div>

      {filtered && (
        <button
          type="button"
          onClick={reset}
          className="flex shrink-0 items-center gap-1 self-start rounded-lg px-2 py-1 text-[13px] font-medium text-fg-2 hover:bg-surface-2 hover:text-fg sm:self-center"
        >
          <X size={13} weight="bold" aria-hidden />
          {ro ? 'Resetează filtrele' : 'Reset filters'}
        </button>
      )}
    </div>
  )
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[13px] transition-colors',
        active
          ? 'border-ink bg-ink text-ink-fg'
          : 'border-line bg-surface text-fg-2 hover:border-line-strong hover:text-fg',
      )}
    >
      {children}
    </button>
  )
}