# Subtrack backend

Node + TypeScript + Express. Node runs the `.ts` files directly, so there is no build step.

## Run it locally

```bash
npx supabase start            # local database (needs Docker Desktop running)
cp backend/.env.example backend/.env   # then fill in the values from `npx supabase status`
npm run dev:backend           # http://localhost:3000, restarts on save
```

## API

Every `/api/subscriptions` and `/api/notifications` request needs the user's Supabase access token:
`Authorization: Bearer <session.access_token>`.

| Method | Path | Returns |
|---|---|---|
| GET | `/api/health` | `{ ok, services }` (no token needed) |
| GET | `/api/catalog` (or `/api/services`) | `{ services, popularIds }` (no token needed). Optional filters: `?category=video`, `?popular=true`, `?search=netf` |
| GET | `/api/catalog/{id}` (or `/api/services/{id}`) | a single `CatalogService` with `defaults`, `student`, `cheaper`, `annual` offers, or 404 (no token needed) |
| GET | `/api/subscriptions` | `{ subscriptions, totals, baseCurrency }`. Optional filters: `?status=active\|trial\|paused\|cancelled`, `?category=video`, `?serviceId=netflix`, `?search=net`, `?minMonthly=10`, `?maxMonthly=100`, `?sort=next\|cost\|name`, `?order=asc\|desc`, `?today=yyyy-MM-dd` |
| POST | `/api/subscriptions` | `201` created `Subscription` from `SubscriptionInput` (`{ name, price, currency, cycle, nextDate, serviceId?, plan?, isTrial?, category?, paymentMethod?, reminderDays?, usage?, notes?, today? }`) |
| GET | `/api/subscriptions/{id}` | a single `Subscription`, or 404 |
| PATCH | `/api/subscriptions/{id}` | updated `Subscription` (supports both full `SubscriptionInput` and partial JSON patches; `PUT` also supported for full replacement) |
| DELETE | `/api/subscriptions/{id}` | `{ deleted: Subscription }` snapshot for Undo, or 404 |
| POST | `/api/subscriptions/{id}/pause` | paused `Subscription` (409 if already paused or cancelled) |
| POST | `/api/subscriptions/{id}/resume` | resumed `Subscription` (409 if not paused) |
| POST | `/api/subscriptions/{id}/cancel` | cancelled `Subscription` |
| POST | `/api/subscriptions/{id}/switch-plan` | updated `Subscription` applying `{ plan?, price, cycle, today? }` from the next charge (`kind: "plan"`) |
| GET | `/api/subscriptions/{id}/price-history` | `{ subscriptionId, name, currency, initialPrice, currentPrice, points, changes }` |
| POST | `/api/subscriptions/{id}/price-history` | `201` updated `Subscription` after recording `{ amount, effectiveDate, isPlanChange? }` |
| GET | `/api/subscriptions/{id}/payments` | `{ upcoming, past, totalPaid, totalPaidBase, monthlyEquivalentBase, yearlyEquivalentBase }` |
| GET | `/api/subscriptions/upcoming` | `{ charges, summary }` for upcoming renewals in `?days=30` (`1..730`) |
| GET | `/api/subscriptions/charges` | `{ charges, summary }` for all charges between `?from=yyyy-MM-dd&to=yyyy-MM-dd` (`paid` vs `scheduled`) |
| GET | `/api/subscriptions/price-changes` | `{ changes, summary }` across all provider price changes |
| POST | `/api/subscriptions/restore` | restored `Subscription` from an Undo snapshot |
| POST | `/api/subscriptions/import` | `201` `{ subscriptions, imported }` from an exported JSON array or `{ subscriptions }` object |
| POST | `/api/subscriptions/demo` | `{ subscriptions }` seeded relative to `today` |
| DELETE | `/api/subscriptions` | `{ cleared: true }` |
| GET | `/api/notifications` | `{ notifications, unreadCount }`, newest first (max 100). `?unread=true` for unread only |
| PATCH | `/api/notifications/{id}/read` | the updated notification, or 404 |
| PATCH | `/api/notifications/read-all` | `{ updated }` |
| GET | `/api/notifications/preferences` | `NotificationPreferences` (below) |
| PUT | `/api/notifications/preferences` | the saved `NotificationPreferences`. Every field is required; a 400 says which one is wrong |

A notification:

```json
{
  "id": 4,
  "kind": "renewal",
  "dueDate": "2026-11-20",
  "notifyOn": "2026-11-17",
  "data": { "amount": 49.99, "currency": "RON" },
  "read": false,
  "readAt": null,
  "createdAt": "2026-11-18T14:05:30.182Z",
  "subscription": { "id": "ce33828a-…", "name": "Netflix", "serviceId": "netflix" }
}
```

`data` depends on `kind`:

| kind | `subscription` | `dueDate` | `data` |
|---|---|---|---|
| `renewal` | yes | payment date | `{ amount, currency }` |
| `trial` | yes | trial end (first payment) | `{ amount, currency }`: what will be charged |
| `price` | yes | date the new price applies | `{ oldAmount, newAmount, changePercent, currency }` |
| `budget` | `null` | `null` | `{ budget, monthlyCost, currency }` (same rule as `/api/analytics/budget`) |

Preferences:

```json
{
  "defaultReminderDays": 3,
  "types": { "renewal": true, "trial": true, "price": true, "budget": true },
  "channels": { "email": true, "push": false, "digest": true }
}
```

`defaultReminderDays` (1, 3 or 7) is used for new subscriptions; each subscription keeps its own
`reminderDays`, changed with `PATCH /api/subscriptions/{id}`. A type that is switched off is simply not created.

## Background jobs

`src/scheduler.ts` runs the jobs every hour and once at startup.
`src/jobs/runJob.ts` retries a failed job up to 3 times and logs every run in the `job_runs` table.

| Job | What it does |
|---|---|
| `renewal-reminders` | A `renewal` notification `reminder_days` (1, 3 or 7) before each payment of an active subscription |
| `trial-reminders` | A `trial` notification `reminder_days` before a trial ends |
| `price-change-alerts` | A `price` notification 7 days before a provider price change (or right away if it was recorded late, up to 30 days back). Plan switches made by the user are not included |
| `budget-alerts` | A `budget` notification, at most once per calendar month, when the monthly cost is over `monthly_budget` |

The logic of each job is a SQL function (`generate_*_notifications`) in `supabase/migrations`;
`src/jobs/notificationJobs.ts` lists them. A user who switched a type off is skipped.

Jobs never create the same notification twice: each one has a `dedup_key`
(e.g. `renewal:<subscription id>:2026-11-20`, `budget:2026-12`) that is unique per user in the
database. Running a job again, or twice at the same time, is always safe.
