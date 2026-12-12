-- Additive migration. Coordinate with the team before applying to the shared DB.
alter table public.profiles
  add column monthly_budget numeric(12,2) check (monthly_budget >= 0),
  add column budget_currency public.currency_code,
  add constraint profiles_budget_pair check ((monthly_budget is null) = (budget_currency is null));

grant update (monthly_budget, budget_currency) on public.profiles to authenticated;

-- User-confirmed annual offer for the same subscription plan, not demo catalog prices.
create table public.be4_annual_offers (
  subscription_id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  amount numeric(12,2) not null check (amount >= 0),
  currency public.currency_code not null,
  plan text check (char_length(plan) <= 100),
  foreign key (subscription_id, user_id) references public.subscriptions(id, user_id) on delete cascade
);
create index be4_annual_offers_user_idx on public.be4_annual_offers(user_id);
alter table public.be4_annual_offers enable row level security;
create policy "BE4 annual offers: owner only" on public.be4_annual_offers
  for all to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.be4_annual_offers to authenticated;
