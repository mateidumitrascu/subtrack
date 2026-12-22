// FE4: Financial Efficiency Score (0-100), proposed by BE4.
// Data: GET /api/analytics/efficiency. Each criterion is shown with its points,
// so the user can see why the score is what it is.

import { useFormat } from '../../hooks'
import { getEfficiency, type EfficiencyCriterion } from '../../lib/api/analytics'
import { useAnalytics } from '../../lib/api/useAnalytics'
import { cn } from '../../lib/cn'
import { Card, CardHeader } from '../ui/Card'
import { AnalyticsError, AnalyticsLoading } from './AnalyticsStatus'

const LABELS: Record<EfficiencyCriterion['key'], { ro: string; en: string; naRo: string; naEn: string }> = {
  budget: {
    ro: 'Încadrare în buget',
    en: 'Within budget',
    naRo: 'nu ai setat un buget',
    naEn: 'no budget set',
  },
  usage: {
    ro: 'Abonamente folosite des',
    en: 'Subscriptions you use',
    naRo: 'nu ai abonamente active',
    naEn: 'no active subscriptions',
  },
  redundancy: {
    ro: 'Fără servicii duplicate',
    en: 'No duplicate services',
    naRo: 'nu ai abonamente active',
    naEn: 'no active subscriptions',
  },
  optimization: {
    ro: 'Plată anuală unde e mai ieftin',
    en: 'Yearly billing where cheaper',
    naRo: 'nu ai introdus oferte anuale',
    naEn: 'no yearly offers entered',
  },
  trials: {
    ro: 'Perioade de probă sub control',
    en: 'Trials under control',
    naRo: 'nu ai perioade de probă',
    naEn: 'no free trials',
  },
}

type Tone = 'good' | 'warn' | 'bad'
const toneOf = (score: number): Tone => (score >= 75 ? 'good' : score >= 50 ? 'warn' : 'bad')

export function EfficiencyCard() {
  const f = useFormat()
  const ro = f.lang === 'ro'
  const { data, loading, error, reload } = useAnalytics(getEfficiency)

  return (
    <Card aria-labelledby="dash-efficiency">
      <CardHeader
        id="dash-efficiency"
        title={ro ? 'Scor de eficiență' : 'Efficiency score'}
        description={ro ? 'Cât de bine îți gestionezi abonamentele' : 'How well you manage your subscriptions'}
      />

      {loading && !data ? (
        <AnalyticsLoading lines={3} />
      ) : error && !data ? (
        <AnalyticsError message={error} onRetry={reload} />
      ) : !data || data.score === null ? (
        <p className="px-5 pt-4 pb-5 text-sm text-fg-2">
          {ro
            ? 'Adaugă abonamente sau setează un buget ca să primești un scor.'
            : 'Add subscriptions or set a budget to get a score.'}
        </p>
      ) : (
        <div className="px-5 pt-3 pb-5">
          <div className="flex items-center gap-4">
            <ScoreRing score={data.score} />
            <div>
              <p className={cn('text-sm font-semibold', TONE_TEXT[toneOf(data.score)])}>
                {verdict(data.score, ro)}
              </p>
              <p className="mt-0.5 text-[13px] text-fg-3">
                {ro ? 'Scor orientativ, din 100.' : 'Indicative score, out of 100.'}
              </p>
            </div>
          </div>

          <ul className="mt-4 flex flex-col gap-2.5">
            {data.criteria.map((c) => {
              const label = LABELS[c.key]
              const share = c.points === null ? 0 : c.points / c.weight
              return (
                <li key={c.key} className={cn(!c.applicable && 'opacity-55')}>
                  <div className="flex justify-between gap-3 text-[13px]">
                    <span className="truncate text-fg-2">{ro ? label.ro : label.en}</span>
                    <span className="shrink-0 text-fg-3 tabular">
                      {c.applicable && c.points !== null
                        ? `${Math.round(c.points)}/${c.weight}`
                        : ro
                          ? label.naRo
                          : label.naEn}
                    </span>
                  </div>
                  {c.applicable && (
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div
                        className={cn('h-full rounded-full', TONE_BG[toneOf(share * 100)])}
                        style={{ width: `${share * 100}%` }}
                      />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Card>
  )
}

const TONE_TEXT: Record<Tone, string> = { good: 'text-good-text', warn: 'text-warn-text', bad: 'text-bad-text' }
const TONE_BG: Record<Tone, string> = { good: 'bg-good', warn: 'bg-warn', bad: 'bg-bad' }
const TONE_VAR: Record<Tone, string> = { good: 'var(--good)', warn: 'var(--warn)', bad: 'var(--bad)' }

function verdict(score: number, ro: boolean) {
  if (score >= 85) return ro ? 'Excelent' : 'Excellent'
  if (score >= 70) return ro ? 'Bine' : 'Good'
  if (score >= 50) return ro ? 'Se poate îmbunătăți' : 'Room to improve'
  return ro ? 'Atenție la cheltuieli' : 'Watch your spending'
}

function ScoreRing({ score }: { score: number }) {
  const size = 72
  const r = 30
  const c = 2 * Math.PI * r
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={7} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={TONE_VAR[toneOf(score)]}
          strokeWidth={7}
          strokeLinecap="round"
          strokeDasharray={`${(score / 100) * c} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-xl font-semibold tracking-tight text-fg tabular">
        {score}
      </span>
    </div>
  )
}