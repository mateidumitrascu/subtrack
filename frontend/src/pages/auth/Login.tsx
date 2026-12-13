import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { AuthLayout } from '../../components/auth/AuthLayout'
import { PasswordInput } from '../../components/auth/PasswordInput'
import { Button } from '../../components/ui/Button'
import { Field, Input, describedBy } from '../../components/ui/Field'
import {
  isValidEmail,
  getAuthError,
} from '../../lib/authValidation'
import { useAuth } from '../../store/auth'
import { useI18n } from '../../i18n'

export function Login() {
  const { lang } = useI18n()
  const ro = lang === 'ro'
  const location = useLocation()

  const session = useAuth((s) => s.session)
  const isLoading = useAuth((s) => s.isLoading)
  const isRecovering = useAuth((s) => s.isRecovering)
  const signIn = useAuth((s) => s.signIn)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [emailError, setEmailError] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const from = location.state?.from?.pathname

  const destination =
    typeof from === 'string' &&
    (from === '/app' || from.startsWith('/app/'))
      ? from
      : '/app'

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()

    if (loading || isLoading) return

    setError('')

    const validEmail = isValidEmail(email)

    setEmailError(
      validEmail
        ? ''
        : ro
          ? 'Introdu o adresă de e-mail validă.'
          : 'Enter a valid email address.',
    )

    setPasswordError(
      password
        ? ''
        : ro ? 'Introdu parola.' : 'Enter your password.',
    )

    if (!validEmail || !password) return

    setLoading(true)

    try {
      await signIn(email, password)
    } catch (err) {
      setError(getAuthError(err, ro))
    } finally {
      setLoading(false)
    }
  }

  if (isRecovering) {
    return <Navigate to="/reset-password" replace />
  }

  if (!isLoading && session) {
    return <Navigate to={destination} replace />
  }

  return (
    <AuthLayout
      title={ro ? 'Bine ai revenit!' : 'Welcome back!'}
      description={
        ro
          ? 'Autentifică-te pentru a-ți gestiona abonamentele.'
          : 'Sign in to manage your subscriptions.'
      }
    >
      {location.state?.passwordReset && (
        <p role="status" className="mb-4 text-sm text-emerald-500">
          {ro
            ? 'Parola a fost actualizată cu succes.'
            : 'Your password has been updated successfully.'}
        </p>
      )}

      <form
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-5"
      >
        <Field
          id="login-email"
          label={ro ? 'Adresă de e-mail' : 'Email address'}
          error={emailError}
        >
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            disabled={loading}
            invalid={Boolean(emailError)}
            required
            {...describedBy('login-email', emailError)}
            onChange={(e) => {
              setEmail(e.target.value)
              setEmailError('')
              setError('')
            }}
          />
        </Field>

        <PasswordInput
          id="login-password"
          label={ro ? 'Parolă' : 'Password'}
          value={password}
          autoComplete="current-password"
          error={passwordError}
          disabled={loading}
          onChange={(value) => {
            setPassword(value)
            setPasswordError('')
            setError('')
          }}
        />

        <Link
          to="/forgot-password"
          className="self-end text-sm text-accent hover:underline"
        >
          {ro ? 'Ai uitat parola?' : 'Forgot password?'}
        </Link>

        {error && (
          <p
            role="alert"
            className="rounded-[10px] border border-bad bg-bad-soft p-3 text-sm text-bad-text"
          >
            {error}
          </p>
        )}

        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={loading || isLoading}
          className="w-full"
        >
          {loading
            ? ro ? 'Se autentifică...' : 'Signing in...'
            : ro ? 'Autentificare' : 'Sign in'}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-fg-2">
        {ro ? 'Nu ai un cont?' : "Don't have an account?"}
        {' '}

        <Link
          to="/register"
          className="font-medium text-accent hover:underline"
        >
          {ro ? 'Creează un cont' : 'Create account'}
        </Link>
      </p>
    </AuthLayout>
  )
}