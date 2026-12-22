// FE4 - cerinta 9: global analytics filters (period + category).
// One shared store, so every chart that reads it stays in sync.

import { create } from 'zustand'
import type { CategoryId } from '@subtrack/shared/types'

/** 6 or 12 months, or the yearly view. */
export type Period = 6 | 12 | 'years'

interface AnalyticsFilters {
  period: Period
  category: CategoryId | 'all'
  setPeriod: (period: Period) => void
  setCategory: (category: CategoryId | 'all') => void
  /** Clicking the selected category again goes back to "all". */
  toggleCategory: (category: CategoryId) => void
  reset: () => void
}

export const useAnalyticsFilters = create<AnalyticsFilters>()((set) => ({
  period: 12,
  category: 'all',
  setPeriod: (period) => set({ period }),
  setCategory: (category) => set({ category }),
  toggleCategory: (category) =>
    set((s) => ({ category: s.category === category ? 'all' : category })),
  reset: () => set({ period: 12, category: 'all' }),
}))