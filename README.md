# SlotDesk

Booking SaaS for small service businesses (salons, barbershops, clinics, studios).
Portfolio project: built and tested end to end.

**Problem:** owners take bookings over WhatsApp and spreadsheets, so slots get
double-booked and payments go unrecorded.

**Planned features**
- Multi-business accounts with roles (owner, staff, customer); each business only sees its own data
- Services, staff working hours, and a public booking page
- Double bookings rejected by the database, even when two customers book at the same moment
- Dashboard: today's bookings, status changes, revenue
- Deposits with Stripe (test mode)

**Quality**
- Row Level Security tests (business A cannot read business B)
- Playwright end-to-end tests for the main flows
- CI on every push: lint, type check, build, E2E

## Stack
Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Supabase (Postgres, Auth, RLS) · Playwright · GitHub Actions

## Status
- [x] Stage 1: setup (Next.js, Supabase clients, Playwright, CI)
- [x] Stage 2: accounts, businesses, owner/staff roles, staff invitations
- [ ] Stage 3: services and staff working hours
- [ ] Stage 4: public booking page, no double bookings
- [ ] Stage 5: dashboard and revenue
- [ ] Stage 6: Stripe deposits (test mode)
- [ ] Stage 7: hardening, case study

## Security model (stage 2)
- RLS on every table: a user only sees businesses they belong to.
- Memberships are never written by the client. `create_business()` makes the caller owner;
  `accept_invitation()` adds staff only for the email the invitation was sent to.
- Owners invite and remove staff; staff cannot see invitations or change roles.
- Proven by `e2e/rls.spec.ts`, which attacks the database API directly with a second account.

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
| `npm run test:e2e` | Playwright tests (starts the app itself). Tests that need Supabase skip without real credentials. Each run signs up 7 test users, so many runs in a row can hit the Supabase sign-up rate limit. |
