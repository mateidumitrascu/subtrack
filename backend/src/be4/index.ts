import { requireUser } from '../auth.ts'
import { createBe4Router } from './router.ts'
import { supabaseBe4Store } from './supabase-store.ts'

export const be4Router = createBe4Router(supabaseBe4Store, requireUser)
