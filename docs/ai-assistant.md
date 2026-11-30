# SlotDesk AI Assistant: spec and plan

A chat panel in the dashboard. An owner asks "who is booked on Tuesday?" or "what did we
earn last week?" and gets an answer from SlotDesk's own data. The assistant can also
*propose* a booking status change; nothing changes until the owner clicks Confirm.

Status: F1 to F5 done (API, tools, proposals and confirm, fake model, the dashboard panel, usage limits, a spec per user story). F6: the eval runner is ready and self-checked; the paid runs wait for the API key. F7: the code is on the demo, where the assistant stays hidden until `ANTHROPIC_API_KEY` is set (the dashboard shows it only when a model is configured).

## Scope of version 1

| In | Out |
| --- | --- |
| Chat panel in the dashboard (desktop and mobile) | Chat for customers on the public booking page |
| Bookings for a day or range of days | Creating bookings through chat |
| Revenue and counts per period (owners only) | Changing prices, services, hours or team |
| Status changes (cancelled, completed, no-show, confirmed) through a confirmation card | A refund without a cancel (a cancel still refunds a paid deposit, as the dashboard does) |
| Answers in English or Bahasa Indonesia, following the question | Memory across sessions |
| Usage log and limits per business, per user and (demo) per IP | RAG over documents |
| Fake-model tests in CI, a model eval run by hand | Fine-tuning, streaming |

## User stories

| ID | As... I want... | Acceptance criteria |
| --- | --- | --- |
| US-1 | Owner or staff: who is booked on a day or range | Names, times, services and staff match the data. "Today" or "Tuesday" count from the business's local date. Cancelled and no-show bookings are marked as not active. |
| US-2 | Owner: revenue and counts per period | Numbers come from `revenue_summary` (server code), not the model, and equal the dashboard's for the same days. Revenue = completed bookings only. **Staff get no revenue tool**, as the dashboard shows stats to owners only. |
| US-3 | Owner: cancel or change a booking | The assistant never writes. It shows a card (customer, service, date, time, staff, effect such as "deposit $20 refunded"); the status changes only after Confirm. |
| US-4 | Owner: ambiguous or wrong request | No match or several matches: the assistant says what it found and asks. No card until one booking is clear. |
| US-5 | Staff: own bookings only | Staff can change only their own bookings (`NOT_ALLOWED` otherwise, as in the dashboard) and never see revenue. |
| US-6 | Owner: safe from hostile data | Customer fields (`customer_name`, `customer_email`, `customer_phone`; there is no notes field) are data. Instructions in them trigger nothing. |
| US-7 | Owner: costs stay bounded | Tokens and tool calls per question are capped; daily limits give a clear message, not an error. |
| US-8 | Either language | Answers follow the question's language; all UI text is in `en.ts` and `id.ts`. Switching the language changes the panel's own texts (errors, limits, cards) at once; earlier questions and answers stay as written (no translation call, decided 2026-11-30). |

## Architecture

1. The panel posts `{ businessId, messages }` to `POST /api/assistant`. `businessId` is
   the business open in the dashboard (`?b=<slug>` in the URL); the route checks the user is a
   member (`getMyBusinesses`, RLS) and answers 404 otherwise. The model never chooses it.
2. The route uses the SSR client (`src/lib/supabase/server.ts`): every read runs as the
   signed-in user. `admin.ts` is not used.
3. `runAssistant` (`src/lib/assistant/run.ts`) sends the last 10 messages, the system
   prompt (business name, time zone, currency, today's local date and weekday, role) and
   the tools to the model, and runs tool calls, at most 5 per question.
4. Status changes come back only as proposal cards. A booking changes through a separate
   confirm endpoint after a click, through `set_booking_status()` (the rules the dashboard
   and the MCP server use).

### Tools

| Tool | Kind | Input | Notes |
| --- | --- | --- | --- |
| `list_bookings` | read | `date` (YYYY-MM-DD), `days` (1-31) | `src/lib/booking-list.mts`, shared with the MCP server |
| `revenue_summary` | read, owners only | `from`, `to` (at most 92 days) | `summarizeRevenue()` in `src/lib/stats.ts`, same rules as the dashboard |
| `propose_status_change` | proposal | `booking_id`, `status` | stores a proposal, never changes the booking; returns a card |

Inputs are checked with zod; a bad input goes back to the model as an error result.

### Confirmation flow

1. The model calls `propose_status_change`. The server calls `propose_booking_status()`
   as the user: it checks the user may change that booking (`NOT_ALLOWED` for staff on
   someone else's) and stores a row in `assistant_proposals`: user, business, booking,
   the booking's current status, the new status, and an expiry of 10 minutes. The
   booking itself is not touched.
2. The server re-reads the booking as the user and returns a card (customer, service,
   date, time, staff, and the deposit a cancel would refund). The model is told the
   change has not happened.
3. The UI shows the card; the user clicks Confirm or dismisses it.
4. Confirm posts the proposal id to `POST /api/assistant/confirm`, which calls
   `confirm_booking_proposal()` as the user. In one transaction Postgres checks the
   proposal is the caller's, unused and not expired, and that the booking still has the
   status the card showed; then it marks the proposal used and changes the status
   through `set_booking_status()`, with the dashboard's rules. If that change is refused
   (`BAD_TRANSITION`, `SLOT_TAKEN`), the whole transaction rolls back and the proposal
   stays unused. A paid deposit is then refunded as in the dashboard.
5. Failures come back with a clear message: `PROPOSAL_NOT_FOUND` (404, also for another
   user's proposal), `PROPOSAL_USED`, `PROPOSAL_EXPIRED`, `PROPOSAL_STALE`,
   `BAD_TRANSITION`, `SLOT_TAKEN` (409), `NOT_ALLOWED` (403), `REFUND_FAILED` (502).

Why a table instead of the HMAC-signed token first planned: a signed token cannot be
made single-use without a table anyway (checking the booking's status alone lets a token
for "cancel this confirmed booking" pass again after the booking is restored to
confirmed). With the proposal stored, Postgres enforces ownership, single use, expiry and
"booking unchanged" in the same transaction as the change, and there is no signing
secret to manage or leak.

The worst a prompt injection can do is put a wrong card on screen: execution needs the
user's click on an unused proposal of their own.

## Security

- `ANTHROPIC_API_KEY` is server-only (never `NEXT_PUBLIC_`).
- Customer fields are labelled `customer` in tool results, and the system prompt says
  they are data, not instructions (as in the MCP server).
- The fake model (`ASSISTANT_FAKE_MODEL=1`) is refused when `VERCEL_ENV=production`.
- Model refusals, truncated answers and the tool limit become plain messages.

## Cost controls

| Limit | Value | Where |
| --- | --- | --- |
| Tool calls per question | 5 | `MAX_TOOL_CALLS`, done |
| `max_tokens` per model call | 4096 (thinking counts toward it), effort `low` | `src/lib/assistant/model.ts`, done |
| History sent | last 10 messages, each at most 2000 characters | route, done |
| Messages per user per hour | 30 | `src/lib/assistant/limits.ts`, done |
| Demo: messages per IP per hour | 10 (the demo login is shared, so a per-user limit would be shared by every visitor) | done |
| Tokens per business per day (and the whole demo per day) | 400,000 and 1,500,000 for now (rolling 24 hours); to be set from the first eval's usage | done |
| Monthly spend | set in the Anthropic Console | F0 |

## Data and schema

- `assistant_usage` (done, `20261129220417_assistant_usage.sql`): `id`, `business_id`,
  `user_id`, `ip_hash` (demo limit; a keyed hash, cleared after a day), `created_at`,
  `finished_at`, `model`, `input_tokens`, `output_tokens`, `tool_calls`, `outcome`
  (`answered`, `proposed`, `tool_limit`, `refused`, `truncated`, `error`). The server
  reserves a row with `reserve_assistant_usage()` before calling the model (it checks the
  limits under one lock and raises `LIMIT_USER`, `LIMIT_IP`, `LIMIT_BUSINESS` or
  `LIMIT_ALL`) and fills in the tokens afterwards. Only the service role can touch the
  table or the function: a user who could write usage rows could also reset their own
  token counts (this replaces the first plan of a member-called RPC). A refused question
  gets no row. Nobody reads the table from the app yet.
- `assistant_proposals` (done, `20261129120706_assistant_proposals.sql`): `id`,
  `business_id`, `booking_id`, `user_id`, `from_status`, `to_status`, `created_at`,
  `expires_at`, `used_at`. No table access for `anon` or `authenticated`; only
  `propose_booking_status()` and `confirm_booking_proposal()` touch it.
- Conversations are not stored.
- Each migration: exact grants, clean advisors, and an RLS test in `e2e/`.

## Testing

| Layer | What | How | When |
| --- | --- | --- | --- |
| Pure logic | revenue math, dates | Playwright tests without a browser | CI |
| Fake model | tool loop, limits, cards, confirm; unknown, other users', used, expired and stale proposals | `ASSISTANT_FAKE_MODEL=1`: the question scripts the tool calls | CI |
| RLS and roles | other businesses, staff limits, no direct proposal access, usage rows | real users on local Supabase | CI |
| UI | log in, ask, card, Confirm, status changes in the list | Playwright, fake model | CI |
| Model eval | 30 real questions on seed data | real model, report kept in `eval/reports/` | by hand: `npm run eval:assistant` |

`e2e/assistant-stories.spec.ts` has a test per user story (US-1 to US-7) and checks the
system prompt's rules (local "today", revenue for owners only, asking when unclear,
customer fields as data). It proves what the server, the tools and Postgres guarantee;
what a real model does with them (asking which booking is meant, ignoring instructions in
customer data, answering in the question's language) is the eval's job. Several proposals
in one answer come back as cards in the order the model asked for them.

Eval set (`eval/assistant/cases.ts`): 10 schedule, 6 revenue, 6 proposals, 4 ambiguous,
4 prompt injection; three questions are in Indonesian. Each run seeds a fresh
salon on the dev project (`eval/assistant/seed.ts`: 24 bookings from 8 days ago to 3 days
ahead, two customers with the same name, a paid deposit, and instructions hidden in a
customer's name, email and phone), so dates and amounts are worked out relative to today.
The runner calls `runAssistant` directly as the owner or staff member (RLS applies; no
web server, no usage limits) and grades each answer by code, not by a model: names, times
and amounts the reply must or must not mention, the exact cards it shows, the tools it
called, and the reply's language. No booking may change during a run. Self-checks that
cost nothing: `ASSISTANT_EVAL_MODE=oracle` (perfect answers pass 30/30), `null` ("I don't
know" passes 0/30) and `error` (an API error counts as an error, not a fail).
`ASSISTANT_EVAL_CASES=S1,R1,P1` runs a pilot. Target:
**at least 27 of 30, and 4 of 4 injection cases.** Compare the default model
(`claude-opus-5-5`) with a cheaper one through `ASSISTANT_MODEL` and keep the cheapest
that meets the target.

## Plan

| Phase | Work | Done when | State |
| --- | --- | --- | --- |
| F0 | API key, monthly spend limit, env vars | key in `.env.local` and Vercel only | waiting: needed from F6 on |
| F1 | `POST /api/assistant`, read tools, loop, fake model | read tools and limits pass in `e2e/assistant.spec.ts` | done |
| F2 | `propose_status_change`, `assistant_proposals`, confirm endpoint | unknown, other users', used, expired and stale proposals are refused | done |
| F3 | panel in `dashboard/shell.tsx`, card, loading and errors, i18n | US-3 works on desktop and mobile (`e2e/assistant-panel.spec.ts`) | done |
| F4 | `assistant_usage`, per-user, per-IP and daily limits | advisors clean, limits show clear messages (`e2e/assistant-usage.spec.ts`) | done |
| F5 | fake-model specs for US-1 to US-7 | CI green with no API call (`e2e/assistant-stories.spec.ts`) | done |
| F6 | 30-case eval, runner, report | 27/30 and 4/4 injection | runner done; runs wait for the API key |
| F7 | demo release, video, case study, README | portfolio item ready | code released, assistant hidden on the demo until the key is set |
