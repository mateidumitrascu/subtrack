import { useEffect, useState, type ReactNode } from 'react'
import { DEFAULT_SETTINGS } from '@subtrack/shared/seed'
import { getProfile, profileToSettings } from '../../lib/profile'
import { useStore } from '../../store/store'
import { useAuth } from '../../store/auth'
import { useUI } from '../../store/ui'
import { useI18n } from '../../i18n'
import { Button } from '../ui/Button'

function clearAccountData() {
  useStore.setState((state) => ({
    subscriptions: [],
    readNotificationIds: [],
    dismissedRecIds: [],

    settings: {
      ...DEFAULT_SETTINGS,
      lang: state.settings.lang,
      theme: state.settings.theme,
      userName: '',
      userEmail: '',
      isStudent: false,
    },
  }))

  useUI.setState({
    formOpen: false,
    editingId: undefined,
    navOpen: false,
    toasts: [],
  })
}

interface ProfileGateProps {
  userId: string
  email: string
  children: ReactNode
}

export function ProfileGate({
  userId,
  email,
  children,
}: ProfileGateProps) {
  const { lang } = useI18n()
  const ro = lang === 'ro'
  const signOut = useAuth((s) => s.signOut)

  const [status, setStatus] = useState<
    'loading' | 'ready' | 'error'
  >('loading')

  const [attempt, setAttempt] = useState(0)
  const [logoutError, setLogoutError] = useState(false)

  useEffect(() => {
    let cancelled = false

    clearAccountData()

    async function load() {
      try {
        const profile = await getProfile(userId)

        if (cancelled) return

        useStore.getState().updateSettings(
          profileToSettings(profile, email),
        )

        setStatus('ready')
      } catch {
        if (!cancelled) setStatus('error')
      }
    }

    void load()

    return () => {
      cancelled = true
      clearAccountData()
    }
  }, [userId, email, attempt])

  if (status === 'loading') {
    return (
      <main
        role="status"
        className="grid min-h-[100dvh] place-items-center bg-page text-fg"
      >
        {ro
          ? 'Se încarcă profilul...'
          : 'Loading profile...'}
      </main>
    )
  }

  if (status === 'error') {
    return (
      <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-page p-6 text-fg">
        <p role="alert">
          {ro
            ? 'Profilul nu a putut fi încărcat.'
            : 'Unable to load your profile.'}
        </p>

        <Button
          onClick={() => {
            setStatus('loading')
            setAttempt((v) => v + 1)
          }}
        >
          {ro ? 'Încearcă din nou' : 'Try again'}
        </Button>

        <Button
          variant="secondary"
          onClick={async () => {
            try {
              await signOut()
            } catch {
              setLogoutError(true)
            }
          }}
        >
          {ro ? 'Deconectare' : 'Sign out'}
        </Button>

        {logoutError && (
          <p role="alert">
            {ro
              ? 'Deconectarea nu a reușit.'
              : 'Unable to sign out.'}
          </p>
        )}
      </main>
    )
  }

  return <>{children}</>
}