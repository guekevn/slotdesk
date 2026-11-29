# SlotDesk architecture and rules

How each part of SlotDesk works and which test proves it. The project overview is in the
[README](../README.md); deployment steps are in [deploy.md](deploy.md).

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

## Security model
- RLS on every table: a user only sees businesses they belong to.
- Memberships are never written by the client. `create_business()` makes the caller owner;
  `accept_invitation()` adds staff only for the email the invitation was sent to.
- Owners invite and remove staff; staff cannot see invitations or change roles.
- Proven by `e2e/rls.spec.ts`, which attacks the database API directly with a second account.

## Data rules
- Only owners manage services and who performs them; staff edit only their own working hours.
- Composite foreign keys stop a service of one business being linked to a member of another.
- An exclusion constraint (`btree_gist`) rejects overlapping working-hour ranges; a week is saved
  atomically by `set_working_hours()`, so a rejected save never leaves half a schedule.
- Services are archived, not deleted, so past bookings keep their service.
- Covered by `e2e/rls-services.spec.ts` (database) and `e2e/services-hours.spec.ts` (browser).

## Booking engine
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

## Bookings dashboard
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

## Deposits with Stripe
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

## Production hardening
- **Bot protection:** browsers can no longer call `create_booking()`; only the server can, after
  verifying Cloudflare Turnstile. Without keys a Vercel production deployment refuses bookings.
- **Password reset** following the Supabase SSR flow (`/auth/confirm` + `verifyOtp`).
- **Confirmation email** with the manage link, in the customer's language, sent once per booking.
- **Settings:** business name, time zone (validated by the database), deposit. The currency is
  chosen once when the business is created and is fixed afterwards: prices, bookings and paid
  Stripe deposits are amounts in that currency, so changing it would relabel money without
  converting it. The database refuses the change (`e2e/settings.spec.ts`).
- **Demo data** rebuilt daily by Vercel Cron; demo banner with the Stripe test card.
- **CI** runs every test against a throwaway local Supabase in Docker, plus the Supabase advisors.
- **Security headers:** no framing, strict referrer policy (booking links carry a token), nosniff.
- **Mobile:** checked with screenshots at 390 px; tabs scroll, chart renders at real size.
- Deployment steps: [docs/deploy.md](docs/deploy.md).

## MCP server
- `mcp/server.mts` is a stdio MCP server (official TypeScript SDK) that Node runs directly, without a
  build step. Tools: `list_businesses`, `list_bookings`, `change_booking_status`.
- It signs in with the person's email and password and fetches the public Supabase URL and key from
  `GET /api/mcp/config`. Every read runs under that user's RLS; it never has the secret key.
- Status changes call `POST /api/bookings/status` with the user's access token. That route and the
  dashboard share `changeBookingStatus()` (`src/lib/booking-status.ts`), so a cancel by the business
  refunds a paid deposit whichever way it arrives.
- Shared date helpers live in `src/lib/dates.mts`, which has no imports so Node can load it as is.
- Customer-typed fields come back under `customer` and the server instructions tell the model to treat
  them as data only (prompt injection through a booking name).
- Tested in `e2e/mcp.spec.ts`, which starts the server over stdio like Claude Desktop does: business
  isolation at the server and at the database, staff limits, wrong password, unauthenticated API calls.

## User interface details
- Forms keep what the user typed after a submit (React resets forms after an action, which put
  saved values back to their old state). See `src/components/keep-values.ts`.
- Page changes that wait for the server show a bar and spinner, driven by `useLinkStatus` from
  `next/link` (`src/components/navigation-progress.tsx`; import `Link` from there).
- Password fields have a show/hide button; the Turnstile widget fetches a new token after a
  failed booking, because a token is valid for one check only.
