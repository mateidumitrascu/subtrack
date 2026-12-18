import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { Recommendation } from '@subtrack/shared/recommendations'
import { DEFAULT_SETTINGS } from '@subtrack/shared/seed'
import type { CategoryId, Currency, Cycle, Settings, Subscription, Usage } from '@subtrack/shared/types'
import * as api from '../lib/api/subscriptions'
import { removeSubscription, restoreRemovedSubscription, upsertSubscription } from '../lib/subscriptionMutations'
import { useAuth } from './auth'

export interface SubscriptionInput {
  serviceId?: string
  name: string
  plan?: string
  price: number
  currency: Currency
  cycle: Cycle
  nextDate: string
  isTrial: boolean
  category: CategoryId
  paymentMethod?: string
  reminderDays: number
  usage: Usage
  notes?: string
}

interface State {
  subscriptions: Subscription[]
  subscriptionOwnerId: string | null
  mutationPending: boolean
  settings: Settings
  readNotificationIds: string[]
  dismissedRecIds: string[]
  loadSubscriptions: (userId: string, signal?: AbortSignal) => Promise<void>
  resetSubscriptionSession: () => void
  addSubscription: (input: SubscriptionInput) => Promise<string>
  updateSubscription: (id: string, input: SubscriptionInput) => Promise<void>
  deleteSubscription: (id: string) => Promise<Subscription | undefined>
  restoreSubscription: (sub: Subscription) => Promise<void>
  pauseSubscription: (id: string) => Promise<void>
  resumeSubscription: (id: string) => Promise<void>
  cancelSubscription: (id: string) => Promise<void>
  applyRecommendation: (rec: Recommendation) => Promise<void>
  dismissRecommendation: (id: string) => void
  restoreRecommendations: () => void
  markNotificationsRead: (ids: string[]) => void
  updateSettings: (patch: Partial<Settings>) => void
  resetDemo: () => Promise<void>
  clearAll: () => Promise<void>
}

export const useStore = create<State>()(
  persist(
    (set, get) => {
      // A monotonically increasing version prevents in-flight responses of an old
      // account (including a logout/login of the same account) from updating this store.
      let sessionVersion = 0
      const isCurrent = (owner: string, version: number) =>
        sessionVersion === version &&
        get().subscriptionOwnerId === owner &&
        useAuth.getState().user?.id === owner

      async function mutate<T>(task: (owner: string, current: () => boolean) => Promise<T>): Promise<T> {
        const owner = get().subscriptionOwnerId
        const version = sessionVersion
        if (!owner || !isCurrent(owner, version)) throw new Error('Subscription session unavailable.')
        if (get().mutationPending) throw new Error('Another subscription operation is in progress.')
        set({ mutationPending: true })
        const current = () => isCurrent(owner, version)
        try {
          const result = await task(owner, current)
          if (!current()) throw new Error('Subscription session changed.')
          return result
        } finally {
          if (current()) set({ mutationPending: false })
        }
      }

      const upsert = (sub: Subscription, current: () => boolean) => {
        if (current()) set((state) => ({ subscriptions: upsertSubscription(state.subscriptions, sub) }))
      }
      const changeStatus = (id: string, action: 'pause' | 'resume' | 'cancel') =>
        mutate(async (owner, current) => {
          upsert(await api.changeStatus(id, action, owner), current)
        })

      return {
        subscriptions: [],
        subscriptionOwnerId: null,
        mutationPending: false,
        settings: DEFAULT_SETTINGS,
        readNotificationIds: [],
        dismissedRecIds: [],

        resetSubscriptionSession: () => {
          sessionVersion++
          set({ subscriptions: [], subscriptionOwnerId: null, mutationPending: false })
        },
        loadSubscriptions: async (owner, signal) => {
          const version = ++sessionVersion
          set({ subscriptions: [], subscriptionOwnerId: null, mutationPending: false })
          const result = await api.listSubscriptions(owner, {}, signal)
          if (!signal?.aborted && version === sessionVersion && useAuth.getState().user?.id === owner) {
            set({ subscriptions: result.subscriptions, subscriptionOwnerId: owner })
          }
        },

        addSubscription: (input) => mutate(async (owner, current) => {
          const sub = await api.createSubscription(input, owner)
          upsert(sub, current)
          return sub.id
        }),

        updateSubscription: (id, input) => mutate(async (owner, current) => {
          upsert(await api.updateSubscription(id, input, owner), current)
        }),

        // Optimistic removal: immediately update consumers, restore the original
        // position if the server refuses the request or the network fails.
        deleteSubscription: (id) => mutate(async (owner, current) => {
          const rows = get().subscriptions
          const index = rows.findIndex((row) => row.id === id)
          const before = rows[index]
          if (!before) return undefined
          set({ subscriptions: removeSubscription(rows, id) })
          try {
            return (await api.deleteSubscription(id, owner)).deleted
          } catch (error) {
            if (current()) set((state) => ({
              subscriptions: restoreRemovedSubscription(state.subscriptions, before, index),
            }))
            throw error
          }
        }),

        restoreSubscription: (sub) => mutate(async (owner, current) => {
          upsert(await api.restoreSubscription(sub, owner), current)
        }),
        pauseSubscription: (id) => changeStatus(id, 'pause'),
        resumeSubscription: (id) => changeStatus(id, 'resume'),
        cancelSubscription: (id) => changeStatus(id, 'cancel'),

        applyRecommendation: (rec) => {
          if (rec.action.type === 'cancel') return changeStatus(rec.sub.id, 'cancel')
          const action = rec.action
          return mutate(async (owner, current) => {
            upsert(await api.switchPlan(rec.sub.id, action, owner), current)
          })
        },

        dismissRecommendation: (id) =>
          set((s) => ({ dismissedRecIds: [...new Set([...s.dismissedRecIds, id])] })),
        restoreRecommendations: () => set({ dismissedRecIds: [] }),
        markNotificationsRead: (ids) =>
          set((s) => ({ readNotificationIds: [...new Set([...s.readNotificationIds, ...ids])] })),
        updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

        resetDemo: () => mutate(async (owner, current) => {
          // The BE2 demo route replaces all stored subscriptions. Never call it
          // from a nonempty account, including when another device added data.
          const latest = await api.listSubscriptions(owner)
          if (latest.subscriptions.length) {
            if (current()) set({ subscriptions: latest.subscriptions })
            throw new Error('Demo data can only be loaded into an empty account.')
          }
          if (!current()) throw new Error('Subscription session changed.')
          const { subscriptions } = await api.seedDemo(owner)
          if (current()) set({ subscriptions, readNotificationIds: [], dismissedRecIds: [] })
        }),
        clearAll: () => mutate(async (owner, current) => {
          await api.clearSubscriptions(owner)
          if (current()) set({ subscriptions: [], readNotificationIds: [], dismissedRecIds: [] })
        }),
      }
    },
    {
      name: 'subtrack-ui-v2',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ settings: { lang: s.settings.lang, theme: s.settings.theme } }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<State>
        return {
          ...current,
          settings: { ...current.settings, ...(p.settings ?? {}) },
        }
      },
    },
  ),
)
