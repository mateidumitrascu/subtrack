import { useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../store/auth'

export function AuthInitializer() {
  const setSession = useAuth((s) => s.setSession)
  const setRecovering = useAuth((s) => s.setRecovering)

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
          setRecovering(true)
        }

        setSession(session)
      },
    )

    return () => {
      subscription.unsubscribe()
    }
  }, [setSession, setRecovering])

  return null
}