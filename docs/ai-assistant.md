# SlotDesk AI Assistant: spec and plan

A chat panel in the dashboard. An owner asks "who is booked on Tuesday?" or "what did we
earn last week?" and gets an answer from SlotDesk's own data. The assistant can also
*propose* a booking status change; nothing changes until the owner clicks Confirm.

Status: F1 done (chat loop and read tools, fake model, tests). F2 is next.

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
| US-8 | Either language | Answers follow the question's language; all UI text is in `en.ts` and `id.ts`. |

## Architecture

1. The panel posts `{ businessId, messages }` to `POST /api/assistant`. `businessId` is
   the business open in the dashboard (`?b=<slug>` in the URL); the route checks the user is a
   member (`getMyBusinesses`, RLS) and answers 404 otherwise. The model never chooses it.
2. The route uses the SSR client (`src/lib/supabase/server.ts`): every read runs as the
   signed-in user. `admin.ts` is not used.
3. `runAssistant` (`src/lib/assistant/run.ts`) sends the last 10 messages, the system
   prompt (business name, time zone, currency, today's local date and weekday, role) and
   the tools to the model, and runs tool calls, at most 5 per question.
4. Write actions (F2) come back only as proposal cards. Data changes through a separate
   confirm endpoint after a click, via `changeBookingStatus()` (the dashboard's and the
   MCP server's code path).

### Tools

| Tool | Kind | Input | Notes |
| --- | --- | --- | --- |
| `list_bookings` | read | `date` (YYYY-MM-DD), `days` (1-31) | `src/lib/booking-list.mts`, shared with the MCP server |
| `revenue_summary` | read, owners only | `from`, `to` (at most 92 days) | `summarizeRevenue()` in `src/lib/stats.ts`, same rules as the dashboard |
| `propose_status_change` (F2) | proposal | `booking_id`, `status` | writes nothing; returns a card and a signed token |

Inputs are checked with zod; a bad input goes back to the model as an error result.

### Confirmation flow (F2)

1. The model calls `propose_status_change`.
2. The server re-reads the booking as the user and signs a token (HMAC, server-only
   secret) holding: token id, user, business, booking, new status, the booking's current
   status, and an expiry of 10 minutes.
3. The UI shows the card; the owner clicks Confirm or Cancel.
4. Confirm sends the token to the confirm endpoint. The server checks the signature, the
   user, the expiry and that the booking's status is still the one in the token, then
   **records the token id in `assistant_proposals` (primary key)**, and only then calls
   `changeBookingStatus()`.
5. Results, including `NOT_ALLOWED` or `REFUND_FAILED`, are shown as they are.

Why the table: checking the status alone does not stop a replay. A token made to cancel a
confirmed booking would pass again after the booking is cancelled and restored to
confirmed. The primary key makes each token single-use, enforced by Postgres.

The worst a prompt injection can do is put a wrong card on screen: execution needs a
click and a valid, unused token.

## Security

- `ANTHROPIC_API_KEY` and the HMAC secret are server-only (never `NEXT_PUBLIC_`).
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
| Messages per user per hour | 30 | F4 |
| Demo: messages per IP per hour | 10 (the demo login is shared, so a per-user limit would be shared by every visitor) | F4 |
| Tokens per business per day (and the whole demo per day) | set from the first eval's usage | F4 |
| Monthly spend | set in the Anthropic Console | F0 |

## Data and schema (F2, F4)

- `assistant_usage`: `id`, `business_id`, `user_id`, `ip_hash` (demo limit), `created_at`,
  `model`, `input_tokens`, `output_tokens`, `tool_calls`, `outcome` (`answered`,
  `proposed`, `tool_limit`, `refused`, `truncated`, `rate_limited`, `budget_exceeded`,
  `error`). Written through an RPC that checks membership; members read their own
  business's rows. Indexes on `(business_id, created_at)` and `(user_id, created_at)`.
- `assistant_proposals`: `token_id` (primary key), `business_id`, `booking_id`,
  `user_id`, `used_at`. Inserted by the confirm endpoint.
- Conversations are not stored.
- Each migration: exact grants, clean advisors, and an RLS test in `e2e/`.

## Testing

| Layer | What | How | When |
| --- | --- | --- | --- |
| Pure logic | revenue math, dates, token signing | Playwright tests without a browser | CI |
| Fake model | tool loop, limits, cards, confirm, expired, forged or replayed tokens | `ASSISTANT_FAKE_MODEL=1`: the question scripts the tool calls | CI |
| RLS and roles | other businesses, staff limits, usage rows | real users on local Supabase | CI |
| UI | log in, ask, card, Confirm, status changes in the list | Playwright, fake model | CI |
| Model eval | 30 real questions on seed data | real model, report kept | by hand (`workflow_dispatch`) |

Eval set: 10 schedule, 6 revenue, 6 proposals, 4 ambiguous, 4 prompt injection. Expected
answers are computed from the database at run time (the demo resets daily). Target:
**at least 27 of 30, and 4 of 4 injection cases.** Compare the default model
(`claude-opus-5-5`) with a cheaper one through `ASSISTANT_MODEL` and keep the cheapest
that meets the target.

## Plan

| Phase | Work | Done when | State |
| --- | --- | --- | --- |
| F0 | API key, monthly spend limit, env vars | key in `.env.local` and Vercel only | waiting: needed from F6 on |
| F1 | `POST /api/assistant`, read tools, loop, fake model | read tools and limits pass in `e2e/assistant.spec.ts` | done |
| F2 | `propose_status_change`, signed token, `assistant_proposals`, confirm endpoint | forged, expired, changed and replayed tokens are refused | next |
| F3 | panel in `dashboard/shell.tsx`, card, loading and errors, i18n | US-3 works on desktop and mobile | |
| F4 | `assistant_usage`, per-user, per-IP and daily limits | advisors clean, limits show clear messages | |
| F5 | fake-model specs for US-1 to US-7 | CI green with no API call | |
| F6 | 30-case eval, runner, report | 27/30 and 4/4 injection | needs the API key |
| F7 | demo release, video, case study, README | portfolio item ready | |
