"use client";

import NextLink, { useLinkStatus } from "next/link";
import { createContext, useCallback, useContext, useEffect, useState, type ComponentProps } from "react";

// Shows a bar and a spinner at the top of the page while a link navigation waits
// for the server. Links report their pending state with Next's useLinkStatus, so
// instant (prefetched) navigations never flash the indicator.

const PendingContext = createContext<(delta: 1 | -1) => void>(() => {});
const CountContext = createContext(0);

export function NavigationProgressProvider({ children }: { children: React.ReactNode }) {
  const [count, setCount] = useState(0);
  const report = useCallback((delta: 1 | -1) => setCount((c) => Math.max(0, c + delta)), []);
  return (
    <PendingContext.Provider value={report}>
      <CountContext.Provider value={count}>{children}</CountContext.Provider>
    </PendingContext.Provider>
  );
}

function PendingReporter() {
  const { pending } = useLinkStatus();
  const report = useContext(PendingContext);
  useEffect(() => {
    if (!pending) return;
    report(1);
    return () => report(-1);
  }, [pending, report]);
  return null;
}

/** next/link plus a pending report for the page-level loading indicator. */
export function Link({ children, ...props }: ComponentProps<typeof NextLink>) {
  return (
    <NextLink {...props}>
      {children}
      <PendingReporter />
    </NextLink>
  );
}

export function NavigationProgressBar({ label }: { label: string }) {
  if (useContext(CountContext) === 0) return null;
  // .nav-progress fades in after a short delay, so fast navigations do not flash it.
  return (
    <div
      role="status"
      className="nav-progress pointer-events-none fixed inset-x-0 top-0 z-50"
      data-testid="navigation-progress"
    >
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="h-0.5 w-full overflow-hidden bg-zinc-900/10 dark:bg-zinc-50/10">
        <div className="nav-progress-bar h-full w-1/3 bg-zinc-900 dark:bg-zinc-50" />
      </div>
      <div
        aria-hidden="true"
        className="absolute top-2 right-3 size-5 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-900 motion-reduce:animate-none dark:border-zinc-700 dark:border-t-zinc-50"
      />
    </div>
  );
}
