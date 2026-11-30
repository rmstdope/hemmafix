import { useLayoutEffect, useRef } from "react";

/**
 * Keeps the page where it is when new `data` arrives. After the tab has been written to the URL
 * (BoardTabs), Next.js takes its next refresh for a navigation and scrolls to the top. It does so
 * in a layout effect around the page, which runs after this one and before the microtask. That
 * order is Next's own: e2e/part-bar.spec.ts ("a live change moves the count, never the bar") fails
 * should an upgrade change it.
 */
export function useKeptScroll(data: unknown) {
  const seen = useRef(data);
  useLayoutEffect(() => {
    // Not on arriving at the page, which is to open where the router puts it.
    if (seen.current === data) return;
    seen.current = data;
    const y = window.scrollY;
    if (y === 0) return;
    queueMicrotask(() => {
      if (window.scrollY === 0) window.scrollTo(0, y);
    });
  }, [data]);
}
