-- =============================================================================
-- Subtrack: more notification types + notification preferences
--
-- Adds three background jobs next to the payment reminders:
--   trial  - a trial is about to end (and the first payment is coming)
--   price  - the provider changed the price of a subscription
--   budget - the monthly cost went over the user's monthly budget
--
-- Every job follows the same rules as generate_renewal_notifications():
--   * each event has a dedup_key, and unique (user_id, dedup_key) plus
--     ON CONFLICT DO NOTHING means it is created exactly once;
--   * "today" is the user's own day (profile time zone);
--   * p_now exists so tests can pretend it is another day.
--
-- Users can switch each type on or off (new profile columns). A job simply
-- skips users who switched its type off.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Preferences: one on/off switch per notification type (all on by default).
-- The reminder lead time already exists: profiles.default_reminder_days for
-- new subscriptions, subscriptions.reminder_days for each one (1, 3 or 7).
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column notify_renewals      boolean not null default true,
  add column notify_trials        boolean not null default true,
  add column notify_price_changes boolean not null default true,
  add column notify_budget        boolean not null default true;

grant update (notify_renewals, notify_trials, notify_price_changes, notify_budget)
  on public.profiles to authenticated;

-- -----------------------------------------------------------------------------
-- Payment reminders: same as before, but respect the on/off switch.
-- -----------------------------------------------------------------------------
create or replace function public.generate_renewal_notifications(p_now timestamptz default now())
returns integer
language plpgsql
set search_path = ''
as $$
declare
  created integer;
begin
  insert into public.notifications (user_id, subscription_id, kind, dedup_key, due_date, notify_on, data)
  select s.user_id,
         s.id,
         'renewal',
         format('renewal:%s:%s', s.id, charge.due_date),
         charge.due_date,
         charge.due_date - s.reminder_days,
         jsonb_build_object('amount', public.price_at(s.id, charge.due_date), 'currency', s.currency)
  from public.subscriptions s
  join public.profiles p on p.id = s.user_id
  cross join lateral (select (p_now at time zone p.timezone)::date as today) local
  cross join lateral public.charge_dates(s.id, local.today, local.today + s.reminder_days) as charge(due_date)
  where p.notify_renewals
    and public.effective_status(s.status, s.trial_ends_at, local.today) = 'active'
  on conflict (user_id, dedup_key) do nothing;

  get diagnostics created = row_count;
  return created;
end;
$$;

-- -----------------------------------------------------------------------------
-- Trial ending
--
-- A trial ends on trial_ends_at, which is also the day of the first payment.
-- The user hears about it reminder_days before, like a payment reminder.
-- Key: 'trial:<subscription id>:<trial end>' (same as the frontend).
-- -----------------------------------------------------------------------------
create function public.generate_trial_notifications(p_now timestamptz default now())
returns integer
language plpgsql
set search_path = ''
as $$
declare
  created integer;
begin
  insert into public.notifications (user_id, subscription_id, kind, dedup_key, due_date, notify_on, data)
  select s.user_id,
         s.id,
         'trial',
         format('trial:%s:%s', s.id, s.trial_ends_at),
         s.trial_ends_at,
         s.trial_ends_at - s.reminder_days,
         -- What the user will pay once the trial is over.
         jsonb_build_object('amount', public.price_at(s.id, s.trial_ends_at), 'currency', s.currency)
  from public.subscriptions s
  join public.profiles p on p.id = s.user_id
  cross join lateral (select (p_now at time zone p.timezone)::date as today) local
  where p.notify_trials
    and s.status = 'trial'
    and s.trial_ends_at between local.today and local.today + s.reminder_days
  on conflict (user_id, dedup_key) do nothing;

  get diagnostics created = row_count;
  return created;
end;
$$;

-- -----------------------------------------------------------------------------
-- Price changes
--
-- Uses the price_changes view (provider changes only: plan switches the user
-- made are not included). Same rules as the frontend:
--   * an upcoming change is announced 7 days before it applies;
--   * a change recorded late is announced right away, if it is at most 30 days
--     old (older ones are history, not news).
-- Key: 'price:<subscription id>:<change date>' (same as the frontend).
-- -----------------------------------------------------------------------------
create function public.generate_price_change_notifications(p_now timestamptz default now())
returns integer
language plpgsql
set search_path = ''
as $$
declare
  created integer;
begin
  insert into public.notifications (user_id, subscription_id, kind, dedup_key, due_date, notify_on, data)
  select s.user_id,
         s.id,
         'price',
         format('price:%s:%s', s.id, c.change_date),
         c.change_date,
         case when c.change_date > local.today then c.change_date - 7 else c.change_date end,
         jsonb_build_object(
           'oldAmount',     c.old_amount,
           'newAmount',     c.new_amount,
           'changePercent', round(c.pct * 100, 1),
           'currency',      s.currency
         )
  from public.price_changes c
  join public.subscriptions s on s.id = c.subscription_id
  join public.profiles p on p.id = s.user_id
  cross join lateral (select (p_now at time zone p.timezone)::date as today) local
  where p.notify_price_changes
    and s.status <> 'cancelled'
    and c.change_date between local.today - 30 and local.today + 7
  on conflict (user_id, dedup_key) do nothing;

  get diagnostics created = row_count;
  return created;
end;
$$;

-- -----------------------------------------------------------------------------
-- Monthly budget exceeded
--
-- Same rule as the analytics endpoint (budgetSummary in backend/src/be4 and
-- totals() in shared/src/analytics.ts): the MONTHLY COST is the sum, over
-- active subscriptions, of the current price spread over a month (a yearly
-- plan counts 1/12 of its price, a weekly one 52/12). Over budget means
-- monthly cost > monthly_budget.
--
-- At most one alert per user per calendar month. Key: 'budget:2026-12'.
-- -----------------------------------------------------------------------------

-- How many times a year a billing cycle charges (CHARGES_PER_YEAR in shared/src/dates.ts).
create function private.charges_per_year(p_cycle public.billing_cycle)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_cycle
    when 'weekly'    then 52
    when 'monthly'   then 12
    when 'quarterly' then 4
    when 'yearly'    then 1
  end
$$;

create function public.generate_budget_notifications(p_now timestamptz default now())
returns integer
language plpgsql
set search_path = ''
as $$
declare
  created integer;
begin
  with monthly_costs as (
    select p.id as user_id,
           local.today,
           p.monthly_budget,
           p.budget_currency,
           sum(public.convert_amount(
                 terms.price * private.charges_per_year(terms.cycle) / 12,
                 s.currency, p.budget_currency, p.rate_eur, p.rate_usd)) as monthly_cost
    from public.profiles p
    cross join lateral (select (p_now at time zone p.timezone)::date as today) local
    join public.subscriptions s on s.user_id = p.id
    cross join lateral public.current_terms(s.id, local.today) as terms
    where p.notify_budget
      and p.monthly_budget is not null
      and public.effective_status(s.status, s.trial_ends_at, local.today) = 'active'
    group by p.id, local.today, p.monthly_budget, p.budget_currency
  )
  insert into public.notifications (user_id, subscription_id, kind, dedup_key, due_date, notify_on, data)
  select user_id,
         null,
         'budget',
         format('budget:%s', to_char(today, 'YYYY-MM')),
         null,
         today,
         jsonb_build_object(
           'budget',      monthly_budget,
           'monthlyCost', round(monthly_cost, 2),
           'currency',    budget_currency
         )
  from monthly_costs
  where monthly_cost > monthly_budget
  on conflict (user_id, dedup_key) do nothing;

  get diagnostics created = row_count;
  return created;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privileges: only the backend (service_role) runs jobs.
-- -----------------------------------------------------------------------------
revoke execute on function
  public.generate_trial_notifications(timestamptz),
  public.generate_price_change_notifications(timestamptz),
  public.generate_budget_notifications(timestamptz),
  private.charges_per_year(public.billing_cycle)
from public, anon, authenticated;

grant execute on function
  public.generate_trial_notifications(timestamptz),
  public.generate_price_change_notifications(timestamptz),
  public.generate_budget_notifications(timestamptz),
  private.charges_per_year(public.billing_cycle)
to service_role;
