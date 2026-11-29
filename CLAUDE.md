# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

Next.js 16 has breaking changes compared with older versions. Before writing Next.js code, read the guide for it in `node_modules/next/dist/docs/`. For example, middleware is now `proxy`; see `src/lib/supabase/proxy.ts`.

## Commands

```bash
npm run dev                      # dev server on :3000
npm run lint                     # ESLint
npm run typecheck                # next typegen + tsc --noEmit
npm run build
npm run test:e2e                 # all Playwright tests (starts the app itself)
npx playwright test e2e/rls.spec.ts            # one spec file
npx playwright test -g "double booking"        # tests matching a title
E2E_PORT=3001 npm run test:e2e   # when :3000 is already in use
```

- E2E tests run against a real Supabase. Tests that need credentials skip when `.env.local` has no real keys.
- A full run signs up about 30 users and can hit the Supabase Auth rate limits. If it does, run spec files separately.
- CI (`.github/workflows/ci.yml`) runs every migration on a throwaway local Supabase in Docker (`npx supabase start`). It then runs `npx supabase db advisors --level warn`, a build, and the full E2E suite against `npm run start`. Advisor warnings fail CI.

## Database / migrations

- The schema lives only in `supabase/migrations/*.sql`, and migrations are append-only. To change the schema, add a new migration: `npx supabase migration new <name>`.
- Apply migrations to the linked remote project with `npx supabase db push --remote`. Test them locally first with `npx supabase start` and `npx supabase db reset`.
- Business rules are enforced in Postgres, not in the app:
  - RLS is on every table.
  - Exclusion constraints (`btree_gist`) prevent double bookings, using `(staff_id, tstzrange)` on non-cancelled bookings, and prevent overlapping working hours.
  - Composite foreign keys stop rows of one business being linked to another business.
- Writes go through RPC functions, not direct table writes. Examples: `create_business`, `accept_invitation`, `set_working_hours`, `create_booking`, `set_booking_status`, `confirm_booking_payment`.
- Privileged SQL lives in the non-exposed `private` schema, behind `SECURITY INVOKER` wrappers.
- Table privileges are granted exactly (see `exact_table_privileges`). A new table or function needs explicit grants, and the advisors must stay clean.

## Architecture

- **App Router (`src/app`).**
  - Public pages: `/book/[slug]` (booking without an account), `/booking/[token]` (customer manage and cancel page), `/invite/[token]`.
  - Owner and staff pages: `/onboarding` and `/dashboard/*` (bookings, services, hours, team, settings).
  - API routes: `/api/stripe/webhook` and `/api/demo/reset` (Vercel Cron, checked with `CRON_SECRET`).
- **Supabase clients (`src/lib/supabase`).**
  - `client.ts`: browser client.
  - `server.ts`: SSR client that uses cookies and runs as the user, so RLS applies.
  - `admin.ts`: secret-key client, server-only.
  - `proxy.ts`: refreshes the session.
  - Pick the client deliberately. `admin.ts` is only for steps the user may not do, such as creating bookings after the Turnstile check and confirming payments.
- **Booking flow.** Browsers cannot call `create_booking()`. A server action verifies Turnstile (`src/lib/turnstile.ts`) and then calls it with the secret key. A double booking shows up as a constraint error, which is turned into a "just booked" message.
- **Deposits (`src/lib/payments.ts`).**
  - A booking with a deposit waits as `pending_payment` and holds its slot for 45 minutes. Stripe Checkout sessions last 30 minutes.
  - Payment is confirmed only on the server, after re-reading the Checkout session from Stripe. Both the webhook and the success page confirm it, so payments work locally without `stripe listen`.
  - Refunds are automatic.
  - Only `sk_test_` keys are accepted.
- **MCP server (`mcp/server.mts`).** Runs with plain Node (no build), signs in as a user (RLS applies) and changes statuses through `POST /api/bookings/status`. It may import only dependency-free modules such as `src/lib/dates.mts`, with the file extension. Tests: `e2e/mcp.spec.ts`.
- **Pure logic in `src/lib`.** `stats.ts` (dashboard stats, time zone aware), `hours.ts`, `format.ts` (locale-aware dates and money), `booking.ts`, `booking-email.ts` + `email.ts` (Resend, optional), `demo-seed.ts`.
- **i18n.** All text is in `src/i18n/en.ts` and `id.ts`. `id.ts` is typed as the English dictionary, so a missing or extra key fails the typecheck. Add every new string to both. The language is stored in a cookie and defaults to the browser's language. Server error messages are translated too.
- **Charts.** Charts are plain SVG; the project uses no chart library.

## Working rules

- Solo developer on a limited Claude plan: keep each task small, read only the files it needs, and do not run the full E2E suite unless asked. Run the spec files for the area you changed; CI runs everything.
- Before committing, run `npm run lint` and `npm run typecheck`, plus the relevant spec files.
- A schema change means a new migration, the grants it needs, and an RLS or DB test in `e2e/` that proves the rule.
- Never use `SUPABASE_SECRET_KEY` or `admin.ts` from client components, and never give a server-only key a `NEXT_PUBLIC_` prefix.
- Do not add dependencies without asking.
- Never read or print `.env.local`.

## Environments

- **Development:** `npm run dev` against the Supabase `dev` project this folder is linked to.
- **CI:** throwaway local Supabase in Docker, rebuilt from migrations on every push.
- **Demo:** https://slotdesk-beta.vercel.app on Vercel Production, with its own Supabase project, `NEXT_PUBLIC_DEMO_MODE=1`, Stripe test mode, and a daily reset by Vercel Cron (`vercel.json`). Apply migrations there with `npx supabase db push --remote=<demo-ref>`, without re-linking.
- There is no real-money production environment. Do not add live Stripe support unless asked.

## Environment variables

See `.env.example`.
- `SUPABASE_SECRET_KEY` is required, because bookings are created server-side.
- Turnstile keys are optional locally. Without them, a Vercel production deployment refuses bookings.
- Stripe, Resend and demo mode are optional.
- Deployment steps are in `docs/deploy.md`.
