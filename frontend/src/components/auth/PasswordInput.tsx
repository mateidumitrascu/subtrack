import { useState } from 'react'
import { Eye, EyeSlash } from '@phosphor-icons/react'
import { Field, Input, describedBy } from '../ui/Field'
import { IconButton } from '../ui/Button'
import { useI18n } from '../../i18n'

interface PasswordInputProps {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  disabled?: boolean
  autoComplete?: string
}

export function PasswordInput({
  id,
  label,
  value,
  onChange,
  error,
  disabled,
  autoComplete = 'new-password',
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false)
  const { lang } = useI18n()
  const ro = lang === 'ro'

  return (
    <Field id={id} label={label} error={error}>
      <div className="relative">
        <Input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          invalid={Boolean(error)}
          className="pr-12"
          required
          {...describedBy(id, error)}
        />

        <IconButton
          type="button"
          label={
            visible
              ? ro ? 'Ascunde parola' : 'Hide password'
              : ro ? 'Afișează parola' : 'Show password'
          }
          className="absolute right-0.5 top-1/2 -translate-y-1/2"
          onClick={() => setVisible((v) => !v)}
        >
          {visible
            ? <EyeSlash size={19} aria-hidden />
            : <Eye size={19} aria-hidden />}
        </IconButton>
      </div>
    </Field>
  )
}