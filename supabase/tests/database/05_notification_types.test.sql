-- Trial, price change and budget notifications: right time, exactly once,
-- and only for users who have that type switched on.
-- Runs in a transaction that is rolled back, so it is safe on the dev project.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id, email, aud, role) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'ana@test.local', 'authenticated', 'authenticated'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'bogdan@test.local', 'authenticated', 'authenticated');

-- Counts one user's notifications of one kind, so other data in the database does not matter.
create function pg_temp.count_of(p_user text, p_kind text) returns int language sql as $$
  select count(*)::int from public.notifications where user_id = p_user::uuid and kind = p_kind::public.notification_kind
$$;

-- Ana: a Disney+ trial that ends on 2026-12-10, and Spotify at 10 RON a month.
select set_config('request.jwt.claims', '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated"}', true);
set local role authenticated;
select set_config('test.disney', (public.create_subscription(
  '{"name": "Disney+", "price": 40, "currency": "RON", "cycle": "monthly", "nextDate": "2026-12-10",
    "isTrial": true, "category": "video", "reminderDays": 3, "usage": "weekly"}', '2026-11-20') ->> 'id'), true);
select set_config('test.spotify', (public.create_subscription(
  '{"name": "Spotify", "price": 10, "currency": "RON", "cycle": "monthly", "nextDate": "2026-12-05",
    "category": "music", "reminderDays": 3, "usage": "daily"}', '2026-11-20') ->> 'id'), true);

-- Bogdan: Netflix at 10 RON a month and a budget of 15 RON.
select set_config('request.jwt.claims', '{"sub": "bbbbbbbb-0000-4000-8000-000000000002", "role": "authenticated"}', true);
select public.create_subscription(
  '{"name": "Netflix", "price": 10, "currency": "RON", "cycle": "monthly", "nextDate": "2026-12-03",
    "category": "video", "reminderDays": 3, "usage": "weekly"}', '2026-11-20');
update public.profiles set monthly_budget = 15, budget_currency = 'RON';
reset role;

-- Trial ending ------------------------------------------------------------------------
select public.generate_trial_notifications('2026-12-06 10:00+00');
select is(pg_temp.count_of('aaaaaaaa-0000-4000-8000-000000000001', 'trial'), 0, 'trial: nothing 4 days before the end');

select public.generate_trial_notifications('2026-12-07 10:00+00');
select results_eq(
  $$ select dedup_key, notify_on, data from public.notifications
     where user_id = 'aaaaaaaa-0000-4000-8000-000000000001' and kind = 'trial' $$,
  format($$ values ('trial:%s:2026-12-10'::text, '2026-12-07'::date, '{"amount": 40, "currency": "RON"}'::jsonb) $$,
         current_setting('test.disney')),
  'trial: created 3 days before the end, with the price that will be charged'
);
select is(public.generate_trial_notifications('2026-12-07 10:00+00'), 0, 'trial: running again creates nothing');
select public.generate_trial_notifications('2026-12-09 10:00+00');
select is(pg_temp.count_of('aaaaaaaa-0000-4000-8000-000000000001', 'trial'), 1, 'trial: a later run does not repeat it');

-- Price change: Spotify goes from 10 to 12 RON on 2027-01-05 ----------------------------
insert into public.price_points (subscription_id, effective_date, amount)
values (current_setting('test.spotify')::uuid, '2027-01-05', 12);

select public.generate_price_change_notifications('2026-12-20 10:00+00');
select is(pg_temp.count_of('aaaaaaaa-0000-4000-8000-000000000001', 'price'), 0, 'price: nothing 16 days before the change');

select public.generate_price_change_notifications('2026-12-29 10:00+00');
select results_eq(
  $$ select dedup_key, due_date, notify_on, data from public.notifications
     where user_id = 'aaaaaaaa-0000-4000-8000-000000000001' and kind = 'price' $$,
  format($$ values ('price:%s:2027-01-05'::text, '2027-01-05'::date, '2026-12-29'::date,
                    '{"oldAmount": 10, "newAmount": 12, "changePercent": 20.0, "currency": "RON"}'::jsonb) $$,
         current_setting('test.spotify')),
  'price: announced 7 days before, with old and new price'
);
select is(public.generate_price_change_notifications('2026-12-29 10:00+00'), 0, 'price: running again creates nothing');

-- A plan the user picked is not a provider price change.
insert into public.price_points (subscription_id, effective_date, amount, is_plan_change)
values (current_setting('test.spotify')::uuid, '2027-02-05', 15, true);
select public.generate_price_change_notifications('2027-02-01 10:00+00');
select is(pg_temp.count_of('aaaaaaaa-0000-4000-8000-000000000001', 'price'), 1, 'price: a plan switch is not announced');

-- Budget: Bogdan spends 10 RON a month, budget 15 RON -----------------------------------
select public.generate_budget_notifications('2026-12-01 10:00+00');
select is(pg_temp.count_of('bbbbbbbb-0000-4000-8000-000000000002', 'budget'), 0, 'budget: nothing while under budget');

-- He adds a yearly plan of 120 RON, which counts as 10 RON a month: 20 > 15.
select set_config('request.jwt.claims', '{"sub": "bbbbbbbb-0000-4000-8000-000000000002", "role": "authenticated"}', true);
set local role authenticated;
select public.create_subscription(
  '{"name": "Cloud", "price": 120, "currency": "RON", "cycle": "yearly", "nextDate": "2027-03-01",
    "category": "cloud", "reminderDays": 3, "usage": "daily"}', '2026-12-01');
reset role;

select public.generate_budget_notifications('2026-12-02 10:00+00');
select results_eq(
  $$ select dedup_key, notify_on, data from public.notifications
     where user_id = 'bbbbbbbb-0000-4000-8000-000000000002' and kind = 'budget' $$,
  $$ values ('budget:2026-12'::text, '2026-12-02'::date, '{"budget": 15, "monthlyCost": 20, "currency": "RON"}'::jsonb) $$,
  'budget: alert when the monthly cost goes over the budget'
);
select is(public.generate_budget_notifications('2026-12-02 10:00+00'), 0, 'budget: running again creates nothing');
select public.generate_budget_notifications('2026-12-20 10:00+00');
select is(pg_temp.count_of('bbbbbbbb-0000-4000-8000-000000000002', 'budget'), 1, 'budget: only one alert per month');
select public.generate_budget_notifications('2027-01-02 10:00+00');
select is(pg_temp.count_of('bbbbbbbb-0000-4000-8000-000000000002', 'budget'), 2, 'budget: a new month gets a new alert');

-- Preferences ---------------------------------------------------------------------------
update public.profiles set notify_budget = false where id = 'bbbbbbbb-0000-4000-8000-000000000002';
select public.generate_budget_notifications('2027-02-02 10:00+00');
select is(pg_temp.count_of('bbbbbbbb-0000-4000-8000-000000000002', 'budget'), 2, 'budget: no alert when switched off');

update public.profiles set notify_renewals = false where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select public.generate_renewal_notifications('2026-12-03 10:00+00');
select is(pg_temp.count_of('aaaaaaaa-0000-4000-8000-000000000001', 'renewal'), 0, 'renewal: no reminder when switched off');

set local role authenticated;
select throws_ok(
  $$ select public.generate_budget_notifications() $$,
  '42501', null,
  'users cannot run the jobs'
);

select * from finish();
rollback;
