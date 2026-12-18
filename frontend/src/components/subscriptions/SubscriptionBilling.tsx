import { useEffect, useState } from 'react'
import { formatCompact } from '@subtrack/shared/money'
import { fromISO } from '@subtrack/shared/dates'
import type { Subscription } from '@subtrack/shared/types'
import { useFormat, useToday } from '../../hooks'
import { formatDate } from '../../i18n'
import { fetchPayments, fetchPriceHistory, type Payments, type PriceHistory } from '../../lib/api/subscriptionDetails'
import { useStore } from '../../store/store'
import { PriceChart } from '../charts/PriceChart'
import { Card, CardHeader } from '../ui/Card'
import { Button } from '../ui/Button'

export function SubscriptionBilling({ sub }: { sub: Subscription }) {
  const f = useFormat()
  const { t, lang } = f
  const ro = lang === 'ro'
  const today = useToday()
  const owner = useStore((s) => s.subscriptionOwnerId)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ sub: Subscription; history: PriceHistory; payments: Payments } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!owner) return
    const controller = new AbortController()
    setError('')
    setResult(null)
    void Promise.all([
      fetchPriceHistory(sub.id, owner, controller.signal),
      fetchPayments(sub.id, owner, controller.signal),
    ]).then(([history, payments]) => {
      if (!controller.signal.aborted) setResult({ sub, history, payments })
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'API error')
    })
    return () => controller.abort()
  }, [sub, owner, attempt, today])

  if (error) return <Card className="space-y-3 p-5"><p role="alert" className="text-sm text-bad-text">{error}</p><Button onClick={() => setAttempt((n) => n + 1)}>{ro ? 'Reîncearcă' : 'Retry'}</Button></Card>
  if (!result || result.sub !== sub) return <Card className="p-5"><p role="status" className="text-sm text-fg-2">{ro ? 'Se încarcă istoricul...' : 'Loading billing history...'}</p></Card>
  const { history, payments } = result
  const points = history.points.map((p) => ({ date: fromISO(p.date), amount: p.amount, plan: p.kind === 'plan' }))

  const paymentList = (items: Payments['upcoming'], empty: string) => items.length ? (
    <ul className="space-y-2.5">
      {items.map((payment) => (
        <li key={payment.date} className="flex items-center justify-between gap-3 text-sm">
          <span className="text-fg-2">{f.long(fromISO(payment.date))}</span>
          <span className="font-medium tabular">{f.money(payment.amount, payment.currency)}</span>
        </li>
      ))}
    </ul>
  ) : <p className="text-sm text-fg-3">{empty}</p>

  return (
    <>
      <Card aria-labelledby="detail-prices">
        <CardHeader id="detail-prices" title={t.detail.priceHistory} />
        <div className="p-5">
          {points.length > 1 ? (
            <PriceChart points={points} end={today}
              format={(v) => f.money(v, history.currency)}
              formatTick={(v) => formatCompact(v, lang)}
              formatDate={(d) => f.long(d)}
              formatAxisDate={(d) => formatDate(d, 'MMM yyyy', lang)}
              pctLabel={(r) => f.pct(r, { sign: true })}
              planLabel={t.detail.planChange} ariaLabel={t.prices.chartLabel(sub.name)} />
          ) : <p className="text-sm text-fg-3">{t.detail.priceHistoryEmpty}</p>}
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-fg-3"><tr><th className="py-2">{ro ? 'Data' : 'Date'}</th><th>{ro ? 'Preț' : 'Price'}</th><th>{ro ? 'Modificare' : 'Change'}</th></tr></thead>
              <tbody className="divide-y divide-line">
                {history.points.map((point) => {
                  const change = history.changes.find((item) => item.date === point.date)
                  return <tr key={point.date}><td className="py-2">{f.long(fromISO(point.date))}</td><td>{f.money(point.amount, history.currency)}</td><td>{change ? f.pct(change.pct, { sign: true }) : '—'}</td></tr>
                })}
              </tbody>
            </table>
          </div>
        </div>
      </Card>
      <Card aria-labelledby="detail-payments">
        <CardHeader id="detail-payments" title={ro ? 'Calendar de facturare' : 'Billing schedule'}
          description={ro ? 'Estimări pe baza recurenței; plățile nu sunt confirmate de bancă.' : 'Estimates based on recurrence; payments are not bank-confirmed.'} />
        <div className="grid gap-6 p-5 sm:grid-cols-2">
          <div><h3 className="mb-3 text-sm font-medium">{t.detail.upcoming}</h3>{paymentList(payments.upcoming, t.detail.noUpcoming)}</div>
          <div><h3 className="mb-3 text-sm font-medium">{ro ? 'Plăți trecute estimate' : 'Estimated past charges'}</h3>{paymentList(payments.past, t.detail.noPast)}</div>
        </div>
        <p className="border-t border-line p-5 text-sm text-fg-2">{ro ? 'Total istoric estimat: ' : 'Estimated historical total: '}{f.money(payments.totalPaid, payments.currency)}</p>
      </Card>
    </>
  )
}
