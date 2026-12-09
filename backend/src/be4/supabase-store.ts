import type { Request } from 'express'
import type { CatalogService } from '@subtrack/shared/catalog'
import type { Currency, Subscription } from '@subtrack/shared/types'
import type { Be4Store } from './router.ts'
import { userToday, type AnnualOffer, type MoneyInput } from './service.ts'

// Always use the per-user client installed by requireUser. RLS stays enabled.
function dbFor(req: Request) {
  if (!req.db || !req.userId) throw new Error('BE4 requires an authenticated user')
  return req.db
}

export const supabaseBe4Store: Be4Store = {
  async load(req) {
    const db = dbFor(req)
    const [subs, profile, catalog, dismissed, offers] = await Promise.all([
      db.rpc('get_subscriptions'),
      db.from('profiles').select('*').eq('id', req.userId!).single(),
      db.from('catalog_services').select('id,name,category,overlap,defaults'),
      db.from('dismissed_recommendations').select('recommendation_id').eq('user_id', req.userId!),
      db.from('be4_annual_offers').select('subscription_id,amount,currency,plan').eq('user_id', req.userId!),
    ])
    if (subs.error) throw subs.error
    if (profile.error) throw profile.error
    if (catalog.error) throw catalog.error
    if (dismissed.error) throw dismissed.error
    // Existing analytics can work even before the team approves the additive migration.
    const missingOfferTable = offers.error?.code === '42P01' || offers.error?.code === 'PGRST205'
    if (offers.error && !missingOfferTable) throw offers.error
    const p = profile.data
    const budgetAvailable = Object.hasOwn(p, 'monthly_budget') && Object.hasOwn(p, 'budget_currency')
    const budget: MoneyInput | null = budgetAvailable && p.monthly_budget != null && p.budget_currency != null
      ? { amount: Number(p.monthly_budget), currency: p.budget_currency as Currency } : null
    const annualOffers: AnnualOffer[] = (offers.data ?? []).map(row => ({
      subscriptionId: row.subscription_id, amount: Number(row.amount), currency: row.currency as Currency, plan: row.plan,
    }))
    return {
      subscriptions: (subs.data ?? []) as Subscription[],
      currency: p.base_currency as Currency,
      rates: { EUR: Number(p.rate_eur), USD: Number(p.rate_usd) },
      date: userToday(p.timezone), isStudent: p.is_student,
      catalog: (catalog.data ?? []) as CatalogService[],
      dismissedIds: (dismissed.data ?? []).map(row => row.recommendation_id),
      budget, annualOffers, budgetAvailable, annualOffersAvailable: !missingOfferTable,
    }
  },

  async setBudget(req, budget) {
    const { error } = await dbFor(req).from('profiles').update({
      monthly_budget: budget?.amount ?? null, budget_currency: budget?.currency ?? null,
    }).eq('id', req.userId!).select('id').single()
    if (error) throw error
  },

  async setAnnualOffer(req, offer) {
    const { error } = await dbFor(req).from('be4_annual_offers').upsert({
      subscription_id: offer.subscriptionId, user_id: req.userId!, amount: offer.amount,
      currency: offer.currency, plan: offer.plan,
    }, { onConflict: 'subscription_id' })
    if (error) throw error
  },

  async deleteAnnualOffer(req, id) {
    const { error } = await dbFor(req).from('be4_annual_offers').delete().eq('subscription_id', id).eq('user_id', req.userId!)
    if (error) throw error
  },
}
