# SlotDesk

Booking SaaS for small service businesses (salons, barbershops, clinics, studios).
Portfolio project: built and tested end to end.

**Problem:** owners take bookings over WhatsApp and spreadsheets, so slots get
double-booked and payments go unrecorded.

## Live demo
**https://slotdesk-beta.vercel.app**

| Try | How |
| --- | --- |
| Book as a customer (no account) | [/book/sharp-cuts](https://slotdesk-beta.vercel.app/book/sharp-cuts), pay the deposit with Stripe test card `4242 4242 4242 4242`, any future expiry and any CVC |
| Run the business | [Log in](https://slotdesk-beta.vercel.app/login) as owner `demo-owner@example.com` / `slotdesk-demo-2026` |
| See the staff view | Same password, `demo-rafi@example.com` |
| Switch language | EN / ID buttons on every page |

The demo is a shared sandbox: data is rebuilt every day, Stripe runs in test mode only
(no real money can move) and the demo logins cannot change their password.

## Highlights
- **Multi-business accounts with roles** (owner, staff). Row Level Security on every table:
  business A cannot read business B, proven by tests that attack the database API directly.
- **No double bookings, enforced by Postgres.** In a test, 10 parallel requests for one slot
  produce exactly 1 booking; two browsers racing for the same time get a clear "just booked" message.
- **Stripe deposits** with slot holds, server-side payment confirmation and automatic refunds.
- **Dashboard**: today's bookings, status changes, revenue chart (plain SVG, keyboard accessible).
- **English and Bahasa Indonesia**, including dates, money and server error messages.
- **Tested end to end**: 16 Playwright specs. CI runs on every push: lint, type check, build,
  all migrations on a fresh database, Supabase security advisors, full E2E suite.

## Environments
| Environment | Where | Database | Payments |
| --- | --- | --- | --- |
| Development | `npm run dev` on a laptop | Supabase project `dev` | Stripe test |
| CI | GitHub Actions | Throwaway Supabase in Docker, rebuilt from migrations on every run | Stripe test |
| Demo | Vercel (`NEXT_PUBLIC_DEMO_MODE=1`), daily reset by Vercel Cron | Separate Supabase project `demo` | Stripe test |

There is no real-money production environment yet, on purpose: the app refuses live Stripe
keys. Going live would add a third Supabase project, a separate Vercel project without demo
mode or the reset cron, a custom domain with SMTP, and live payments.
Deployment steps: [docs/deploy.md](docs/deploy.md).

## Stack
Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Supabase (Postgres, Auth, RLS) · Playwright · GitHub Actions

## Status
- [x] Stage 1: setup (Next.js, Supabase clients, Playwright, CI)
- [x] Stage 2: accounts, businesses, owner/staff roles, staff invitations
- [x] Stage 3: services, staff assignments and weekly working hours
- [x] Stage 4: public booking page (no customer account), no double bookings
- [x] Stage 5: bookings dashboard, status changes, revenue overview
- [x] Stage 6: Stripe deposits (test mode)
- [x] Stage 7: production hardening (settings, bot protection, password reset, emails, demo data, CI, mobile, security headers)

## Security model (stage 2)
- RLS on every table: a user only sees businesses they belong to.
- Memberships are never written by the client. `create_business()` makes the caller owner;
  `accept_invitation()` adds staff only for the email the invitation was sent to.
- Owners invite and remove staff; staff cannot see invitations or change roles.
- Proven by `e2e/rls.spec.ts`, which attacks the database API directly with a second account.

## Data rules (stage 3)
- Only owners manage services and who performs them; staff edit only their own working hours.
- Composite foreign keys stop a service of one business being linked to a member of another.
- An exclusion constraint (`btree_gist`) rejects overlapping working-hour ranges; a week is saved
  atomically by `set_working_hours()`, so a rejected save never leaves half a schedule.
- Services are archived, not deleted, so past bookings keep their service.
- Covered by `e2e/rls-services.spec.ts` (database) and `e2e/services-hours.spec.ts` (browser).

## Booking engine (stage 4)
- Customers book at `/book/<slug>` without an account: service, person (or anyone), day, time, details.
- **No double bookings, enforced by Postgres:** an exclusion constraint on
  `(staff_id, tstzrange(starts_at, ends_at))` for non-cancelled bookings. Two customers submitting
  the same slot at the same instant cannot both succeed; the loser gets a clear "just booked" message.
  The rule is per person, so someone who works at two businesses cannot be double-booked either.
- `create_booking()` re-checks everything server-side: active service, staff assigned to it, inside
  working hours, on the 15-minute grid, in the future, at most 60 days ahead.
- Anti-abuse: at most 3 upcoming bookings per email per business.
- Privacy: anonymous visitors cannot read the bookings table; the public page never returns staff
  emails; each customer sees only their own booking through an unguessable link, where they can cancel.
- Tested in `e2e/booking-db.spec.ts` (10 parallel requests for one slot: exactly 1 wins) and
  `e2e/booking-ui.spec.ts` (two customers in two browsers race for the same time).

## Bookings dashboard (stage 5)
- `/dashboard` opens on today's bookings: day navigation, "only mine" filter, customer contact links.
- Status changes go through `set_booking_status()`: owners change any booking, staff only their own.
  Completed / no-show only once the appointment has started; undo is allowed; restoring a cancelled
  booking fails cleanly if a customer took the time meanwhile (the exclusion constraint again).
- Owner overview: bookings today, next 7 days, revenue and no-show rate over 30 days, and a
  revenue-per-day column chart (SVG, no chart library) with keyboard-focusable bars, tooltips and a
  table view. Stats are computed by a pure function in `src/lib/stats.ts`, time zone aware.
- Removing a staff member keeps their past bookings; it is refused, with a reason, while they still
  have upcoming bookings.
- Known limit: staff can read booking prices (they need booking details), so revenue is hidden from
  them in the UI but not secret at the database level.

## Deposits with Stripe (stage 6)
- Owners set a deposit percentage. Customers then pay it on Stripe Checkout when booking.
- The booking waits as `pending_payment` and holds its slot for 45 minutes (Checkout lives 30), so
  paying at the last second never loses the slot. Expired holds stop blocking immediately.
- Payment is confirmed only on the server, with the Supabase secret key, after re-reading the
  session from Stripe: from the signed webhook and from the success page (works locally without
  the Stripe CLI). Clients cannot call `confirm_booking_payment()` at all.
- Refunds are automatic: customer cancels 24 h or more ahead, the business cancels, the slot was lost
  while paying, the booking was cancelled while the payment page was open, or a duplicate payment.
- Only `sk_test_` keys are accepted, so this demo can never move real money.
- Privileged SQL lives in a non-exposed `private` schema behind SECURITY INVOKER wrappers; the
  Supabase security advisor reports no function warnings.

## Languages
- English and Bahasa Indonesia, switchable on every page (EN / ID buttons). The choice is kept in a
  cookie; first visits follow the browser's language.
- All text lives in `src/i18n/en.ts` and `src/i18n/id.ts`. The Indonesian dictionary is typed as the
  English one, so a missing or extra key fails the build.
- Dates, times and money follow the language: "Mon, Nov 30 · 09:00 · $25.00" vs
  "Sen, 30 Nov · 09.00 · US$25,00". Server-side error messages are translated too.
- Tested in `e2e/i18n.spec.ts`.

## Production hardening (stage 7)
- **Bot protection:** browsers can no longer call `create_booking()`; only the server can, after
  verifying Cloudflare Turnstile. Without keys a Vercel production deployment refuses bookings.
- **Password reset** following the Supabase SSR flow (`/auth/confirm` + `verifyOtp`).
- **Confirmation email** with the manage link, in the customer's language, sent once per booking.
- **Settings:** business name, time zone (validated by the database), currency, deposit.
- **Demo data** rebuilt daily by Vercel Cron; demo banner with the Stripe test card.
- **CI** runs every test against a throwaway local Supabase in Docker, plus the Supabase advisors.
- **Security headers:** no framing, strict referrer policy (booking links carry a token), nosniff.
- **Mobile:** checked with screenshots at 390 px; tabs scroll, chart renders at real size.
- Deployment steps: [docs/deploy.md](docs/deploy.md).

## Run locally
1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in your Supabase project URL and anon key.
3. Apply the database schema: `npx supabase login`, `npx supabase link --project-ref <ref>`,
   then `npx supabase db push --remote`.
4. In Supabase Auth, turn off "Confirm email" for development.
5. `npm run dev`, then open http://localhost:3000

## Scripts
| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no output |
| `npm run build` | Production build |
| `npm run test:e2e` | Playwright tests (starts the app itself). Tests that need Supabase skip without real credentials. Set `E2E_PORT` if port 3000 is busy. Each full run signs up about 30 test users. Supabase limits sign-ups and sign-ins per IP, so raise "Rate limits" in Supabase Auth for a dev project, or run spec files separately. |
