import {
  ArrowLeft,
  Pause,
  PencilSimple,
  Play,
  Prohibit,
  Trash,
  WarningCircle,
} from '@phosphor-icons/react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { SubscriptionBilling } from '../components/subscriptions/SubscriptionBilling'
import { categoryColor } from '../components/charts/Mini'
import { RecommendationCard } from '../components/RecommendationCard'
import { ServiceLogo } from '../components/ServiceLogo'
import { StatusBadge } from '../components/ui/Badge'
import { Button, ButtonLink, IconButton } from '../components/ui/Button'
import { Card, CardHeader } from '../components/ui/Card'
import { ConfirmDialog } from '../components/ui/Dialog'
import { EmptyState } from '../components/ui/EmptyState'
import { useDocumentTitle, useFormat, useRecommendations, useToday } from '../hooks'
import { fromISO } from '@subtrack/shared/dates'
import { currentTerms, effectiveStatus, monthlyIn } from '@subtrack/shared/schedule'
import type { Subscription } from '@subtrack/shared/types'
import { useStore } from '../store/store'
import { useUI } from '../store/ui'

export function SubscriptionDetail() {
  const { id } = useParams()
  const sub = useStore((s) => s.subscriptions.find((x) => x.id === id))
  const busy = useStore((s) => s.mutationPending)
  const f = useFormat()
  const { t } = f
  useDocumentTitle(sub?.name ?? t.nav.subscriptions)

  if (!sub && busy) return <p role="status">{f.lang === 'ro' ? 'Se salvează...' : 'Saving...'}</p>
  if (!sub) {
    return (
      <Card className="mt-2">
        <EmptyState
          icon={<WarningCircle size={22} weight="bold" />}
          title={t.detail.notFound}
          actions={
            <ButtonLink to="/app/subscriptions" variant="secondary">
              <ArrowLeft size={16} weight="bold" aria-hidden />
              {t.detail.back}
            </ButtonLink>
          }
        />
      </Card>
    )
  }
  return <Detail key={sub.id} sub={sub} />
}

function Detail({ sub }: { sub: Subscription }) {
  const f = useFormat()
  const { t } = f
  const today = useToday()
  const navigate = useNavigate()
  const { baseCurrency: base, rates } = useStore((s) => s.settings)
  const store = useStore.getState()
  const busy = useStore((s) => s.mutationPending)
  const openEdit = useUI((s) => s.openEdit)
  const toast = useUI((s) => s.toast)
  const { recs } = useRecommendations()
  const [confirm, setConfirm] = useState<'delete' | 'cancel' | null>(null)

  const status = effectiveStatus(sub, today)
  const terms = currentTerms(sub, today)
  const monthly = status === 'active' || status === 'trial' ? monthlyIn(terms.price, terms.cycle, sub.currency, base, rates) : 0
  const myRecs = recs.filter((r) => r.sub.id === sub.id)

  const since = fromISO(sub.createdAt)
  const snapshot = () => structuredClone(sub)
  const undoable = (message: string, before: Subscription) =>
    toast({
      message,
      action: { label: t.common.undo, run: () => {
        void store.restoreSubscription(before).catch((error: unknown) => toast({ message: String(error) }))
      } },
    })

  async function perform(action: 'pause' | 'resume' | 'cancel' | 'delete') {
    const before = snapshot()
    try {
      if (action === 'delete') {
        const removed = await store.deleteSubscription(sub.id)
        if (removed) {
          navigate('/app/subscriptions')
          undoable(t.detail.toastDeleted(sub.name), removed)
        }
      } else {
        const commands = { pause: store.pauseSubscription, resume: store.resumeSubscription, cancel: store.cancelSubscription }
        const messages = { pause: t.detail.toastPaused, resume: t.detail.toastResumed, cancel: t.detail.toastCancelled }
        await commands[action](sub.id)
        undoable(messages[action](sub.name), before)
      }
    } catch (error) {
      toast({ message: String(error) })
    }
  }

  const noNext = status === 'cancelled' || status === 'paused' || !terms.next
  const facts: Array<{ label: string; value: ReactNode }> = [
    {
      label: t.detail.price,
      value: (
        <>
          {f.money(terms.price, sub.currency)}
          <span className="text-fg-3">/{t.per[terms.cycle]}</span>
        </>
      ),
    },
    { label: t.detail.billing, value: t.cycle[terms.cycle] },
    {
      label: status === 'trial' ? t.detail.trialEnds : t.detail.nextPayment,
      value:
        noNext || !terms.next ? (
          <span className="text-fg-3">{t.subs.noNext}</span>
        ) : (
          <>
            {f.short(terms.next)}
            <span className="text-fg-3"> · {f.rel(terms.next)}</span>
          </>
        ),
    },
    { label: t.detail.monthlyEq, value: f.baseMoney(monthly) },
    { label: t.detail.yearlyEq, value: f.baseMoney(monthly * 12) },
    { label: t.detail.since, value: f.long(since) },
    {
      label: t.detail.paymentMethod,
      value: sub.paymentMethod ?? <span className="text-fg-3">{t.detail.notSet}</span>,
    },
    { label: t.detail.reminder, value: t.detail.reminderValue(sub.reminderDays) },
    { label: t.detail.usage, value: t.usage[sub.usage] },
    {
      label: t.detail.category,
      value: (
        <span className="inline-flex items-center gap-2">
          <span
            aria-hidden
            className="h-2.5 w-2.5 rounded-[3px]"
            style={{ background: categoryColor(sub.category) }}
          />
          {t.category[sub.category]}
        </span>
      ),
    },
  ]

  return (
    <>
      <Link
        to="/app/subscriptions"
        className="mb-5 inline-flex items-center gap-1.5 rounded-[8px] text-sm text-fg-2 hover:text-fg"
      >
        <ArrowLeft size={15} weight="bold" aria-hidden />
        {t.detail.back}
      </Link>

      <header className="mb-6 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <ServiceLogo serviceId={sub.serviceId} name={sub.name} size={56} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl font-semibold tracking-tight text-fg md:text-[28px]">
                {sub.name}
              </h1>
              <StatusBadge status={status} showActive />
            </div>
            <p className="mt-0.5 text-sm text-fg-2">
              {[sub.plan, f.money(terms.price, sub.currency) + '/' + t.per[terms.cycle]]
                .filter(Boolean)
                .join(', ')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2" aria-label={t.detail.actions}>
          <Button variant="secondary" disabled={busy} onClick={() => openEdit(sub.id)}>
            <PencilSimple size={16} weight="bold" aria-hidden />
            {t.common.edit}
          </Button>
          {status === 'paused' ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void perform('resume')}
            >
              <Play size={16} weight="bold" aria-hidden />
              {t.common.resume}
            </Button>
          ) : status === 'active' ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void perform('pause')}
            >
              <Pause size={16} weight="bold" aria-hidden />
              {t.common.pause}
            </Button>
          ) : null}
          {status !== 'cancelled' && (
            <Button variant="secondary" disabled={busy} onClick={() => setConfirm('cancel')}>
              <Prohibit size={16} weight="bold" aria-hidden />
              {t.common.cancelSub}
            </Button>
          )}
          <IconButton
            label={t.common.delete}
            variant="ghostDanger"
            disabled={busy}
            onClick={() => setConfirm('delete')}
          >
            <Trash size={18} weight="bold" />
          </IconButton>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Card className="p-5">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
              {facts.map(({ label, value }) => (
                <div key={label} className="min-w-0">
                  <dt className="text-[13px] text-fg-3">{label}</dt>
                  <dd className="mt-0.5 text-sm font-medium text-fg tabular">{value}</dd>
                </div>
              ))}
            </dl>
          </Card>

          <SubscriptionBilling sub={sub} />
        </div>

        <div className="flex flex-col gap-4">
          {myRecs.length > 0 && (
            <section aria-labelledby="detail-tips" className="flex flex-col gap-3">
              <h2 id="detail-tips" className="px-1 text-[15px] font-semibold text-fg">
                {t.detail.tips}
              </h2>
              {myRecs.map((r) => (
                <RecommendationCard key={r.id} rec={r} compact />
              ))}
            </section>
          )}
          <Card aria-labelledby="detail-notes">
            <CardHeader id="detail-notes" title={t.detail.notes} />
            <p className="px-5 pt-2 pb-5 text-sm leading-relaxed whitespace-pre-line text-fg-2">
              {sub.notes || <span className="text-fg-3">{t.detail.notSet}</span>}
            </p>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirm === 'cancel'}
        onClose={() => setConfirm(null)}
        title={t.detail.confirmCancel(sub.name)}
        description={t.detail.confirmCancelBody}
        confirmLabel={t.common.cancelSub}
        onConfirm={() => void perform('cancel')}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        title={t.detail.confirmDelete(sub.name)}
        description={t.detail.confirmDeleteBody}
        confirmLabel={t.common.delete}
        onConfirm={() => void perform('delete')}
      />
    </>
  )
}

