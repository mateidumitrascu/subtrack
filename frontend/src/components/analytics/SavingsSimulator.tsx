// FE4 - simulator de economii: the user ticks subscriptions and instantly sees
// how much they would save by cancelling them. Computed in the browser from the
// user's own subscriptions, with the same shared functions the backend uses.

import { Calculator, Check } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { useFormat, useToday } from '../../hooks'
import { cn } from '../../lib/cn'
import { useStore } from '../../store/store'
import { effectiveStatus, monthlyCost } from '@subtrack/shared/schedule'
import { ServiceLogo } from '../ServiceLogo'
import { Button } from '../ui/Button'
import { Card, CardHeader } from '../ui/Card'

export function SavingsSimulator({ suggestedIds = [] }: { suggestedIds?: string[] }) {
  const f = useFormat()
  const ro = f.lang === 'ro'
  const today = useToday()
  const subs = useStore((s) => s.subscriptions)
  const { baseCurrency: base, rates } = useStore((s) => s.settings)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  // Only active, paid subscriptions can be "cancelled" in the simulation.
  const rows = useMemo(
    () =>
      subs
        .filter((s) => effectiveStatus(s, today) === 'active')
        .map((s) => ({ sub: s, monthly: monthlyCost(s, today, base, rates) }))
        .filter((r) => r.monthly > 0)
        .sort((a, b) => b.monthly - a.monthly),
    [subs, today, base, rates],
  )

  const total = rows.reduce((sum, r) => sum + r.monthly, 0)
  const saved = rows.filter((r) => selected.has(r.sub.id)).reduce((sum, r) => sum + r.monthly, 0)
  const after = total - saved
  const suggested = suggestedIds.filter((id) => rows.some((r) => r.sub.id === id))

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <Card aria-labelledby="savings-sim">
      <CardHeader
        id="savings-sim"
        title={
          <span className="flex items-center gap-2">
            <Calculator size={18} weight="bold" aria-hidden className="text-fg-2" />
            {ro ? 'Simulator de economii' : 'Savings simulator'}
          </span>
        }
        description={
          ro
            ? 'Bifează abonamentele la care te gândești să renunți și vezi imediat cât economisești. Nu se anulează nimic.'
            : 'Tick the subscriptions you are thinking of dropping and see right away how much you save. Nothing is cancelled.'
        }
      />

      {rows.length === 0 ? (
        <p className="px-5 pt-4 pb-5 text-sm text-fg-2">
          {ro ? 'Nu ai abonamente active cu cost.' : 'No active paid subscriptions.'}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-5 px-5 pt-4 pb-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          {/* Subscriptions to tick */}
          <div>
            <div className="mb-2 flex flex-wrap gap-2">
              {suggested.length > 0 && (
                <Button size="sm" variant="soft" onClick={() => setSelected(new Set(suggested))}>
                  {ro ? 'Selectează ce îți recomandăm' : 'Select our suggestions'}
                </Button>
              )}
              {selected.size > 0 && (
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                  {ro ? 'Resetează' : 'Reset'}
                </Button>
              )}
            </div>
            <ul className="flex flex-col gap-1">
              {rows.map(({ sub, monthly }) => {
                const on = selected.has(sub.id)
                return (
                  <li key={sub.id}>
                    <label
                      className={cn(
                        'flex cursor-pointer items-center gap-3 rounded-[10px] px-2 py-2 transition-colors',
                        on ? 'bg-good-soft' : 'hover:bg-surface-2',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => toggle(sub.id)}
                        className="peer sr-only"
                      />
                      <span
                        aria-hidden
                        className={cn(
                          'grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors peer-focus-visible:ring-[3px] peer-focus-visible:ring-accent-soft',
                          on ? 'border-good bg-good text-white' : 'border-line-strong bg-surface',
                        )}
                      >
                        {on && <Check size={12} weight="bold" />}
                      </span>
                      <ServiceLogo serviceId={sub.serviceId} name={sub.name} size={32} />
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            'block truncate text-sm font-medium',
                            on ? 'text-fg-2 line-through' : 'text-fg',
                          )}
                        >
                          {sub.name}
                        </span>
                        {sub.plan && <span className="block truncate text-[13px] text-fg-3">{sub.plan}</span>}
                      </span>
                      <span className="text-right text-sm font-medium text-fg tabular">
                        {f.baseMoney(monthly)}
                        <span className="block text-xs font-normal text-fg-3">{f.t.common.perMonth}</span>
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          </div>

          {/* Result */}
          <div
            aria-live="polite"
            className="flex h-fit flex-col gap-4 rounded-2xl bg-surface-2 p-5 lg:sticky lg:top-4"
          >
            <div>
              <p className="text-[13px] text-fg-3">{ro ? 'Ai economisi' : 'You would save'}</p>
              <p className="mt-1 text-3xl font-semibold tracking-tight text-good-text tabular">
                {f.baseMoney(saved)}
                <span className="ml-1 text-base font-normal text-fg-2">{f.t.common.perMonth}</span>
              </p>
              <p className="mt-1 text-sm text-fg-2 tabular">
                {ro ? 'adică' : 'that is'} {f.baseMoney(saved * 12, { decimals: 0 })}{' '}
                {ro ? 'pe an' : 'a year'}
              </p>
            </div>

            <div className="flex flex-col gap-2 text-[13px]">
              <CostBar label={ro ? 'Acum' : 'Now'} value={total} max={total} money={f.baseMoney} muted />
              <CostBar label={ro ? 'După' : 'After'} value={after} max={total} money={f.baseMoney} />
            </div>

            <p className="text-[13px] text-fg-3">
              {selected.size === 0
                ? ro
                  ? 'Bifează cel puțin un abonament.'
                  : 'Tick at least one subscription.'
                : ro
                  ? `${selected.size} din ${rows.length} abonamente selectate, ${f.pct(total > 0 ? saved / total : 0)} din costul lunar.`
                  : `${selected.size} of ${rows.length} subscriptions selected, ${f.pct(total > 0 ? saved / total : 0)} of the monthly cost.`}
            </p>
          </div>
        </div>
      )}
    </Card>
  )
}

function CostBar({
  label,
  value,
  max,
  money,
  muted,
}: {
  label: string
  value: number
  max: number
  money: (n: number) => string
  muted?: boolean
}) {
  return (
    <div>
      <div className="mb-1 flex justify-between">
        <span className="text-fg-3">{label}</span>
        <span className="font-medium text-fg tabular">{money(value)}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface">
        <div
          className={cn('h-full rounded-full transition-[width] duration-300', muted ? 'bg-fg-3/40' : 'bg-good')}
          style={{ width: `${max > 0 ? (value / max) * 100 : 0}%` }}
        />
      </div>
    </div>
  )
}