import { CheckCircle, Circle } from '@phosphor-icons/react'
import {
  getPasswordChecks,
  getPasswordScore,
} from '../../lib/authValidation'
import { useI18n } from '../../i18n'

export function PasswordStrength({
  password,
}: {
  password: string
}) {
  const { lang } = useI18n()
  const ro = lang === 'ro'

  const checks = getPasswordChecks(password)
  const score = getPasswordScore(password)

  const rules = [
    {
      valid: checks.minLength,
      label: ro
        ? 'Minimum 8 caractere'
        : 'At least 8 characters',
    },
    {
      valid: checks.uppercase,
      label: ro ? 'O literă mare' : 'One uppercase letter',
    },
    {
      valid: checks.lowercase,
      label: ro ? 'O literă mică' : 'One lowercase letter',
    },
    {
      valid: checks.number,
      label: ro ? 'O cifră' : 'One number',
    },
    {
      valid: checks.special,
      label: ro
        ? 'Un caracter special'
        : 'One special character',
    },
  ]

  const color =
    score <= 2
      ? 'bg-red-500'
      : score <= 4
        ? 'bg-amber-500'
        : 'bg-emerald-500'

  return (
    <div className="flex flex-col gap-3">
      <div
        role="meter"
        aria-label={
          ro ? 'Complexitatea parolei' : 'Password strength'
        }
        aria-valuemin={0}
        aria-valuemax={5}
        aria-valuenow={score}
        className="flex gap-1"
      >
        {Array.from({ length: 5 }, (_, i) => (
          <div
            key={i}
            className={`h-1.5 flex-1 rounded-full ${
              i < score ? color : 'bg-line'
            }`}
          />
        ))}
      </div>

      <ul className="flex flex-col gap-1.5">
        {rules.map((rule) => (
          <li
            key={rule.label}
            className={`flex items-center gap-2 text-xs ${
              rule.valid ? 'text-emerald-500' : 'text-fg-3'
            }`}
          >
            {rule.valid ? (
              <CheckCircle size={15} weight="fill" aria-hidden />
            ) : (
              <Circle size={15} aria-hidden />
            )}

            {rule.label}
          </li>
        ))}
      </ul>
    </div>
  )
}