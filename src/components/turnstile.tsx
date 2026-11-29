"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

type TurnstileApi = {
  render: (el: HTMLElement, options: { sitekey: string; language?: string; "response-field-name"?: string }) => string;
  remove: (id: string) => void;
  reset: (id: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/**
 * Cloudflare Turnstile widget. Adds a hidden `cf-turnstile-response` field to
 * the surrounding form. Renders nothing when no site key is configured.
 *
 * A token is valid for one check only: pass the form's last result as `resetOn` so
 * the widget fetches a fresh token after a failed submit.
 */
export function Turnstile({ language, resetOn }: { language: string; resetOn?: unknown }) {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const ref = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const firstResult = useRef(resetOn);
  const [ready, setReady] = useState(() => typeof window !== "undefined" && Boolean(window.turnstile));

  useEffect(() => {
    if (!siteKey || !ready || !ref.current || !window.turnstile) return;
    const id = window.turnstile.render(ref.current, { sitekey: siteKey, language });
    widget.current = id;
    return () => {
      widget.current = null;
      window.turnstile?.remove(id);
    };
  }, [siteKey, ready, language]);

  useEffect(() => {
    if (resetOn === firstResult.current || !widget.current) return;
    window.turnstile?.reset(widget.current);
  }, [resetOn]);

  if (!siteKey) return null;
  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => setReady(true)}
      />
      <div ref={ref} className="min-h-16" />
    </>
  );
}
