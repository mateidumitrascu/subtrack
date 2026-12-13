import { create } from 'zustand'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

interface AuthState {
  user: User | null
  session: Session | null
  isLoading: boolean
  isRecovering: boolean

  setSession: (session: Session | null) => void
  setLoading: (value: boolean) => void
  setRecovering: (value: boolean) => void

  signIn: (
    email: string,
    password: string,
  ) => Promise<void>

  signUp: (
    name: string,
    email: string,
    password: string,
  ) => Promise<boolean>

  signOut: () => Promise<void>
  forgotPassword: (email: string) => Promise<void>
  resetPassword: (password: string) => Promise<void>
}

export const useAuth = create<AuthState>()((set) => ({
  user: null,
  session: null,
  isLoading: true,
  isRecovering: false,

  setSession: (session) =>
    set({
      session,
      user: session?.user ?? null,
      isLoading: false,
      ...(!session ? { isRecovering: false } : {}),
    }),

  setLoading: (isLoading) => set({ isLoading }),

  setRecovering: (isRecovering) =>
    set({ isRecovering }),

  signIn: async (email, password) => {
    const { error } =
      await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })

    if (error) throw error
  },

  signUp: async (name, email, password) => {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo:
          `${window.location.origin}/login`,
        data: {
          full_name: name.trim(),
        },
      },
    })

    if (error) throw error

    return data.session !== null
  },

  signOut: async () => {
    const { error } = await supabase.auth.signOut({
      scope: 'local',
    })

    if (error) throw error

    set({
      session: null,
      user: null,
      isRecovering: false,
      isLoading: false,
    })
  },

  forgotPassword: async (email) => {
    const { error } =
      await supabase.auth.resetPasswordForEmail(
        email.trim(),
        {
          redirectTo:
            `${window.location.origin}/reset-password`,
        },
      )

    if (error) throw error
  },

  resetPassword: async (password) => {
    const { error } = await supabase.auth.updateUser({
      password,
    })

    if (error) throw error
  },
}))