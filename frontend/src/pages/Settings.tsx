import { useState, type FormEvent } from 'react'
import type {
  Lang,
  ThemePref,
  Currency,
} from '@subtrack/shared/types'

import {
  CURRENCIES,
  REMINDER_OPTIONS,
} from '@subtrack/shared/types'

import { Button } from '../components/ui/Button'
import { Card, CardHeader, PageHeader } from '../components/ui/Card'
import { Field, Input } from '../components/ui/Field'
import { Segmented } from '../components/ui/Segmented'
import { Switch } from '../components/ui/Switch'

import { useDocumentTitle, useFormat } from '../hooks'
import { useStore } from '../store/store'
import { useAuth } from '../store/auth'
import { updateProfile } from '../lib/profile'

import { BudgetSettingsCard } from '../components/auth/BudgetSettingsCard'

export function SettingsPage() {
  const { t, lang } = useFormat()
  const ro = lang === 'ro'

  const settings = useStore((s) => s.settings)
  const update = useStore((s) => s.updateSettings)

  const user = useAuth((s) => s.user)
  const signOut = useAuth((s) => s.signOut)

  const [rateEUR, setRateEUR] = useState(
    String(settings.rates.EUR),
  )

  const [rateUSD, setRateUSD] = useState(
    String(settings.rates.USD),
  )

  const [saving, setSaving] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const busy = saving || loggingOut

  useDocumentTitle(t.settings.title)

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()

    if (!user || busy) return

    setError('')
    setSuccess('')

    const current = useStore.getState().settings
    const name = current.userName.trim()

    const EUR = Number(rateEUR.replace(',', '.'))
    const USD = Number(rateUSD.replace(',', '.'))

    if (name.length < 2 || name.length > 100) {
      setError(
        ro
          ? 'Numele trebuie să aibă între 2 și 100 de caractere.'
          : 'Name must contain between 2 and 100 characters.',
      )
      return
    }

    if (
      !Number.isFinite(EUR) ||
      !Number.isFinite(USD) ||
      EUR <= 0 ||
      USD <= 0
    ) {
      setError(
        ro
          ? 'Introdu cursuri valutare valide.'
          : 'Enter valid exchange rates.',
      )
      return
    }

    const nextSettings = {
      ...current,
      userName: name,
      rates: { EUR, USD },
    }

    setSaving(true)

    try {
      await updateProfile(user.id, nextSettings)

      update(nextSettings)

      setSuccess(
        ro
          ? 'Modificările au fost salvate.'
          : 'Changes saved successfully.',
      )
    } catch {
      setError(
        ro
          ? 'Salvarea nu a reușit.'
          : 'Unable to save your profile.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function logout() {
    if (busy) return

    setLoggingOut(true)
    setError('')
    setSuccess('')

    try {
      await signOut()
    } catch {
      setError(
        ro
          ? 'Deconectarea nu a reușit.'
          : 'Unable to sign out.',
      )
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <>
      <PageHeader
        title={t.settings.title}
        description={t.settings.subtitle}
      />

      <form
        onSubmit={save}
        className="grid max-w-3xl gap-4"
      >
        <Card>
          <CardHeader title={t.settings.profile} />

          <div className="grid gap-5 p-5 sm:grid-cols-2">
            <Field id="set-name" label={t.settings.name}>
              <Input
                id="set-name"
                value={settings.userName}
                maxLength={100}
                disabled={busy}
                onChange={(e) => {
                  update({ userName: e.target.value })
                  setSuccess('')
                }}
              />
            </Field>

            <Field id="set-email" label={t.settings.email}>
              <Input
                id="set-email"
                type="email"
                value={user?.email ?? ''}
                readOnly
              />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title={t.settings.prefs} />

          <div className="flex flex-col gap-5 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm font-medium text-fg">
                {t.settings.language}
              </span>

              <Segmented<Lang>
                label={t.settings.language}
                value={settings.lang}
                onChange={(value) => {
                  if (!busy) update({ lang: value })
                }}
                options={[
                  { value: 'ro', label: 'Română' },
                  { value: 'en', label: 'English' },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
              <span className="text-sm font-medium text-fg">
                {t.settings.theme}
              </span>

              <Segmented<ThemePref>
                label={t.settings.theme}
                value={settings.theme}
                onChange={(value) => {
                  if (!busy) update({ theme: value })
                }}
                options={[
                  {
                    value: 'system',
                    label: t.settings.themeSystem,
                  },
                  {
                    value: 'light',
                    label: t.settings.themeLight,
                  },
                  {
                    value: 'dark',
                    label: t.settings.themeDark,
                  },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
              <span className="text-sm font-medium text-fg">
                {t.settings.baseCurrency}
              </span>

              <Segmented<Currency>
                label={t.settings.baseCurrency}
                value={settings.baseCurrency}
                onChange={(value) => {
                  if (!busy) {
                    update({ baseCurrency: value })
                    setSuccess('')
                  }
                }}
                options={CURRENCIES.map((value) => ({
                  value,
                  label: value,
                }))}
              />
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-line pt-5">
              <Field id="rate-eur" label="1 EUR (RON)">
                <Input
                  id="rate-eur"
                  inputMode="decimal"
                  value={rateEUR}
                  disabled={busy}
                  onChange={(e) => {
                    setRateEUR(e.target.value)
                    setSuccess('')
                  }}
                />
              </Field>

              <Field id="rate-usd" label="1 USD (RON)">
                <Input
                  id="rate-usd"
                  inputMode="decimal"
                  value={rateUSD}
                  disabled={busy}
                  onChange={(e) => {
                    setRateUSD(e.target.value)
                    setSuccess('')
                  }}
                />
              </Field>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-line pt-5">
              <span id="student-label" className="text-sm text-fg">
                {t.settings.student}
              </span>

              <Switch
                checked={settings.isStudent}
                labelledBy="student-label"
                disabled={busy}
                onChange={(value) => {
                  update({ isStudent: value })
                  setSuccess('')
                }}
              />
            </div>
          </div>
        </Card>

        <BudgetSettingsCard />

        <Card>
          <CardHeader
            title={t.settings.notif}
            description={
              ro
                ? 'Preferințele pentru notificări.'
                : 'Notification preferences.'
            }
          />

          <div className="flex flex-col gap-5 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-fg">
                {t.settings.defaultReminder}
              </span>

              <Segmented<number>
                label={t.settings.defaultReminder}
                value={settings.defaultReminderDays}
                onChange={(value) => {
                  if (!busy) {
                    update({ defaultReminderDays: value })
                    setSuccess('')
                  }
                }}
                options={REMINDER_OPTIONS.map((value) => ({
                  value,
                  label: t.form.reminderOption(value),
                }))}
              />
            </div>

            {([
              ['email', t.settings.emailChannel],
              ['push', t.settings.push],
              ['digest', t.settings.digest],
            ] as const).map(([channel, label]) => (
              <div
                key={channel}
                className="flex items-center justify-between gap-3 border-t border-line pt-5"
              >
                <span
                  id={`channel-${channel}`}
                  className="text-sm text-fg"
                >
                  {label}
                </span>

                <Switch
                  checked={settings.channels[channel]}
                  labelledBy={`channel-${channel}`}
                  disabled={busy}
                  onChange={(value) => {
                    update({
                      channels: {
                        ...useStore.getState().settings.channels,
                        [channel]: value,
                      },
                    })

                    setSuccess('')
                  }}
                />
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader
            title={ro ? 'Contul meu' : 'My account'}
          />

          <div className="flex flex-col gap-4 p-5">
            {error && (
              <p
                role="alert"
                className="rounded-[10px] border border-bad bg-bad-soft p-3 text-sm text-bad-text"
              >
                {error}
              </p>
            )}

            {success && (
              <p role="status" className="text-sm text-emerald-500">
                {success}
              </p>
            )}

            <div className="flex flex-wrap gap-3">
              <Button
                type="submit"
                variant="primary"
                disabled={busy || !user}
              >
                {saving
                  ? ro ? 'Se salvează...' : 'Saving...'
                  : ro ? 'Salvează modificările' : 'Save changes'}
              </Button>

              <Button
                type="button"
                variant="secondary"
                disabled={busy || !user}
                onClick={logout}
              >
                {loggingOut
                  ? ro ? 'Se deconectează...' : 'Signing out...'
                  : ro ? 'Deconectare' : 'Sign out'}
              </Button>
            </div>

            <p className="text-xs text-fg-3">
              {ro
                ? 'Tema este salvată local. Preferințele contului sunt salvate prin butonul de mai sus.'
                : 'Theme is stored locally. Account preferences are saved using the button above.'}
            </p>
          </div>
        </Card>
      </form>
    </>
  )
}