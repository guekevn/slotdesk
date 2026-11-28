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

## Run locally
1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in your Supabase project URL and anon key.
3. `npm run dev`, then open http://localhost:3000

## Scripts
| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no output |
| `npm run build` | Production build |
| `npm run test:e2e` | Playwright tests (starts the app itself) |
