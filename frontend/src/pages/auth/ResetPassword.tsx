import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { AuthLayout } from '../../components/auth/AuthLayout'
import { PasswordInput } from '../../components/auth/PasswordInput'
import { PasswordStrength } from '../../components/auth/PasswordStrength'
import { Button } from '../../components/ui/Button'
import {
  isStrongPassword,
  getAuthError,
} from '../../lib/authValidation'
import { useAuth } from '../../store/auth'
import { useI18n } from '../../i18n'

export function ResetPassword() {
  const { lang } = useI18n()
  const ro = lang === 'ro'
  const navigate = useNavigate()

  const session = useAuth((s) => s.session)
  const isLoading = useAuth((s) => s.isLoading)
  const isRecovering = useAuth((s) => s.isRecovering)
  const resetPassword = useAuth((s) => s.resetPassword)
  const signOut = useAuth((s) => s.signOut)

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [changed, setChanged] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()

    if (loading || !session || !isRecovering) return

    setError('')

    if (!changed) {
      if (!isStrongPassword(password)) {
        setError(
          ro
            ? 'Parola trebuie să respecte toate cerințele.'
            : 'Your password must meet all requirements.',
        )
        return
      }

      if (password !== confirm) {
        setError(
          ro
            ? 'Parolele nu coincid.'
            : 'Passwords do not match.',
        )
        return
      }
    }

    setLoading(true)

    try {
      if (!changed) {
        await resetPassword(password)
        setChanged(true)
        setPassword('')
        setConfirm('')
      }

      await signOut()

      navigate('/login', {
        replace: true,
        state: { passwordReset: true },
      })
    } catch (err) {
      setError(getAuthError(err, ro))
    } finally {
      setLoading(false)
    }
  }

  if (isLoading) {
    return (
      <AuthLayout
        title={ro ? 'Se încarcă...' : 'Loading...'}
      >
        <p role="status">
          {ro ? 'Verificăm sesiunea.' : 'Checking your session.'}
        </p>
      </AuthLayout>
    )
  }

  if (!session || !isRecovering) {
    return (
      <AuthLayout
        title={ro ? 'Link indisponibil' : 'Link unavailable'}
      >
        <p className="text-sm text-fg-2">
          {ro
            ? 'Deschide linkul primit prin e-mail sau solicită unul nou.'
            : 'Open the link from your email or request a new one.'}
        </p>

        <Link
          to="/forgot-password"
          className="mt-4 block text-accent hover:underline"
        >
          {ro ? 'Solicită un link nou' : 'Request a new link'}
        </Link>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title={ro ? 'Resetează parola' : 'Reset password'}
    >
      <form
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-5"
      >
        {!changed && (
          <>
            <PasswordInput
              id="new-password"
              label={ro ? 'Parolă nouă' : 'New password'}
              value={password}
              onChange={setPassword}
              disabled={loading}
            />

            <PasswordStrength password={password} />

            <PasswordInput
              id="confirm-password"
              label={ro ? 'Confirmă parola' : 'Confirm password'}
              value={confirm}
              onChange={setConfirm}
              disabled={loading}
            />
          </>
        )}

        {changed && (
          <p role="status" className="text-sm text-fg-2">
            {ro
              ? 'Parola a fost actualizată.'
              : 'Your password has been updated.'}
          </p>
        )}

        {error && (
          <p role="alert" className="text-sm text-bad-text">
            {error}
          </p>
        )}

        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={loading}
        >
          {loading
            ? ro ? 'Se procesează...' : 'Processing...'
            : changed
              ? ro ? 'Înapoi la Login' : 'Back to login'
              : ro ? 'Salvează parola' : 'Save password'}
        </Button>
      </form>
    </AuthLayout>
  )
}