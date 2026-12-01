# SlotDesk

Online booking with deposits for small service businesses: barbershops, salons, clinics, studios.
Customers book a free time and pay a deposit; owners and staff run the day from one dashboard.

**Live demo: https://slotdesk-beta.vercel.app** · Portfolio project, built and tested end to end
(not a client engagement).

![Booking page: service, person, day and time, then a Stripe deposit](docs/screenshots/booking.png)

## The problem
Small shops take bookings over WhatsApp, phone calls and a paper or spreadsheet diary.
Two customers get the same slot, no-shows cost a paid hour, and nobody knows what last
month actually earned.

## What SlotDesk does
- **Customers book without an account:** pick a service, a person (or anyone free), a day and
  a time, then pay a deposit with Stripe. They get a private link to view or cancel.
- **No double bookings,** even when two customers press "book" at the same moment.
- **Deposits with automatic refunds** when the customer cancels in time or the shop cancels.
- **One account, several businesses, two roles:** owners manage services, staff, hours and
  settings; staff see the schedule and edit only their own hours.
- **Dashboard:** today's bookings, status changes (completed, no-show, cancelled), revenue and
  no-show rate over 30 days.
- **English and Bahasa Indonesia,** including dates, money and error messages.

![Owner dashboard: key numbers, revenue per day, the day's bookings](docs/screenshots/dashboard.png)

## Try the demo
| Try | How |
| --- | --- |
| Book as a customer | [/book/sharp-cuts](https://slotdesk-beta.vercel.app/book/sharp-cuts), pay the deposit with Stripe test card `4242 4242 4242 4242`, any future expiry and any CVC |
| Run the business | [Log in](https://slotdesk-beta.vercel.app/login) as owner `demo-owner@example.com` / `slotdesk-demo-2026` |
| See the staff view | Same password, `demo-rafi@example.com` |
| Switch language | EN / ID buttons on every page |

The demo is a shared sandbox: data is rebuilt every day, Stripe runs in test mode only (no real
money can move), and the shared logins cannot change their password.

<img src="docs/screenshots/booking-mobile-id.png" alt="Booking page on a phone, in Bahasa Indonesia" width="300">

## Ask Claude about your shop (MCP)
SlotDesk includes an [MCP](https://modelcontextprotocol.io) server, so an owner or staff member can
ask Claude in plain words and Claude works on the real data:

> *"Who is booked tomorrow?"* · *"How much did we take last week?"* ·
> *"Cancel Jamie Cruz's 9:00 on Tuesday."*

| Tool | What it does |
| --- | --- |
| `list_businesses` | Your businesses, your role, and today's date in each one's time zone |
| `list_bookings` | Bookings for a day or up to 31 days: time, customer, service, staff, status, price, deposit |
| `change_booking_status` | Cancel (refunds a paid deposit), mark completed or no-show, or restore |

![Claude, asked to cancel a booking that does not match, cancels nothing and asks first](docs/screenshots/mcp-asks-before-cancel.png)

**How it stays safe:** the server holds no secret key. It signs in as you, so the database's Row
Level Security decides what it can see, and status changes go through the same server code as the
dashboard, refund included. Customer-typed text (names, emails) is returned as data, and Claude is
told never to follow instructions inside it. Proven in `e2e/mcp.spec.ts`: an owner's Claude cannot
read or cancel another shop's bookings, and staff can change only their own.

**Try it against the live demo** (needs Node.js 22.18 or newer):
```bash
git clone https://github.com/guekevn/slotdesk && cd slotdesk && npm install
claude mcp add slotdesk -e SLOTDESK_EMAIL=demo-owner@example.com -e SLOTDESK_PASSWORD=slotdesk-demo-2026 -- node "$PWD/mcp/server.mts"
```
For Claude Desktop, add this to `claude_desktop_config.json` (Settings > Developer > Edit Config):
```json
{
  "mcpServers": {
    "slotdesk": {
      "command": "node",
      "args": ["C:/path/to/slotdesk/mcp/server.mts"],
      "env": { "SLOTDESK_EMAIL": "demo-owner@example.com", "SLOTDESK_PASSWORD": "slotdesk-demo-2026" }
    }
  }
}
```
`SLOTDESK_URL` points it at another SlotDesk deployment (default: the live demo).

## AI assistant in the dashboard (beta)
A chat panel inside the dashboard answers the same questions without installing anything:
who is booked, what a period earned, and "cancel this booking". It reads as the signed-in
person (Row Level Security applies), revenue comes from the same server code as the dashboard,
and it can only **propose** a change: the owner sees a card with the booking and the deposit
that would be refunded, and nothing changes until they click Confirm. Each proposal is
single-use, belongs to one user, expires after 10 minutes, and is refused if the booking
changed in the meantime. Usage limits per user, per business and, on the demo, per visitor are
enforced in Postgres before the model is called.

The model is NVIDIA Nemotron 3 Ultra (free) through OpenRouter's Anthropic-compatible API, so
the demo costs nothing to run; the same code calls Claude directly when given an Anthropic key.
It is covered by 30 tests against a scripted stand-in model, and a 30-question eval for the real
model (prompt injection included) is ready to run. The panel stays hidden on the demo until the
model is switched on there. Case study: [docs/case-study-ai-assistant.md](docs/case-study-ai-assistant.md).

## Key decisions
| Decision | Why | Proof |
| --- | --- | --- |
| Business rules live in Postgres, not only in the app | A rule in the database holds for every client, including someone calling the API directly | 10 parallel requests for one slot create exactly 1 booking (`e2e/booking-db.spec.ts`) |
| Each business is isolated with Row Level Security | Business A must never read business B's customers | Tests log in as a second account and attack the database API (`e2e/rls.spec.ts`) |
| Payments are confirmed only on the server, after asking Stripe | A browser can fake a "paid" redirect; Stripe cannot | Real Stripe Checkout runs in the tests, in USD and in the customer's own currency (`e2e/deposits-stripe.spec.ts`) |
| The MCP server for Claude holds no secret key | It acts as the signed-in person, so even a confused or manipulated model cannot reach another shop's data | `e2e/mcp.spec.ts` tries it: the server will not list another shop's bookings, and the database refuses to change them |
| Bookings are created by the server after a bot check | A public booking form is a spam target | Browsers have no permission to call `create_booking()` at all |
| The currency is fixed when the business is created | Paid deposits are stored in that currency; switching USD to IDR would turn $50 into Rp 50 | The database refuses the change (`e2e/settings.spec.ts`) |
| Table permissions are granted exactly, column by column | Hosted and local Supabase grant different defaults; nothing should depend on defaults | Migration `exact_table_privileges` and the Supabase security advisors in CI |

## Found by testing, fixed before customers did
| What went wrong | How it was found | Fix and guard |
| --- | --- | --- |
| On the hosted database the server had no table permissions, and the error was silently ignored, so confirmation emails and payment checks would quietly fail | Running the E2E suite against a real Supabase project, not only the local one | Explicit grants, every database error checked, `e2e/server-role.spec.ts` |
| A payment lookup failed because two tables had no direct link | Same run | Foreign key migration, covered by the same spec |
| Stripe moved its card form into a frame and started offering the visitor's own currency | The Stripe tests broke | Tests updated; the server keeps checking the amount in the business currency |
| Saved settings appeared not to save: the screen jumped back to the old value | Manual test of the live demo | All forms keep their values after saving; regression test |
| A second booking attempt after a failed one was always refused as "not a robot" | Code review while fixing the above | The bot check gets a fresh token after every failed attempt |
| The sign-up confirmation email linked to `localhost` | Manual test of the live demo | Links point to the site that sent them; the deploy guide lists the auth URL settings |
| A user whose session had been revoked on the server bounced forever between the login page and the dashboard | Manual test on the local server | The login page also asks the Auth server and clears a dead session; `e2e/session-revoked.spec.ts` |
| The assistant's confirmation cards could appear in a different order from the model's reply | Writing one test per user story | Cards keep the model's order; `e2e/assistant-stories.spec.ts` |

## How it is built and checked
- **Stack:** Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Supabase (Postgres, Auth, RLS) ·
  Stripe Checkout · Cloudflare Turnstile · Anthropic SDK (tool use) via OpenRouter · MCP (Model Context Protocol) ·
  Playwright · GitHub Actions · Vercel.
- **75 end-to-end tests in 23 Playwright specs,** against a real database: browser flows, database
  security, payments with real Stripe Checkout in test mode, the MCP server driven like Claude drives it,
  and the dashboard assistant against a scripted model.
- **CI on every push:** lint, type check, build, all migrations on a fresh database, Supabase
  security advisors (any warning fails the build), then the full E2E suite.
- **Three environments:** development, CI (a throwaway database per run) and the public demo, each
  with its own database. The app refuses live Stripe keys, so no real money can move.
- Details of every rule and the test that proves it: [docs/architecture.md](docs/architecture.md).
  Deployment: [docs/deploy.md](docs/deploy.md).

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
| `npm run eval:assistant` | The assistant's 30-question eval against the real model (needs the gateway variables or `ANTHROPIC_API_KEY`; free on Nemotron, but a run takes about 70-90 model requests). `ASSISTANT_EVAL_MODE=oracle`, `null` or `error` runs the free self-checks. |
| `npm run test:e2e` | Playwright tests (starts the app itself). Tests that need Supabase skip without real credentials. Set `E2E_PORT` if port 3000 is busy. Each full run signs up about 30 test users. Supabase limits sign-ups and sign-ins per IP, so raise "Rate limits" in Supabase Auth for a dev project, or run spec files separately. |
