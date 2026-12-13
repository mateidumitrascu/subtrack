import { useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../store/auth'

export function AuthInitializer() {
  const setSession = useAuth((s) => s.setSession)

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session)
      },
    )

    return () => {
      subscription.unsubscribe()
    }
  }, [setSession])

  return null
}