import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from '../../store/auth'
import { useI18n } from '../../i18n'
import { SubscriptionSheet } from '../SubscriptionForm'
import { ProfileGate } from './ProfileGate'
import { SubscriptionDataGate } from '../subscriptions/SubscriptionDataGate'

export function ProtectedRoute() {
  const session = useAuth((s) => s.session)
  const isLoading = useAuth((s) => s.isLoading)

  const { lang } = useI18n()
  const location = useLocation()

  if (isLoading) {
    return (
      <main
        role="status"
        className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-page"
      >
        <div
          aria-hidden="true"
          className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent"
        />

        <p className="text-sm text-fg-2">
          {lang === 'ro'
            ? 'Se verifică sesiunea...'
            : 'Checking your session...'}
        </p>
      </main>
    )
  }

  if (!session) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location }}
      />
    )
  }

  return (
    <ProfileGate
      key={`${session.user.id}:${session.user.email ?? ''}`}
      userId={session.user.id}
      email={session.user.email ?? ''}
    >
      <SubscriptionDataGate userId={session.user.id}>
        <Outlet />
        <SubscriptionSheet />
      </SubscriptionDataGate>
    </ProfileGate>
  )
}