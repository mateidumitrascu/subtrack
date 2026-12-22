// FE4 - cerinta 3 (spending over 6 / 12 months and per year) and cerinta 9
// (period + category filters). All charts on the page follow the same global
// filters, so they stay in sync.
//
// Data: GET /api/analytics/trends and /api/analytics/by-category (BE4).
// The API has no category filter, so a filtered series is computed here from the
// user's subscriptions with the same shared functions the backend uses.

import { ChartBar, Table } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { AnalyticsFilters } from '../components/analytics/AnalyticsFilters'
import { AnalyticsError, AnalyticsLoading } from '../components/analytics/AnalyticsStatus'
import { ColumnChart, ColumnLegend, type ColumnDatum } from '../components/charts/ColumnChart'
import { categoryColor } from '../components/charts/Mini'
import { ServiceLogo } from '../components/ServiceLogo'
import { DeltaBadge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, CardHeader, PageHeader } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { useDocumentTitle, useFormat, useToday } from '../hooks'
import { capitalize, formatDate } from '../i18n'
import { getByCategory, getTrends } from '../lib/api/analytics'
import { useAnalytics } from '../lib/api/useAnalytics'
import { cn } from '../lib/cn'
import { useAnalyticsFilters } from '../store/analyticsFilters'
import { useStore } from '../store/store'
import { monthSeries, yearSeries } from '@subtrack/shared/analytics'
import { fromISO } from '@subtrack/shared/dates'
import { formatCompact } from '@subtrack/shared/money'
import { monthlyCost } from '@subtrack/shared/schedule'
import type { Currency } from '@subtrack/shared/types'

/** One column of the chart, whatever the source (API or local). */
interface Point {
  start: Date
  paid: number
  scheduled: number
  total: number
  /** Change from the previous period, as a ratio (0.1 = +10%); null when it was 0. */
  change: number | null
}

const ratio = (now: number, before: number) =>
  before === 0 ? (now === 0 ? 0 : null) : (now - before) / before

export function Statistics() {
  const f = useFormat()
  const { t, lang } = f
  const ro = lang === 'ro'
  const today = useToday()
  const subs = useStore((s) => s.subscriptions)
  const { baseCurrency: base, rates } = useStore((s) => s.settings)
  const { period, category, toggleCategory } = useAnalyticsFilters()
  const [asTable, setAsTable] = useState(false)
  useDocumentTitle(t.stats.title)

  const yearly = period === 'years'
  const months = period === 'years' ? 12 : period
  const trends = useAnalytics((signal) => getTrends(months, signal), [months])
  const cats = useAnalytics(getByCategory)

  // Chart series: from the API for "all", computed locally for one category.
  const series = useMemo((): { points: Point[]; currency: Currency } | null => {
    if (category === 'all') {
      const d = trends.data
      if (!d) return null
      const points: Point[] = yearly
        ? d.years.map((y, i) => ({
            start: fromISO(y.start),
            paid: y.paid,
            scheduled: y.scheduled,
            total: y.total,
            change: i > 0 ? ratio(y.total, d.years[i - 1].total) : null,
          }))
        : d.months.map((m) => ({
            start: fromISO(m.start),
            paid: m.paid,
            scheduled: m.scheduled,
            total: m.total,
            change: m.percentageChange === null ? null : m.percentageChange / 100,
          }))
      return { points, currency: d.currency }
    }
    const own = subs.filter((s) => s.category === category)
    // One extra bucket so the first visible period also has a comparison.
    const buckets = yearly
      ? yearSeries(own, today, base, rates, 3)
      : monthSeries(own, today, base, rates, months + 1)
    const points = buckets.map((b, i) => ({
      start: b.start,
      paid: b.paid,
      scheduled: b.scheduled,
      total: b.paid + b.scheduled,
      change: i > 0 ? ratio(b.paid + b.scheduled, buckets[i - 1].paid + buckets[i - 1].scheduled) : null,
    }))
    return { points: yearly ? points : points.slice(1), currency: base }
  }, [category, trends.data, yearly, subs, today, base, rates, months])

  // Per-subscription table follows the category filter too.
  const perSub = useMemo(() => {
    const rows = subs
      .filter((s) => category === 'all' || s.category === category)
      .map((s) => ({ s, monthly: monthlyCost(s, today, base, rates) }))
      .filter((x) => x.monthly > 0)
      .sort((a, b) => b.monthly - a.monthly)
    const total = rows.reduce((sum, r) => sum + r.monthly, 0)
    return { rows, total }
  }, [subs, category, today, base, rates])

  if (subs.length === 0) {
    return (
      <>
        <PageHeader title={t.stats.title} description={t.stats.subtitle} />
        <Card>
          <EmptyState icon={<ChartBar size={22} weight="bold" />} title={t.stats.empty} />
        </Card>
      </>
    )
  }

  const money = (v: number, decimals = 2) => f.money(v, series?.currency ?? base, { decimals })
  const points = series?.points ?? []
  const totals = points.map((p) => p.total)
  const sum = totals.reduce((a, b) => a + b, 0)
  const maxIndex = totals.length ? totals.indexOf(Math.max(...totals)) : -1
  const last = points[points.length - 1]
  const periodName = (d: Date) =>
    yearly ? formatDate(d, 'yyyy', lang) : capitalize(formatDate(d, 'LLLL yyyy', lang))

  const chartData: ColumnDatum[] = points.map((p) => ({
    key: p.start.toISOString(),
    label: yearly ? formatDate(p.start, 'yyyy', lang) : formatDate(p.start, 'LLL', lang).replace('.', ''),
    title: periodName(p.start),
    paid: p.paid,
    scheduled: p.scheduled,
  }))
  const hasScheduled = chartData.some((x) => x.scheduled > 0)
  const chartTitle = yearly
    ? t.stats.yearlyChart
    : ro
      ? `Cheltuieli pe lună, ultimele ${months} luni`
      : `Spending per month, last ${months} months`
  const categoryName = category === 'all' ? null : t.category[category]

  const loadingChart = category === 'all' && trends.loading && !trends.data
  const chartError = category === 'all' && trends.error && !trends.data

  return (
    <>
      <PageHeader title={t.stats.title} description={t.stats.subtitle} />

      <AnalyticsFilters
        categories={[
          ...(cats.data?.categories ?? []).map((c) => c.category),
          ...subs.filter((s) => monthlyCost(s, today, base, rates) > 0).map((s) => s.category),
        ]}
      />

      {/* KPI tiles for the selected period and category */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {yearly ? (
          <>
            <Kpi label={t.stats.thisYear} value={last ? money(last.total, 0) : '-'} hint={categoryName ?? undefined} />
            <Kpi
              label={t.stats.lastYear}
              value={points.length > 1 ? money(points[points.length - 2].total, 0) : '-'}
              hint={points.length > 1 ? periodName(points[points.length - 2].start) : undefined}
            />
            <Kpi label={ro ? 'Total pe 3 ani' : 'Total, 3 years'} value={money(sum, 0)} />
            <ChangeKpi label={ro ? 'Față de anul trecut' : 'Compared with last year'} change={last?.change ?? null} ro={ro} />
          </>
        ) : (
          <>
            <Kpi
              label={ro ? `Total pe ${months} luni` : `Total, ${months} months`}
              value={money(sum, 0)}
              hint={categoryName ?? undefined}
            />
            <Kpi
              label={t.stats.avgMonth}
              value={money(points.length ? sum / points.length : 0, 0)}
              hint={ro ? `ultimele ${months} luni` : `last ${months} months`}
            />
            <Kpi
              label={t.stats.maxMonth}
              value={maxIndex >= 0 ? money(totals[maxIndex], 0) : '-'}
              hint={maxIndex >= 0 ? periodName(points[maxIndex].start) : undefined}
            />
            <ChangeKpi label={ro ? 'Față de luna trecută' : 'Compared with last month'} change={last?.change ?? null} ro={ro} />
          </>
        )}
      </div>

      {/* Spending over time */}
      <Card className="mt-4" aria-labelledby="stats-chart">
        <CardHeader
          id="stats-chart"
          title={chartTitle}
          description={categoryName ?? (ro ? 'Toate categoriile' : 'All categories')}
          action={
            <div className="flex items-center gap-4">
              {hasScheduled && !asTable && (
                <div className="hidden sm:block">
                  <ColumnLegend paid={t.stats.paid} scheduled={t.stats.scheduled} />
                </div>
              )}
              <Button size="sm" variant="secondary" onClick={() => setAsTable((v) => !v)}>
                {asTable ? (
                  <ChartBar size={15} weight="bold" aria-hidden />
                ) : (
                  <Table size={15} weight="bold" aria-hidden />
                )}
                {asTable ? t.common.showChart : t.common.showTable}
              </Button>
            </div>
          }
        />
        {loadingChart ? (
          <AnalyticsLoading lines={4} />
        ) : chartError ? (
          <AnalyticsError message={trends.error!} onRetry={trends.reload} />
        ) : (
          <div className="px-3 pt-4 pb-4 sm:px-5">
            {asTable ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-fg-3">
                      <th scope="col" className="py-2 pr-3 font-medium">{t.stats.colPeriod}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{t.stats.paid}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{t.stats.scheduled}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{t.common.total}</th>
                      <th scope="col" className="py-2 pl-3 text-right font-medium">
                        {ro ? 'Variație' : 'Change'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {points.map((p) => (
                      <tr key={p.start.toISOString()}>
                        <th scope="row" className="py-2 pr-3 text-left font-normal text-fg">{periodName(p.start)}</th>
                        <td className="px-3 py-2 text-right text-fg-2 tabular">{money(p.paid)}</td>
                        <td className="px-3 py-2 text-right text-fg-2 tabular">
                          {p.scheduled > 0 ? money(p.scheduled) : '-'}
                        </td>
                        <td className="px-3 py-2 text-right font-medium text-fg tabular">{money(p.total)}</td>
                        <td className="py-2 pl-3 text-right text-fg-3 tabular">
                          {p.change === null ? '-' : f.pct(p.change, { sign: true })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <ColumnChart
                data={chartData}
                height={280}
                format={(v) => money(v)}
                formatTick={(v) => formatCompact(v, lang)}
                labels={{ paid: t.stats.paid, scheduled: t.stats.scheduled, total: t.common.total }}
                ariaLabel={chartTitle}
              />
            )}
          </div>
        )}
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-5">
        {/* Categories: clicking one filters the whole page */}
        <Card className="self-start lg:col-span-2" aria-labelledby="stats-cat">
          <CardHeader
            id="stats-cat"
            title={t.stats.byCategory}
            description={ro ? 'Click pe o categorie ca să filtrezi pagina' : 'Click a category to filter the page'}
          />
          {cats.loading && !cats.data ? (
            <AnalyticsLoading lines={3} />
          ) : cats.error && !cats.data ? (
            <AnalyticsError message={cats.error} onRetry={cats.reload} />
          ) : (
            <ul className="flex flex-col gap-1 px-3 pt-3 pb-4">
              {(cats.data?.categories ?? []).map((c) => {
                const max = Math.max(1, ...(cats.data?.categories ?? []).map((x) => x.monthly))
                const on = category === c.category
                const dimmed = category !== 'all' && !on
                return (
                  <li key={c.category}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleCategory(c.category)}
                      className={cn(
                        'grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 rounded-[10px] px-2 py-2 text-left transition-[background-color,opacity]',
                        on ? 'bg-surface-2' : 'hover:bg-surface-2',
                        dimmed && 'opacity-45',
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2 text-sm text-fg">
                        <span
                          aria-hidden
                          className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
                          style={{ background: categoryColor(c.category) }}
                        />
                        <span className="truncate">{t.category[c.category]}</span>
                      </span>
                      <span className="text-right text-sm whitespace-nowrap">
                        <span className="font-medium text-fg tabular">
                          {f.money(c.monthly, cats.data!.currency)}
                        </span>
                        <span className="ml-2 text-fg-3 tabular">{f.pct(c.share)}</span>
                      </span>
                      <span className="col-span-2 h-2">
                        <span
                          className="block h-full rounded-r-[4px]"
                          style={{
                            width: `${Math.max(1.5, (c.monthly / max) * 100)}%`,
                            background: categoryColor(c.category),
                          }}
                        />
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        {/* Per subscription */}
        <Card className="lg:col-span-3" aria-labelledby="stats-subs">
          <CardHeader id="stats-subs" title={t.stats.bySub} description={categoryName ?? undefined} />
          <div className="overflow-x-auto px-5 pt-3 pb-4">
            {perSub.rows.length === 0 ? (
              <p className="py-2 text-sm text-fg-3">
                {ro ? 'Niciun abonament activ în această categorie.' : 'No active subscription in this category.'}
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-fg-3">
                    <th scope="col" className="py-2 pr-3 font-medium">{t.stats.colName}</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">{t.stats.colMonthly}</th>
                    <th scope="col" className="hidden px-3 py-2 text-right font-medium sm:table-cell">
                      {t.stats.colYearly}
                    </th>
                    <th scope="col" className="py-2 pl-3 text-right font-medium">{t.stats.colShare}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {perSub.rows.map(({ s, monthly }) => (
                    <tr key={s.id}>
                      <th scope="row" className="py-2 pr-3 text-left font-normal">
                        <Link to={`/app/subscriptions/${s.id}`} className="flex items-center gap-2.5 text-fg hover:underline">
                          <ServiceLogo serviceId={s.serviceId} name={s.name} size={24} />
                          <span className="truncate">{s.name}</span>
                        </Link>
                      </th>
                      <td className="px-3 py-2 text-right whitespace-nowrap text-fg tabular">{f.baseMoney(monthly)}</td>
                      <td className="hidden px-3 py-2 text-right whitespace-nowrap text-fg-2 tabular sm:table-cell">
                        {f.baseMoney(monthly * 12)}
                      </td>
                      <td className="py-2 pl-3 text-right text-fg-3 tabular">
                        {f.pct(perSub.total > 0 ? monthly / perSub.total : 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>
      </div>
    </>
  )
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="p-5">
      <p className="text-sm font-medium text-fg-2">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-fg tabular">{value}</p>
      {hint && <p className="mt-1 truncate text-[13px] text-fg-3">{hint}</p>}
    </Card>
  )
}

function ChangeKpi({ label, change, ro }: { label: string; change: number | null; ro: boolean }) {
  return (
    <Card className="p-5">
      <p className="text-sm font-medium text-fg-2">{label}</p>
      <div className="mt-2.5">
        {change === null ? (
          <p className="text-sm text-fg-3">{ro ? 'Fără date de comparat' : 'Nothing to compare'}</p>
        ) : change === 0 ? (
          <p className="text-2xl font-semibold tracking-tight text-fg">{ro ? 'La fel' : 'Same'}</p>
        ) : (
          <DeltaBadge pct={change} className="text-base" />
        )}
      </div>
    </Card>
  )
}