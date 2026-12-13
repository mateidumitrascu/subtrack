
import { useEffect, useState } from 'react'
import {
  CURRENCIES,
  type Currency,
} from '@subtrack/shared/types'

import { supabase } from '../../lib/supabase'
import { validateBudget } from '../../lib/budgetValidation'
import { useAuth } from '../../store/auth'
import { useStore } from '../../store/store'
import { useI18n } from '../../i18n'

import { Card, CardHeader } from '../ui/Card'
import { Button } from '../ui/Button'
import { Field, Input, describedBy } from '../ui/Field'
import { Segmented } from '../ui/Segmented'

export function BudgetSettingsCard() {
  const { lang } = useI18n()
  const ro = lang === 'ro'

  const userId = useAuth((s) => s.user?.id)
  const baseCurrency = useStore(
    (s) => s.settings.baseCurrency,
  )

  const [amount, setAmount] = useState('')
  const [currency, setCurrency] =
    useState<Currency>(baseCurrency)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)

  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false

    async function loadBudget() {
      if (!userId) return

      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('monthly_budget, budget_currency')
          .eq('id', userId)
          .single()

        if (cancelled) return

        if (error) throw error

        setAmount(
          data.monthly_budget === null
            ? ''
            : String(data.monthly_budget),
        )

        setCurrency(
          data.budget_currency ??
          useStore.getState().settings.baseCurrency,
        )
      } catch {
        if (!cancelled) {
          setLoadFailed(true)
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    void loadBudget()

    return () => {
      cancelled = true
    }
  }, [userId, attempt])

  async function saveBudget() {
    if (
      !userId ||
      loading ||
      saving ||
      loadFailed
    ) {
      return
    }

    setError('')
    setSuccess('')

    const result = validateBudget(amount, ro)

    if (!result.valid) {
      setError(result.error)
      return
    }

    setSaving(true)

    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          monthly_budget: result.value,
          budget_currency:
            result.value === null ? null : currency,
        })
        .eq('id', userId)
        .select('id')
        .single()

      if (error) throw error

      setAmount(
        result.value === null
          ? ''
          : String(result.value),
      )

      setSuccess(
        result.value === null
          ? ro
            ? 'Bugetul a fost eliminat.'
            : 'Your budget has been removed.'
          : ro
            ? 'Bugetul a fost salvat.'
            : 'Your budget has been saved.',
      )
    } catch {
      setError(
        ro
          ? 'Bugetul nu a putut fi salvat. Încearcă din nou.'
          : 'Unable to save your budget. Please try again.',
      )
    } finally {
      setSaving(false)
    }
  }

  function retry() {
    setLoading(true)
    setLoadFailed(false)
    setError('')
    setSuccess('')
    setAttempt((value) => value + 1)
  }

  return (
    <Card>
      <CardHeader
        title={ro ? 'Buget lunar' : 'Monthly budget'}
        description={
          ro
            ? 'Stabilește suma maximă pe care dorești să o cheltuiești lunar pe abonamente.'
            : 'Set how much you want to spend on subscriptions each month.'
        }
      />

      <div className="flex flex-col gap-4 p-5">
        {loading ? (
          <p role="status" className="text-sm text-fg-2">
            {ro
              ? 'Se încarcă bugetul...'
              : 'Loading budget...'}
          </p>
        ) : loadFailed ? (
          <>
            <p
              role="alert"
              className="text-sm text-bad-text"
            >
              {ro
                ? 'Bugetul nu a putut fi încărcat.'
                : 'Unable to load your budget.'}
            </p>

            <Button
              type="button"
              variant="secondary"
              onClick={retry}
            >
              {ro ? 'Încearcă din nou' : 'Try again'}
            </Button>
          </>
        ) : (
          <>
            <Field
              id="monthly-budget"
              label={
                ro ? 'Valoare lunară' : 'Monthly amount'
              }
              error={error}
            >
              <Input
                id="monthly-budget"
                type="text"
                inputMode="decimal"
                placeholder="300"
                value={amount}
                disabled={saving}
                invalid={Boolean(error)}
                {...describedBy('monthly-budget', error)}
                onChange={(event) => {
                  setAmount(event.target.value)
                  setError('')
                  setSuccess('')
                }}
              />
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm font-medium text-fg">
                {ro
                  ? 'Moneda bugetului'
                  : 'Budget currency'}
              </span>

              <Segmented<Currency>
                label={
                  ro
                    ? 'Moneda bugetului'
                    : 'Budget currency'
                }
                value={currency}
                onChange={(value) => {
                  if (!saving) {
                    setCurrency(value)
                    setError('')
                    setSuccess('')
                  }
                }}
                options={CURRENCIES.map((value) => ({
                  value,
                  label: value,
                }))}
              />
            </div>

            <p className="text-xs text-fg-3">
              {ro
                ? 'Lasă câmpul gol și salvează dacă dorești să elimini bugetul.'
                : 'Leave the amount empty and save to remove your budget.'}
            </p>

            {success && (
              <p
                role="status"
                className="text-sm text-emerald-500"
              >
                {success}
              </p>
            )}

            <Button
              type="button"
              variant="primary"
              disabled={saving || !userId}
              onClick={saveBudget}
            >
              {saving
                ? ro
                  ? 'Se salvează...'
                  : 'Saving...'
                : ro
                  ? 'Salvează bugetul'
                  : 'Save budget'}
            </Button>
          </>
        )}
      </div>
    </Card>
  )
}
