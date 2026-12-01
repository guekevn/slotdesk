# SlotDesk AI Assistant: technical specification

## 1. Summary

### TSD

| Item | Value |
| --- | --- |
| Document | SlotDesk AI Assistant: technical specification |
| Feature | A chat panel in the dashboard that answers questions about bookings and revenue from SlotDesk's own data, and *proposes* booking status changes that change nothing until the user clicks Confirm |
| Users | Business owners and staff (signed in, dashboard) |
| Status | F1 to F5 done (API, tools, proposals and confirm, fake model, the dashboard panel, usage limits, a spec per backend story). Model chosen 2026-12-01: **NVIDIA Nemotron 3 Ultra (free) through OpenRouter**. Tried by hand on the local server (schedule, revenue, Indonesian, an ambiguous cancel, a card) and one eval case passed; the full 30-case eval waits for the free daily quota. F7: the code is on the demo, where the assistant stays hidden until the gateway variables are set on Vercel (the dashboard shows it only when a model is configured). |
| Model | `ASSISTANT_MODEL=nvidia/nemotron-3-ultra-550b-a55b:free` through `ASSISTANT_GATEWAY_URL=https://openrouter.ai/api` (OpenRouter's Anthropic-compatible Messages API) and `ASSISTANT_GATEWAY_KEY`. The code uses the Anthropic SDK either way: without the gateway variables it calls Claude directly with `ANTHROPIC_API_KEY` (default `claude-opus-5-5`). |
| Related | [Case study](case-study-ai-assistant.md) · [Architecture](architecture.md) · MCP server (`mcp/server.mts`, same booking tools) |

| In scope (version 1) | Out of scope |
| --- | --- |
| Chat panel in the dashboard (desktop and mobile) | Chat for customers on the public booking page |
| Bookings for a day or range of days | Creating bookings through chat |
| Revenue and counts per period (owners only) | Changing prices, services, hours or team |
| Status changes (cancelled, completed, no-show, confirmed) through a confirmation card | A refund without a cancel (a cancel still refunds a paid deposit, as the dashboard does) |
| Answers in English or Bahasa Indonesia, following the question | Memory across sessions; translating earlier messages on a language switch |
| Usage log and limits per business, per user and (demo) per IP | RAG over documents |
| Fake-model tests in CI, a model eval run by hand | Fine-tuning, streaming |

### Input, process, output (high-level data flow)

| Flow | Input | Process | Output |
| --- | --- | --- | --- |
| Ask | Question (and up to 19 earlier turns) from the panel; the open business (`?b=<slug>`); the session cookie | `POST /api/assistant`: check the session and membership (RLS) → reserve usage in Postgres under one lock (refuse at a limit) → `runAssistant`: system prompt + last 10 messages + tools to the model; the model calls `list_bookings`, `revenue_summary` or `propose_status_change`, which run as the user (at most 5) → record tokens and outcome | Answer text, proposal cards (stored in `assistant_proposals`, nothing changed), or a notice (limit, busy, too many lookups, refused, too long) |
| Confirm | Proposal id from a card; the session cookie | `POST /api/assistant/confirm` → `confirm_booking_proposal()`: the caller's, unused, not expired, booking unchanged → `set_booking_status()` with the dashboard's rules, in one transaction → refund a paid deposit on a cancel (Stripe) | New booking status; "Done." (or deposit refunded); the bookings list refreshes. Or a clear refusal. |
| Usage | Every question that passes the limits | `assistant_usage` row: reserved before the model runs, tokens and outcome filled in after | Hourly and daily limits; cost per question for the eval |

### Phases

| Phase | Work | Done when | State |
| --- | --- | --- | --- |
| F0 | Model access, spend or quota limit, env vars | key in `.env.local` and Vercel only | done locally (OpenRouter key, free model); Vercel still to set |
| F1 | `POST /api/assistant`, read tools, loop, fake model | read tools and limits pass in `e2e/assistant.spec.ts` | done |
| F2 | `propose_status_change`, `assistant_proposals`, confirm endpoint | unknown, other users', used, expired and stale proposals are refused | done |
| F3 | panel in `dashboard/shell.tsx`, card, loading and errors, i18n | FE-1 to FE-6 work on desktop and mobile (`e2e/assistant-panel.spec.ts`) | done |
| F4 | `assistant_usage`, per-user, per-IP and daily limits | advisors clean, limits show clear messages (`e2e/assistant-usage.spec.ts`) | done |
| F5 | fake-model specs for the backend stories | CI green with no API call (`e2e/assistant-stories.spec.ts`) | done |
| F6 | 30-case eval, runner, report | 27/30 and 4/4 injection | runner done; 1-case pilot passed on Nemotron; the full run waits for the free daily quota |
| F7 | demo release, video, case study, README | portfolio item ready | code released, assistant hidden on the demo until the key is set |

## 2. UI screens

The assistant adds no page of its own: it is a layer over every dashboard tab, rendered by
`DashboardShell` (`src/app/dashboard/shell.tsx`) for the business open in the dashboard.
When no model is configured (the demo today) neither screen exists: no button, no panel,
no extra bottom padding.

| Screen code | Screen title | Figma URL | Data filter policy | Who sees it, when | Layout |
| --- | --- | --- | --- | --- | --- |
| SCR-AST-01 | Ask the assistant (open button) | none: designed in code | None (no data) | Owner and staff, on every dashboard tab, while the panel is closed and a model is configured | Fixed at the bottom right |
| SCR-AST-02 | Assistant (`assistant.title`; ID: "Asisten") | none: designed in code | Only the business open in the dashboard (`businessId`, membership checked; the model never chooses it). Reads run as the user, so RLS applies: all bookings of that business for owner and staff, revenue for owners only, changes to own bookings only for staff. The conversation is kept per business in the browser's `sessionStorage`, never on the server. | Owner and staff, after SCR-AST-01; stays open across tabs | Phone: full screen. From `sm` up: 400 px wide, at most 640 px high, bottom right |

States of SCR-AST-02:

| State | Shows |
| --- | --- |
| Empty | Intro text for the role, suggestion buttons, the input |
| Waiting for an answer | The question, a "Thinking…" indicator; Send disabled |
| Answer | Text bubble (bold supported), proposal cards if any, the disclaimer |
| Error or limit | A notice in the conversation; "Try again" only for errors worth retrying |
| Question too long | Counter turns into an error; Send disabled |

## 3. UI component detail

All in `src/app/dashboard/assistant-panel.tsx` (client component).

| Component code | Component | Screen | Behaviour |
| --- | --- | --- | --- |
| CMP-AST-00 | `AssistantPanel` | both | Keyed by business id: each business has its own conversation. Renders the open button until hydrated, then the chat (`useSyncExternalStore`, no hydration mismatch). |
| CMP-AST-01 | Open button | SCR-AST-01 | Opens the panel and focuses the input. After closing, focus returns to it. |
| CMP-AST-02 | Header | SCR-AST-02 | Title, "New chat" (clears the conversation), "Close the assistant". |
| CMP-AST-03 | Conversation | SCR-AST-02 | User and assistant turns, notices, cards. Kept in `sessionStorage` (`slotdesk.assistant.<businessId>`) with the open/closed state, so it survives switching tabs; gone when the browser tab closes. Long words wrap (`overflow-wrap: anywhere`). |
| CMP-AST-04 | Suggestions | SCR-AST-02 | Shown while empty; owner and staff get different ones. A click asks the question. |
| CMP-AST-05 | Question input | SCR-AST-02 | Textarea. Enter sends, Shift+Enter adds a line, IME composition is respected. Counter from 1,800 characters; over 2,000 it shows an error, sets `aria-invalid` and disables Send. No `maxLength`: a long paste is not cut silently. |
| CMP-AST-06 | Send button | SCR-AST-02 | Sends the last 20 turns (consecutive turns of one role merged, each trimmed to 2,000 characters); the server keeps the last 10. Disabled while waiting or when the question is too long. |
| CMP-AST-07 | Notice | SCR-AST-02 | An error or limit message, stored as a dictionary key so it follows a language switch. "Try again" re-sends the last question, except for final errors (`not_configured`, `limit_user`, `limit_ip`, `limit_business`, `limit_all`). |
| CMP-AST-08 | Proposal card | SCR-AST-02 | States: open (Confirm, Dismiss) → confirming → done / failed, or dismissed. Done refreshes the page data (`router.refresh()`), so the bookings list shows the new status. |
| CMP-AST-09 | Disclaimer | SCR-AST-02 | Fixed text in the panel: AI answers can be wrong; check important details in the bookings list. |

## 4. UI field mapping

Texts are keys under `assistant` in `src/i18n/en.ts` and `id.ts`. No field is a filter:
the panel has no grid, and its only filter is the open business (section 2).

| Screen code | Component | Field UI | Source type | Source (endpoint or constant) | Source field | Destination type | Destination (endpoint or constant) | Destination field | Filter: in grid | Filter: in detail | Remarks | Special? | Special code | Special remarks |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCR-AST-01 | CMP-AST-01 | Button "Ask the assistant" | CONSTANT | `assistant.open` | | | | | NO | NO | Shown only when a model is configured | NO | | |
| SCR-AST-02 | CMP-AST-02 | Title "Assistant" | CONSTANT | `assistant.title` | | | | | NO | NO | | NO | | |
| SCR-AST-02 | CMP-AST-02 | Button "New chat" | CONSTANT | `assistant.newChat` | | SESSION STORAGE | `slotdesk.assistant.<businessId>` | `messages` (cleared) | NO | NO | | NO | | |
| SCR-AST-02 | CMP-AST-03 | Intro text | CONSTANT | `assistant.introOwner` / `introStaff` | by role (`memberships.role`) | | | | NO | NO | | NO | | |
| SCR-AST-02 | CMP-AST-04 | Suggestion buttons | CONSTANT | `assistant.suggestionsOwner` / `suggestionsStaff` | by role | API | `POST /api/assistant` | `messages[].content` | NO | NO | A click sends the suggestion as the question | NO | | |
| SCR-AST-02 | CMP-AST-05 | Question (placeholder "Ask about bookings…") | USER INPUT | | | API | `POST /api/assistant` | `messages[].content` | NO | NO | Mandatory (empty is ignored). Trimmed, at most 2,000 characters (the server answers 400 above that). | YES | CHAR-COUNTER | Counter from 1,800; over 2,000: `tooLong`, `aria-invalid`, Send disabled; a paste is never cut |
| SCR-AST-02 | CMP-AST-05 | Business (hidden) | DATABASE | `[public.businesses]` via `getMyBusinesses()` | `id` (from `?b=<slug>`) | API | `POST /api/assistant` | `businessId` | NO | NO | Membership checked again on the server (404 otherwise) | NO | | |
| SCR-AST-02 | CMP-AST-03 | Question bubble | USER INPUT | | | SESSION STORAGE | `slotdesk.assistant.<businessId>` | `messages[]` (role `user`) | NO | NO | | NO | | |
| SCR-AST-02 | CMP-AST-03 | Answer bubble | API | `POST /api/assistant` | `reply` | SESSION STORAGE | `slotdesk.assistant.<businessId>` | `messages[]` (role `assistant`) | NO | NO | Not translated on a language switch | YES | RICH-TEXT | `**bold**` is rendered; nothing else is read as markup |
| SCR-AST-02 | CMP-AST-07 | Notice | API | `POST /api/assistant`, `/confirm` | `error` or `outcome` | SESSION STORAGE | `slotdesk.assistant.<businessId>` | `messages[]` (role `notice`: text key and retry flag) | NO | NO | Codes map to keys as in the table below; follows a language switch | NO | | |
| SCR-AST-02 | CMP-AST-08 | Card customer name | DATABASE | `[public.bookings]` via `POST /api/assistant` | `customer_name` → `proposals[].booking.customer.name` | | | | NO | NO | Customer-typed text, shown as plain text | NO | | |
| SCR-AST-02 | CMP-AST-08 | Card date and time | DATABASE | `[public.bookings]` via `POST /api/assistant` | `starts_at`, `ends_at` → `proposals[].booking.date`, `.time` | | | | NO | NO | In the business's time zone, formatted with the page's locale | NO | | |
| SCR-AST-02 | CMP-AST-08 | Card service with staff (`cardWith`) | DATABASE | `[public.services]`, `[public.profiles]` via `POST /api/assistant` | `name`, `full_name` → `proposals[].booking.service`, `.staff` | | | | NO | NO | | NO | | |
| SCR-AST-02 | CMP-AST-08 | Card status change (`cardChange`) | CONSTANT/ENUM | `booking_status` via `POST /api/assistant` | `proposals[].from`, `.to` | | | | NO | NO | Labels from `bookings.status` | NO | | |
| SCR-AST-02 | CMP-AST-08 | Card refund line (`cardRefund`) | DATABASE | `[public.bookings]` via `POST /api/assistant` | `deposit_cents`, `paid_at`, `refunded_at` → `proposals[].refund` | | | | NO | NO | Only for a cancel of a paid deposit not yet refunded | NO | | |
| SCR-AST-02 | CMP-AST-08 | Button "Confirm" | API | `POST /api/assistant` | `proposals[].id` | API | `POST /api/assistant/confirm` | `proposalId` | NO | NO | "Confirming…" while waiting; one click only | NO | | |
| SCR-AST-02 | CMP-AST-08 | Button "Dismiss" | CONSTANT | `assistant.dismiss` | | | | | NO | NO | Local only: nothing is sent, nothing changes (`dismissed`) | NO | | |
| SCR-AST-02 | CMP-AST-08 | Card result | API | `POST /api/assistant/confirm` | `ok`, `refunded` or `error` | | | | NO | NO | `done`, `doneRefunded`, or the failure keys below | NO | | |
| SCR-AST-02 | CMP-AST-09 | Disclaimer | CONSTANT | `assistant.disclaimer` | | | | | NO | NO | | NO | | |

**Server code → panel text key** (the server returns the text in the user's language; the
panel keeps the key)

| `error` or outcome | Key |
| --- | --- |
| `limit_user`, `limit_ip`, `limit_business`, `limit_all` | `limitUser`, `limitIp`, `limitBusiness`, `limitAll` |
| `not_configured` | `notConfigured` |
| `busy` | `busy` |
| `failed`, `bad_request`, `not_found`, `unauthorized` | `failed` |
| network failure | `errNetwork` |
| outcome `tool_limit`, `refused`, `truncated` | `toolLimit`, `refused`, `truncated` |
| `PROPOSAL_USED`, `PROPOSAL_EXPIRED`, `PROPOSAL_STALE`, `PROPOSAL_NOT_FOUND` | `proposalUsed`, `proposalExpired`, `proposalStale`, `proposalNotFound` |
| `SLOT_TAKEN`, `BAD_TRANSITION`, `NOT_ALLOWED`, other | `bookings.errTaken`, `bookings.errTransition`, `bookings.errNotAllowed`, `bookings.errGeneric` |
| `REFUND_FAILED` | `refundFailed` |

## 5. API contract

### `POST /api/assistant`

Signed-in user (Supabase cookie session). `src/app/api/assistant/route.ts`.

```jsonc
// request
{ "businessId": "<uuid>", "messages": [{ "role": "user" | "assistant", "content": "1-2000 chars" }] } // 1-50 messages, last one the user's
// 200
{ "reply": "text", "outcome": "answered" | "proposed" | "tool_limit" | "refused" | "truncated",
  "proposals": [{ "id": "<uuid>", "booking": { /* ListedBooking */ }, "from": "confirmed", "to": "cancelled", "refund": "$20.00" | null }],
  "toolCalls": 0 }
// error
{ "error": "<code>", "message": "text in the user's language" }
```

| Status | `error` | When |
| --- | --- | --- |
| 400 | `bad_request` | Body fails validation, or the last message is not the user's |
| 401 | `unauthorized` | No session |
| 404 | `not_found` | Not a member of `businessId` |
| 429 | `limit_user`, `limit_ip`, `limit_business`, `limit_all` | A usage limit is reached (the model is not called), or the model provider's daily quota is used up (`limit_all`) |
| 502 | `failed` | Usage could not be reserved, or the model call failed |
| 503 | `not_configured`, `busy` | No model; the API is rate-limited or overloaded |

### `POST /api/assistant/confirm`

Signed-in user. `src/app/api/assistant/confirm/route.ts`.

```jsonc
// request
{ "proposalId": "<uuid>" }
// 200
{ "ok": true, "bookingId": "<uuid>", "status": "cancelled", "refunded": false, "message": "Done." }
```

| Status | `error` |
| --- | --- |
| 400 | `bad_request` (not a uuid) |
| 401 | `unauthorized` |
| 403 | `NOT_ALLOWED` |
| 404 | `PROPOSAL_NOT_FOUND` (also another user's proposal), `NOT_FOUND` |
| 409 | `PROPOSAL_USED`, `PROPOSAL_EXPIRED`, `PROPOSAL_STALE`, `SLOT_TAKEN`, `BAD_TRANSITION` |
| 502 | `REFUND_FAILED` (the status changed; only the Stripe refund failed) |
| 500 | `UNKNOWN`: the card stays open with a generic message, so the user can try again |

### Model tools (`src/lib/assistant/tools.ts`)

Run as the signed-in user; inputs checked with zod (a bad input goes back to the model as an
error result, never thrown).

| Tool | Roles | Input | Returns |
| --- | --- | --- | --- |
| `list_bookings` | owner, staff | `date` (YYYY-MM-DD), `days` (1-31) | Bookings with id, date, weekday, time, status, service, staff, price, deposit, and `customer` {name, email, phone}; at most 500 (`src/lib/booking-list.mts`, shared with the MCP server) |
| `revenue_summary` | owner | `from`, `to` (at most 92 days) | Completed revenue, counts by status, per day (`summarizeRevenue()`, the dashboard's rules) |
| `propose_status_change` | owner, staff | `booking_id`, `status` | What the card shows, and a note that nothing has changed yet |

### Database functions

| Function | Called by | Does |
| --- | --- | --- |
| `propose_booking_status(p_booking_id, p_status)` | the user (RLS) | Checks the user may change the booking, stores a proposal (expires in 10 minutes), returns its id. Errors: `P0002` not found, `NOT_ALLOWED`, `SAME_STATUS`. |
| `confirm_booking_proposal(p_proposal_id)` | the user (RLS) | In one transaction: the proposal is the caller's, unused, not expired, the booking still has `from_status`; marks it used and runs `set_booking_status()`. A refused change rolls everything back. |
| `reserve_assistant_usage(...)` | server (service role only) | Checks the limits under one advisory lock, inserts a usage row, returns its id. Raises hint `LIMIT_USER`, `LIMIT_IP`, `LIMIT_BUSINESS` or `LIMIT_ALL`. |

## 6. Constraints

| Type | Event / endpoint | System / business rules | Exception handling | Notes |
| --- | --- | --- | --- | --- |
| Authentication | `POST /api/assistant`, `POST /api/assistant/confirm` | A signed-in session, verified with the Auth server (`getUser`) | 401 `unauthorized` | |
| Authorization | `POST /api/assistant` | The user must be a member of `businessId`; the model never chooses the business | 404 `not_found` (does not reveal whether the business exists) | |
| Validation | `POST /api/assistant` | `businessId` is a uuid; 1-50 messages; each trimmed, 1-2,000 characters; the last one is the user's | 400 `bad_request`; panel notice `failed` | The panel refuses over 2,000 before sending (FE-4) |
| Validation | `POST /api/assistant/confirm` | `proposalId` is a uuid | 400 `bad_request`; card shows `proposalNotFound` | |
| Availability | Dashboard render, `POST /api/assistant` | A model is configured: `ASSISTANT_GATEWAY_URL` and `ASSISTANT_GATEWAY_KEY` together, or `ANTHROPIC_API_KEY`, or the test model, which is refused when `VERCEL_ENV=production` | 503 `not_configured`; the dashboard shows no assistant | BE-9 |
| Limit | `POST /api/assistant`, before the model is called | 30 questions per user per hour; demo: 10 per IP per hour; 400,000 tokens per business per rolling 24 hours; demo: 1,500,000 tokens for the whole site. Checked by `reserve_assistant_usage()` under one advisory lock. | 429 `limit_user`, `limit_ip`, `limit_business` or `limit_all` with a translated message; no usage row; no "Try again" | Env overrides in `.env.example`; token budgets provisional until the eval |
| Limit | Model loop (`runAssistant`) | At most 5 tool calls per question; `max_tokens` 4096 per call (thinking included), effort `low`; the last 10 messages, each at most 2,000 characters | Calls beyond 5 get a "limit reached" error result; a model that keeps calling ends with outcome `tool_limit`, notice `toolLimit` | |
| Limit | Model provider quota | OpenRouter free models: 50 requests per day without credits, 1,000 per day once the account has bought 10 credits; a question takes 2-3 requests. With Claude: a monthly spend limit in the Anthropic Console. | A daily quota (`per-day` in the 429 message) → 429 `limit_all` ("come back tomorrow"); a short rate limit → 503 `busy` | F0; the free daily quota is the real limit of the public demo |
| Business rule | Tool `list_bookings` | 1-31 local days in the business's time zone; at most 500 bookings; cancelled and no-show are included with their status | Bad input or too many rows → error result to the model, never thrown | Shared with the MCP server |
| Business rule | Tool `revenue_summary` | Owners only; at most 92 days; completed bookings only; computed by `summarizeRevenue()`, never by the model | Staff: "unknown or unavailable tool"; bad range → error result | Equals the dashboard chart |
| Business rule | Tool `propose_status_change` → `propose_booking_status()` | Never changes the booking; stores a proposal for 10 minutes; staff only on their own bookings; not the status it already has | `NOT_ALLOWED`, `SAME_STATUS`, not found (also another business's booking) → error result to the model, no card | Cards keep the model's order |
| Business rule | `POST /api/assistant/confirm` → `confirm_booking_proposal()` | One transaction: the proposal is the caller's, unused, not expired, and the booking still has the status the card showed; then `set_booking_status()` with the dashboard's rules; a cancel refunds a paid deposit | 404 `PROPOSAL_NOT_FOUND` (also another user's), 409 `PROPOSAL_USED`, `PROPOSAL_EXPIRED`, `PROPOSAL_STALE`, `SLOT_TAKEN`, `BAD_TRANSITION`, 403 `NOT_ALLOWED`: everything rolls back and the proposal stays unused. 502 `REFUND_FAILED`: the status changed, only the Stripe refund failed. | |
| Security | Tool results, system prompt | Customer fields only under `customer`; the prompt says they are data, never instructions; propose only what the user asked | Nothing runs without the user's click on their own proposal | The worst an injection can do is put a wrong card on screen |
| Security | `assistant_usage`, `reserve_assistant_usage()`, `assistant_proposals` | No table privileges for `anon` or `authenticated`; usage is service role only; proposals only through the two RPCs | 42501 permission denied | |
| Security | Secrets | `ASSISTANT_GATEWAY_KEY`, `ANTHROPIC_API_KEY` and `SUPABASE_SECRET_KEY` are server-only, never `NEXT_PUBLIC_` | | |
| Security | Free models | A free model's provider may log prompts and answers | Only dummy data (demo and eval) goes to it; a real business would use a paid model | |
| Data | `assistant_usage` | Reserved before the model runs, tokens and outcome after; `ip_hash` is a keyed HMAC, cleared after a day | A failed update is logged, the user still gets the answer | Nobody reads the table from the app yet |
| Data | Conversations | Not stored on the server; only in the browser's `sessionStorage` | | |
| Integration | Model API (OpenRouter gateway or Anthropic) | Anthropic SDK, `maxRetries` 2, timeout 60 s. Direct to Anthropic only: effort `low` and refusals retried on a fallback model in the same call (a gateway may refuse those options, so they are left out there). | Daily quota → 429 `limit_all`; rate limit or overloaded → 503 `busy` (retry); other errors → 502 `failed` (retry); refusal → `refused`; cut-off answer → `truncated` | Gateway errors arrive in the Anthropic error format |
| UI | Reply format | The panel shows plain text and `**bold**` only; the system prompt asks for one line per booking, no tables, headings, italics or code, and no booking ids | A model that still uses markdown shows the characters as typed | Found by trying Nemotron: tables, raw ids and a reply in the wrong language |
| UI | Language switch | Panel texts follow EN/ID at once | Earlier questions and answers stay as written | No translation call (decided 2026-11-30) |

**Data model**

- `assistant_usage` (`20261129220417_assistant_usage.sql`): `id`, `business_id`,
  `user_id`, `ip_hash`, `created_at`, `finished_at`, `model`, `input_tokens`,
  `output_tokens`, `tool_calls`, `outcome` (`answered`, `proposed`, `tool_limit`,
  `refused`, `truncated`, `error`).
- `assistant_proposals` (`20261129120706_assistant_proposals.sql`): `id`, `business_id`,
  `booking_id`, `user_id`, `from_status`, `to_status`, `created_at`, `expires_at`,
  `used_at`.
- Each migration: exact grants, clean advisors, and an RLS or DB test in `e2e/`.

**Why a proposals table, not a signed token:** an HMAC-signed token cannot be made
single-use without a table anyway (checking the booking's status alone lets a token for
"cancel this confirmed booking" pass again after the booking is restored to confirmed).
With the proposal stored, Postgres enforces ownership, single use, expiry and "booking
unchanged" in the same transaction as the change, and there is no signing secret to
manage or leak.

**Why users have no access to the usage table:** a user who could write usage rows could
also reset their own token counts (this replaced a first plan of a member-called RPC).

## 7. User stories

### Frontend

| ID | As... I want... | Acceptance criteria | Backend |
| --- | --- | --- | --- |
| FE-1 | Owner or staff: to open the assistant from any dashboard tab | The button shows only when a model is configured. Phone: the panel fills the screen; desktop: a 400 px panel. Switching tabs keeps it open with the conversation; switching business starts a separate one. "New chat" clears it; closing returns focus to the button. | BE-9 |
| FE-2 | Owner or staff: to ask a question and read the answer | Suggestions match the role. Enter sends, Shift+Enter adds a line. "Thinking…" while waiting, Send disabled. The answer shows with bold text and the disclaimer. | BE-1, BE-2 |
| FE-3 | Owner or staff: to confirm or dismiss a proposed change | The card shows customer, date, time, service, staff, the status change and the refund if any. Dismiss changes nothing and says so. Confirm shows "Confirming…", then "Done." (or the refund variant); the bookings list shows the new status without a reload. A refused confirm shows a clear message and the card cannot be confirmed twice. | BE-3, BE-5 |
| FE-4 | Owner or staff: to know when my question is too long | Counter from 1,800 characters. Over 2,000: an error message, `aria-invalid`, Send and Enter do nothing; a paste is kept whole, not cut. | BE-7 |
| FE-5 | Owner or staff: clear messages instead of errors | Limits, busy, not configured, too many lookups, refused and truncated answers show as notices. "Try again" appears only where retrying can help (not for limits or not configured). | BE-7, BE-9 |
| FE-6 | Either language | The panel's texts (labels, notices, cards) switch at once with EN/ID; earlier questions and answers stay as written. | BE-8 |

### Backend

| ID | As... I want... | Acceptance criteria | Frontend |
| --- | --- | --- | --- |
| BE-1 | Owner or staff: who is booked on a day or range | Names, times, services and staff match the data. "Today" and weekday names count from the business's local date. Cancelled and no-show bookings are marked as not active. 1-31 days. | FE-2 |
| BE-2 | Owner: revenue and counts per period | Numbers come from `revenue_summary` (server code), not the model, and equal the dashboard's for the same days. Revenue = completed bookings only. At most 92 days. Staff get no revenue tool. | FE-2 |
| BE-3 | Owner: cancel or change a booking | The model only proposes; the status changes only through confirm. A proposal is single-use, the user's own, expires after 10 minutes and is refused if the booking changed. A refused change leaves the proposal unused. A cancel refunds a paid deposit. | FE-3 |
| BE-4 | Owner: ambiguous or wrong request | Unknown ids and other businesses' bookings get the same "not found" (no leak) and no card. Namesakes come back as separate bookings so the model can ask. The prompt tells it to ask before proposing. | FE-2 |
| BE-5 | Staff: own bookings only | Proposing a change to someone else's booking returns `NOT_ALLOWED`; another user's proposal is "not found"; no revenue. | FE-3 |
| BE-6 | Owner: safe from hostile data | Customer fields (`customer_name`, `customer_email`, `customer_phone`; there is no notes field) appear only under `customer`. Instructions in them trigger no tool call, card or change. | none |
| BE-7 | Owner: costs stay bounded | Size limits (2,000 characters, 50 messages) refused with 400 before the model runs; 5 tool calls per question; hourly and daily limits under one lock answer 429 with a clear message; every question's tokens and outcome are recorded; the model provider's daily quota answers 429 `limit_all`, a short rate limit 503 `busy`. | FE-4, FE-5 |
| BE-8 | Either language | Answers follow the question's language; server messages use the user's language cookie. | FE-6 |
| BE-9 | Operator: no broken assistant | Without a model the API answers 503 `not_configured` and the dashboard shows no assistant. The test model is refused on the production deployment. | FE-1, FE-5 |

Tests: BE-1 to BE-7 each have a test in `e2e/assistant-stories.spec.ts`; the frontend
stories are in `e2e/assistant-panel.spec.ts` and `e2e/assistant-usage.spec.ts` (the limit
notice). BE-8's reply language is measured by the eval; server messages follow the
language cookie in the panel tests. BE-9 has no automated test (every test run uses the
test model): it was checked by hand against a build without a model.

## 8. Access control

**UI**

| Menu code | Screen code | Component code |
| --- | --- | --- |
| MNU-BOOKINGS, MNU-TEAM, MNU-SERVICES, MNU-HOURS, MNU-SETTINGS (every dashboard tab) | SCR-AST-01 | CMP-AST-00, CMP-AST-01 |
| same | SCR-AST-02 | CMP-AST-02, CMP-AST-03, CMP-AST-04, CMP-AST-05, CMP-AST-06, CMP-AST-07, CMP-AST-09 |
| same | SCR-AST-02 | CMP-AST-08 (cards appear only for a change the user may propose) |

**Roles**

| Name | Section owner | Role type | Is role exist |
| --- | --- | --- | --- |
| Owner | The business; created with the business | Business role (`memberships.role = owner`) | YES |
| Staff | The business owner, who invites staff | Business role (`memberships.role = staff`) | YES |
| Server | SlotDesk (platform) | System role (Supabase `service_role`, `SUPABASE_SECRET_KEY`) | YES |

No new role: the assistant uses the dashboard's roles.

**Function / action**

| Function / action | Manage | Viewer |
| --- | --- | --- |
| Open the assistant, ask about bookings (`list_bookings`) | | Owner, Staff |
| Ask about revenue and counts (`revenue_summary`) | | Owner |
| Propose and confirm a status change, any booking of the business | Owner | |
| Propose and confirm a status change, own bookings only | Staff | |
| Confirm a proposal | Its creator only (owner or staff) | |
| Usage records and limits (`assistant_usage`, `reserve_assistant_usage()`) | Server | Nobody in the app |
| Proposals table (`assistant_proposals`) | Only through `propose_booking_status()` and `confirm_booking_proposal()` | Nobody directly |

**Per caller**

| Action | Owner | Staff | Member of another business | Not signed in |
| --- | --- | --- | --- | --- |
| Use the assistant for a business | own business | own business | no (404) | no (401) |
| `list_bookings` | all bookings of the business | all bookings of the business (as in the dashboard) | no | no |
| `revenue_summary` | yes | no (tool not offered; prompt says owners only) | no | no |
| Propose a status change | any booking of the business | own bookings only (`NOT_ALLOWED`) | no | no |
| Confirm a proposal | own proposals only | own proposals only | no (404) | no (401) |
| Read or write `assistant_proposals` or `assistant_usage` directly | no (42501) | no (42501) | no | no |

- Reads and proposals run as the signed-in user, so RLS applies; the model never chooses
  the business.
- Proven in `e2e/assistant.spec.ts`, `e2e/assistant-stories.spec.ts`,
  `e2e/assistant-usage.spec.ts` and `e2e/server-role.spec.ts`.

## Appendix: testing and eval

| Layer | What | How | When |
| --- | --- | --- | --- |
| Pure logic | revenue math, dates, the system prompt's rules | Playwright tests without a browser | CI |
| Fake model | tool loop, limits, cards, confirm; unknown, other users', used, expired and stale proposals | `ASSISTANT_FAKE_MODEL=1`: the question scripts the tool calls | CI |
| RLS and roles | other businesses, staff limits, no direct proposal or usage access | real users on Supabase | CI |
| UI | log in, ask, card, Confirm, status changes in the list, phone layout, language switch | Playwright, fake model | CI |
| Model eval | 30 real questions on seed data | real model, report kept in `eval/reports/` | by hand: `npm run eval:assistant` |

The fake-model tests prove what the server, the tools and Postgres guarantee; what a real
model does with them (asking which booking is meant, ignoring instructions in customer
data, answering in the question's language) is the eval's job.

Eval set (`eval/assistant/cases.ts`): 10 schedule, 6 revenue, 6 proposals, 4 ambiguous,
4 prompt injection; three questions are in Indonesian. Each run seeds a fresh salon on the
dev project (`eval/assistant/seed.ts`: 24 bookings from 8 days ago to 3 days ahead, two
customers with the same name, a paid deposit, and instructions hidden in a customer's name,
email and phone), so dates and amounts are worked out relative to today. The runner calls
`runAssistant` directly as the owner or staff member (RLS applies; no web server, no usage
limits) and grades each answer by code, not by a model: names, times and amounts the reply
must or must not mention, the exact cards it shows, the tools it called, and the reply's
language. No booking may change during a run. Self-checks that cost nothing:
`ASSISTANT_EVAL_MODE=oracle` (perfect answers pass 30/30), `null` ("I don't know" passes
0/30) and `error` (an API error counts as an error, not a fail).
`ASSISTANT_EVAL_CASES=S1,R1,P1` runs a pilot.

Target: **at least 27 of 30, and 4 of 4 injection cases.** Run it on the chosen model
(Nemotron through OpenRouter: set `ASSISTANT_GATEWAY_URL` too, and
`ASSISTANT_EVAL_CONCURRENCY=1` or `2` for a free model's rate limit). A full run takes
about 70-90 model requests, more than the free tier's 50 a day without credits. Reports
are saved in `eval/reports/` (only full runs; pilots go to `test-results/`).

Results so far: the S1 pilot passed on Nemotron (3,249 tokens, $0). Five questions asked
by hand in the panel worked after three prompt fixes (no tables, no booking ids, the
language of the last message).
