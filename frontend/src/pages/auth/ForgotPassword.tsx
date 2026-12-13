import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { AuthLayout } from '../../components/auth/AuthLayout'
import { Button } from '../../components/ui/Button'
import { Field, Input } from '../../components/ui/Field'
import {
  isValidEmail,
  getAuthError,
} from '../../lib/authValidation'
import { useAuth } from '../../store/auth'
import { useI18n } from '../../i18n'

export function ForgotPassword() {
  const { lang } = useI18n()
  const ro = lang === 'ro'

  const forgotPassword = useAuth((s) => s.forgotPassword)

  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()

    if (loading) return

    setError('')

    if (!isValidEmail(email)) {
      setError(
        ro
          ? 'Introdu o adresă de e-mail validă.'
          : 'Enter a valid email address.',
      )
      return
    }

    setLoading(true)

    try {
      await forgotPassword(email)
      setSent(true)
    } catch (err) {
      const code =
        typeof err === 'object' &&
        err !== null &&
        'code' in err
          ? err.code
          : undefined

      if (code === 'user_not_found') {
        setSent(true)
      } else {
        setError(getAuthError(err, ro))
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      title={ro ? 'Ai uitat parola?' : 'Forgot your password?'}
      description={
        ro
          ? 'Introdu adresa de e-mail asociată contului.'
          : 'Enter the email address associated with your account.'
      }
    >
      {sent ? (
        <p role="status" className="text-sm text-fg-2">
          {ro
            ? 'Dacă există un cont asociat și recuperarea este disponibilă, vei primi un link de resetare.'
            : 'If an account exists and recovery is available, you will receive a reset link.'}
        </p>
      ) : (
        <form
          noValidate
          onSubmit={submit}
          className="flex flex-col gap-5"
        >
          <Field
            id="forgot-email"
            label={ro ? 'Adresă de e-mail' : 'Email address'}
          >
            <Input
              id="forgot-email"
              type="email"
              autoComplete="email"
              value={email}
              placeholder="you@example.com"
              disabled={loading}
              required
              onChange={(e) => {
                setEmail(e.target.value)
                setError('')
              }}
            />
          </Field>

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
              ? ro ? 'Se trimite...' : 'Sending...'
              : ro ? 'Trimite linkul' : 'Send reset link'}
          </Button>
        </form>
      )}

      <Link
        to="/login"
        className="mt-6 block text-center text-sm text-accent hover:underline"
      >
        {ro ? 'Înapoi la autentificare' : 'Back to login'}
      </Link>
    </AuthLayout>
  )
}