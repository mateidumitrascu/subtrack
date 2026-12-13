import { useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router'
import { AuthLayout } from '../../components/auth/AuthLayout'
import { PasswordInput } from '../../components/auth/PasswordInput'
import { PasswordStrength } from '../../components/auth/PasswordStrength'
import { Button } from '../../components/ui/Button'
import { Field, Input } from '../../components/ui/Field'
import {
  isValidEmail,
  isStrongPassword,
  getAuthError,
} from '../../lib/authValidation'
import { useAuth } from '../../store/auth'
import { useI18n } from '../../i18n'

interface Errors {
  name?: string
  email?: string
  password?: string
  confirm?: string
}

export function Register() {
  const { lang } = useI18n()
  const ro = lang === 'ro'

  const signUp = useAuth((s) => s.signUp)
  const session = useAuth((s) => s.session)
  const isLoading = useAuth((s) => s.isLoading)
  const isRecovering = useAuth((s) => s.isRecovering)

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)

  function clearError(field: keyof Errors) {
    setErrors((previous) => ({
      ...previous,
      [field]: undefined,
    }))

    setError('')
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()

    if (loading || isLoading) return

    const next: Errors = {}

    if (name.trim().length < 2 || name.trim().length > 100) {
      next.name = ro
        ? 'Introdu un nume între 2 și 100 de caractere.'
        : 'Enter a name between 2 and 100 characters.'
    }

    if (!isValidEmail(email)) {
      next.email = ro
        ? 'Introdu o adresă de e-mail validă.'
        : 'Enter a valid email address.'
    }

    if (!isStrongPassword(password)) {
      next.password = ro
        ? 'Respectă toate cerințele parolei.'
        : 'Meet all password requirements.'
    }

    if (!confirm || password !== confirm) {
      next.confirm = ro
        ? 'Parolele nu coincid.'
        : 'Passwords do not match.'
    }

    setErrors(next)
    setError('')

    if (Object.keys(next).length > 0) return

    setLoading(true)

    try {
      const hasSession = await signUp(
        name,
        email,
        password,
      )

      setPassword('')
      setConfirm('')

      if (!hasSession) setSent(true)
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
    return <Navigate to="/app" replace />
  }

  return (
    <AuthLayout
      title={
        sent
          ? ro ? 'Verifică e-mailul' : 'Check your email'
          : ro ? 'Creează un cont' : 'Create an account'
      }
      description={
        sent
          ? undefined
          : ro
            ? 'Începe să îți gestionezi abonamentele.'
            : 'Start managing your subscriptions.'
      }
    >
      {sent ? (
        <p role="status" className="text-sm text-fg-2">
          {ro
            ? 'Dacă înregistrarea poate fi finalizată, vei primi un e-mail cu instrucțiuni. Verifică și folderul Spam.'
            : 'If registration can be completed, you will receive an email with instructions. Check your spam folder.'}
        </p>
      ) : (
        <form
          noValidate
          onSubmit={submit}
          className="flex flex-col gap-5"
        >
          <Field
            id="register-name"
            label={ro ? 'Nume complet' : 'Full name'}
            error={errors.name}
          >
            <Input
              id="register-name"
              autoComplete="name"
              value={name}
              disabled={loading}
              invalid={Boolean(errors.name)}
              maxLength={100}
              required
              onChange={(e) => {
                setName(e.target.value)
                clearError('name')
              }}
            />
          </Field>

          <Field
            id="register-email"
            label={ro ? 'Adresă de e-mail' : 'Email address'}
            error={errors.email}
          >
            <Input
              id="register-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              disabled={loading}
              invalid={Boolean(errors.email)}
              required
              onChange={(e) => {
                setEmail(e.target.value)
                clearError('email')
              }}
            />
          </Field>

          <PasswordInput
            id="register-password"
            label={ro ? 'Parolă' : 'Password'}
            value={password}
            error={errors.password}
            disabled={loading}
            onChange={(value) => {
              setPassword(value)
              clearError('password')
            }}
          />

          <PasswordStrength password={password} />

          <PasswordInput
            id="register-confirm"
            label={ro ? 'Confirmă parola' : 'Confirm password'}
            value={confirm}
            error={errors.confirm}
            disabled={loading}
            onChange={(value) => {
              setConfirm(value)
              clearError('confirm')
            }}
          />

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
              ? ro ? 'Se creează contul...' : 'Creating account...'
              : ro ? 'Creează cont' : 'Create account'}
          </Button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-fg-2">
        {ro ? 'Ai deja un cont?' : 'Already have an account?'}
        {' '}

        <Link
          to="/login"
          className="font-medium text-accent hover:underline"
        >
          {ro ? 'Autentifică-te' : 'Sign in'}
        </Link>
      </p>
    </AuthLayout>
  )
}