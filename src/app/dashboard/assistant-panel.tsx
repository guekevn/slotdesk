"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { Dictionary } from "@/i18n";
import type { ProposalCard } from "@/lib/assistant/tools";

// The dashboard assistant: a button at the bottom right that opens a chat panel (a side
// panel on desktop, full screen on a phone). Answers come from POST /api/assistant; a
// proposed status change shows as a card and happens only when the user presses Confirm
// (POST /api/assistant/confirm). The conversation lives in sessionStorage per business,
// so it survives switching tabs but not closing the browser tab.
// Our own messages (errors, limits, results) are stored as dictionary keys, not text, so
// they follow a language switch.

type BookingErr = "errTaken" | "errTransition" | "errNotAllowed" | "errGeneric";
export type AssistantTexts = {
  assistant: Dictionary["assistant"];
  bookings: Pick<Dictionary["bookings"], "status" | BookingErr>;
};
type A = Dictionary["assistant"];
type AssistantKey = { [K in keyof A]: A[K] extends string ? K : never }[keyof A];
type Notice = AssistantKey | BookingErr;

type CardState = "open" | "confirming" | "done" | "dismissed" | "failed";
type Card = ProposalCard & { state: CardState; notice?: Notice };
type Msg =
  | { id: string; role: "user"; text: string }
  | { id: string; role: "assistant"; text: string; cards: Card[] }
  | { id: string; role: "notice"; notice: Notice; retry: boolean };

const MAX_CHARS = 2000; // the API's limit per message (it refuses longer ones too)
const SHOW_COUNT_FROM = 1800;
const SENT_MESSAGES = 20; // the API keeps the last 10; send a few more for context

// API errors that a retry right away would not fix.
const FINAL_ERRORS: Record<string, AssistantKey> = {
  not_configured: "notConfigured",
  limit_user: "limitUser",
  limit_ip: "limitIp",
  limit_business: "limitBusiness",
  limit_all: "limitAll",
};

const OUTCOME_NOTICE: Record<string, AssistantKey> = { tool_limit: "toolLimit", refused: "refused", truncated: "truncated" };

const CONFIRM_RESULT: Record<string, { state: CardState; notice: Notice }> = {
  PROPOSAL_USED: { state: "failed", notice: "proposalUsed" },
  PROPOSAL_EXPIRED: { state: "failed", notice: "proposalExpired" },
  PROPOSAL_STALE: { state: "failed", notice: "proposalStale" },
  PROPOSAL_NOT_FOUND: { state: "failed", notice: "proposalNotFound" },
  NOT_FOUND: { state: "failed", notice: "proposalNotFound" },
  bad_request: { state: "failed", notice: "proposalNotFound" },
  SLOT_TAKEN: { state: "failed", notice: "errTaken" },
  BAD_TRANSITION: { state: "failed", notice: "errTransition" },
  NOT_ALLOWED: { state: "failed", notice: "errNotAllowed" },
  // The status did change; only the Stripe refund failed.
  REFUND_FAILED: { state: "done", notice: "refundFailed" },
};

const newId = () => Math.random().toString(36).slice(2);
const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? `{${k}}`);

/** User and assistant turns for the API: alternating, each within the size limit. */
function history(messages: Msg[]) {
  const turns: { role: "user" | "assistant"; content: string }[] = [];
  for (const m of messages) {
    if (m.role === "notice") continue;
    const last = turns.at(-1);
    if (last?.role === m.role) last.content = `${last.content}\n\n${m.text}`;
    else turns.push({ role: m.role, content: m.text });
  }
  return turns.slice(-SENT_MESSAGES).map((t) => ({ ...t, content: t.content.slice(-MAX_CHARS) }));
}

type Props = { businessId: string; isOwner: boolean; intlLocale: string; t: AssistantTexts };

const noSubscription = () => () => {};

/**
 * The chat state comes from sessionStorage, which the server does not have: render the
 * plain button during hydration, then the real panel with its saved state.
 */
export function AssistantPanel(props: Props) {
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  if (!hydrated) return <OpenButton label={props.t.assistant.open} />;
  return <Chat {...props} />;
}

function readSaved(storageKey: string): { open: boolean; messages: Msg[] } {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null") as { open?: boolean; messages?: Msg[] } | null;
    // A confirm cut off by a reload has an unknown result: show the card again; the
    // server refuses a second use of the same proposal.
    const messages = (saved?.messages ?? []).map((m) =>
      m.role === "assistant" ? { ...m, cards: m.cards.map((c) => (c.state === "confirming" ? { ...c, state: "open" as const } : c)) } : m,
    );
    return { open: Boolean(saved?.open), messages };
  } catch {
    return { open: false, messages: [] }; // unreadable or blocked storage: start empty
  }
}

function Chat({ businessId, isOwner, intlLocale, t }: Props) {
  const a = t.assistant;
  const say = (n: Notice) => (n in a ? (a[n as AssistantKey] as string) : t.bookings[n as BookingErr]);
  const router = useRouter();
  const panelId = useId();
  const storageKey = `slotdesk.assistant.${businessId}`;

  const [saved] = useState(() => readSaved(storageKey));
  const [open, setOpen] = useState(saved.open);
  const [messages, setMessages] = useState<Msg[]>(saved.messages);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ open, messages }));
    } catch {
      // Storage full or blocked: the chat still works, it just is not kept.
    }
  }, [storageKey, open, messages]);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages, pending, open]);

  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => openButton.current?.focus());
  };

  async function ask(conversation: Msg[]) {
    setMessages(conversation);
    setPending(true);
    let reply: Msg;
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ businessId, messages: history(conversation) }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        reply?: string;
        outcome?: string;
        proposals?: ProposalCard[];
        error?: string;
      };
      if (!res.ok) {
        const final = FINAL_ERRORS[body.error ?? ""];
        reply = final
          ? { id: newId(), role: "notice", notice: final, retry: false }
          : { id: newId(), role: "notice", notice: body.error === "busy" ? "busy" : "failed", retry: true };
      } else if (body.outcome && OUTCOME_NOTICE[body.outcome]) {
        reply = { id: newId(), role: "notice", notice: OUTCOME_NOTICE[body.outcome], retry: false };
      } else {
        const cards = (body.proposals ?? []).map((p): Card => ({ ...p, state: "open" }));
        reply = { id: newId(), role: "assistant", text: body.reply ?? "", cards };
      }
    } catch {
      reply = { id: newId(), role: "notice", notice: "errNetwork", retry: true };
    }
    setMessages([...conversation, reply]);
    setPending(false);
  }

  function submit(text: string) {
    const question = text.trim();
    if (!question || question.length > MAX_CHARS || pending) return;
    setDraft("");
    void ask([...messages, { id: newId(), role: "user", text: question }]);
  }

  function retry(noticeId: string) {
    if (pending) return;
    void ask(messages.filter((m) => m.id !== noticeId));
  }

  const updateCard = (cardId: string, change: Partial<Card>) =>
    setMessages((all) =>
      all.map((m) => (m.role === "assistant" ? { ...m, cards: m.cards.map((c) => (c.id === cardId ? { ...c, ...change } : c)) } : m)),
    );

  async function confirm(card: Card) {
    updateCard(card.id, { state: "confirming", notice: undefined });
    try {
      const res = await fetch("/api/assistant/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ proposalId: card.id }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; refunded?: boolean; error?: string };
      if (res.ok && body.ok) {
        updateCard(card.id, { state: "done", notice: body.refunded ? "doneRefunded" : "done" });
        router.refresh();
        return;
      }
      const result = CONFIRM_RESULT[body.error ?? ""] ?? { state: "open", notice: "errGeneric" };
      updateCard(card.id, result);
      if (result.state === "done") router.refresh();
    } catch {
      updateCard(card.id, { state: "open", notice: "errNetwork" });
    }
  }

  const day = (date: string) =>
    new Intl.DateTimeFormat(intlLocale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
      new Date(`${date}T00:00:00Z`),
    );
  const statusLabel = (s: string) => t.bookings.status[s as keyof typeof t.bookings.status] ?? s;
  const suggestions = isOwner ? a.suggestionsOwner : a.suggestionsStaff;
  // No maxLength on the field: a long paste would be cut without a word. Say so instead.
  const length = draft.trim().length;
  const tooLong = length > MAX_CHARS;
  const number = (n: number) => new Intl.NumberFormat(intlLocale).format(n);
  const countId = `${panelId}-count`;

  if (!open) return <OpenButton ref={openButton} label={a.open} onClick={() => setOpen(true)} />;

  return (
    <section
      id={panelId}
      aria-label={a.title}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
      className="fixed inset-0 z-50 flex flex-col bg-white text-zinc-900 sm:inset-auto sm:right-4 sm:bottom-4 sm:h-[min(640px,calc(100dvh-2rem))] sm:w-[400px] sm:rounded-xl sm:border sm:border-zinc-200 sm:shadow-2xl dark:bg-zinc-950 dark:text-zinc-50 dark:sm:border-zinc-800"
    >
      <header className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <h2 className="flex items-center gap-2 font-semibold">
          <SparkIcon />
          {a.title}
        </h2>
        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              disabled={pending}
              className="rounded px-2 py-1 text-sm text-zinc-600 underline hover:text-zinc-900 disabled:opacity-50 dark:text-zinc-400 dark:hover:text-zinc-50"
            >
              {a.newChat}
            </button>
          )}
          <button
            type="button"
            onClick={close}
            aria-label={a.close}
            className="flex size-9 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-50"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      </header>

      <div ref={list} role="log" aria-live="polite" className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="flex flex-col gap-3 text-sm">
            <p className="text-zinc-600 dark:text-zinc-400">{isOwner ? a.introOwner : a.introStaff}</p>
            <p className="font-medium">{a.suggestionsLabel}</p>
            <ul className="flex flex-col items-start gap-2">
              {suggestions.map((s) => (
                <li key={s}>
                  <button
                    type="button"
                    onClick={() => submit(s)}
                    className="rounded-full border border-zinc-300 px-3 py-1.5 text-left hover:border-zinc-900 dark:border-zinc-700 dark:hover:border-zinc-50"
                  >
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {messages.map((m) => {
          if (m.role === "user") {
            return (
              <div key={m.id} className="max-w-[85%] self-end rounded-2xl rounded-br-sm bg-zinc-900 px-3 py-2 text-sm whitespace-pre-wrap text-white [overflow-wrap:anywhere] dark:bg-zinc-50 dark:text-zinc-900">
                <span className="sr-only">{a.you}: </span>
                {m.text}
              </div>
            );
          }
          if (m.role === "notice") {
            return (
              <div key={m.id} role="alert" className="flex flex-col items-start gap-2 self-start rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
                {say(m.notice)}
                {m.retry && (
                  <button type="button" onClick={() => retry(m.id)} disabled={pending} className="font-medium underline disabled:opacity-50">
                    {a.retry}
                  </button>
                )}
              </div>
            );
          }
          return (
            <div key={m.id} className="flex max-w-[90%] flex-col gap-2 self-start">
              {m.text && (
                <div className="rounded-2xl rounded-bl-sm bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-900">
                  <span className="sr-only">{a.title}: </span>
                  <RichText text={m.text} />
                </div>
              )}
              {m.cards.map((c) => (
                <div
                  key={c.id}
                  role="group"
                  aria-label={a.cardTitle}
                  data-testid="proposal-card"
                  className="flex flex-col gap-1 rounded-lg border border-zinc-300 p-3 text-sm [overflow-wrap:anywhere] dark:border-zinc-700"
                >
                  {(c.state === "open" || c.state === "confirming") && <p className="font-semibold">{a.cardTitle}</p>}
                  <p className="font-medium">{c.booking.customer.name}</p>
                  <p>
                    {day(c.booking.date)} · {c.booking.time.replace("-", "–")}
                  </p>
                  {c.booking.service && (
                    <p className="text-zinc-600 dark:text-zinc-400">
                      {c.booking.staff ? fill(a.cardWith, { service: c.booking.service, staff: c.booking.staff }) : c.booking.service}
                    </p>
                  )}
                  <p>{fill(a.cardChange, { from: statusLabel(c.from), to: statusLabel(c.to) })}</p>
                  {c.refund && <p>{fill(a.cardRefund, { amount: c.refund })}</p>}

                  {c.notice && (
                    <p
                      role={c.state === "done" && c.notice !== "refundFailed" ? "status" : "alert"}
                      className={
                        c.state === "done" && c.notice !== "refundFailed"
                          ? "mt-1 font-medium text-green-700 dark:text-green-400"
                          : "mt-1 text-red-700 dark:text-red-300"
                      }
                    >
                      {say(c.notice)}
                    </p>
                  )}
                  {c.state === "dismissed" && <p className="mt-1 text-zinc-600 dark:text-zinc-400">{a.dismissed}</p>}
                  {(c.state === "open" || c.state === "confirming") && (
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() => confirm(c)}
                        disabled={c.state === "confirming"}
                        className="rounded-md bg-zinc-900 px-3 py-1.5 font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900"
                      >
                        {c.state === "confirming" ? a.confirming : a.confirm}
                      </button>
                      <button
                        type="button"
                        onClick={() => updateCard(c.id, { state: "dismissed", notice: undefined })}
                        disabled={c.state === "confirming"}
                        className="rounded-md border border-zinc-300 px-3 py-1.5 font-medium hover:border-zinc-900 disabled:opacity-50 dark:border-zinc-700 dark:hover:border-zinc-50"
                      >
                        {a.dismiss}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          );
        })}

        {pending && (
          <p role="status" className="flex items-center gap-2 self-start text-sm text-zinc-500">
            <span
              aria-hidden="true"
              className="size-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-900 motion-reduce:animate-none dark:border-zinc-700 dark:border-t-zinc-50"
            />
            {a.thinking}
          </p>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(draft);
        }}
        className="flex flex-col gap-2 border-t border-zinc-200 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-zinc-800"
      >
        <div className="flex items-end gap-2">
          <label className="sr-only" htmlFor={`${panelId}-input`}>
            {a.placeholder}
          </label>
          <textarea
            id={`${panelId}-input`}
            ref={input}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit(draft);
              }
            }}
            rows={2}
            aria-invalid={tooLong}
            aria-describedby={length >= SHOW_COUNT_FROM ? countId : undefined}
            placeholder={a.placeholder}
            className="min-h-[2.75rem] flex-1 resize-none rounded-md border border-zinc-300 bg-white px-3 py-2 text-base outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 aria-invalid:border-red-600 aria-invalid:focus:ring-red-600/20 dark:border-zinc-700 dark:bg-zinc-900"
          />
          <button
            type="submit"
            disabled={pending || !draft.trim() || tooLong}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900"
          >
            {a.send}
          </button>
        </div>
        {length >= SHOW_COUNT_FROM && (
          <p id={countId} role={tooLong ? "alert" : undefined} className={`text-xs ${tooLong ? "text-red-700 dark:text-red-300" : "text-zinc-500"}`}>
            {tooLong ? fill(a.tooLong, { max: number(MAX_CHARS) }) : fill(a.charCount, { n: number(length), max: number(MAX_CHARS) })}
          </p>
        )}
        <p className="text-xs text-zinc-500">{a.disclaimer}</p>
      </form>
    </section>
  );
}

/** Model text as plain text; only **bold** is turned into markup (React escapes the rest). */
function RichText({ text }: { text: string }) {
  return (
    <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">
      {text.split(/(\*\*[^*\n]+\*\*)/g).map((part, i) =>
        part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
      )}
    </div>
  );
}

function OpenButton({ label, onClick, ref }: { label: string; onClick?: () => void; ref?: React.Ref<HTMLButtonElement> }) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className="fixed right-4 bottom-4 z-40 flex items-center gap-2 rounded-full bg-zinc-900 px-4 py-3 text-sm font-medium text-white shadow-lg hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-200"
    >
      <SparkIcon />
      {label}
    </button>
  );
}

function SparkIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
      <path d="M12 2l1.8 5.4L19 9l-5.2 1.6L12 16l-1.8-5.4L5 9l5.2-1.6zM19 14l.9 2.6 2.6.9-2.6.9L19 21l-.9-2.6-2.6-.9 2.6-.9zM5 15l.7 1.8 1.8.7-1.8.7L5 20l-.7-1.8-1.8-.7 1.8-.7z" />
    </svg>
  );
}
