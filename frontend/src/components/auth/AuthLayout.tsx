import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Card } from '../ui/Card'
import {
  Logo,
  LangToggle,
  ThemeToggle,
} from '../layout/Brand'
import { useI18n } from '../../i18n'

interface AuthLayoutProps {
  title: string
  description?: string
  children: ReactNode
}

export function AuthLayout({
  title,
  description,
  children,
}: AuthLayoutProps) {
  const { lang } = useI18n()
  const ro = lang === 'ro'

  return (
    <main className="flex min-h-[100dvh] flex-col bg-page">
      <header className="flex items-center justify-between border-b border-line px-5 py-4 sm:px-8">
        <Logo />

        <div className="flex items-center gap-2">
          <LangToggle />
          <ThemeToggle />
        </div>
      </header>

      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-[460px]">
          <Card className="p-6 sm:p-8">
            <h1 className="text-2xl font-semibold tracking-tight text-fg">
              {title}
            </h1>

            {description && (
              <p className="mt-2 text-sm text-fg-2">
                {description}
              </p>
            )}

            <div className="mt-6">
              {children}
            </div>
          </Card>

          <Link
            to="/"
            className="mt-6 block text-center text-sm text-fg-2 hover:text-fg"
          >
            {ro
              ? 'Înapoi la pagina principală'
              : 'Back to homepage'}
          </Link>
        </div>
      </div>
    </main>
  )
}