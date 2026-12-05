"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { nextWaitEnd } from "@/lib/cooldown";

/** The longest delay a browser timer takes. */
const MAX_TIMER_MS = 2_147_483_647;

type Waits = Parameters<typeof nextWaitEnd>[0];

/**
 * The server's clock, kept in the browser, so that an open screen sees a bonus chore's wait end at
 * the minute shown, with no request. `now` moves only when a wait ends or the page is looked at
 * again (a phone that slept may not have run its timer); `isOver` asks the clock at that moment.
 */
export function useWaitClock(items: Waits, serverNow: string) {
  const [now, setNow] = useState(() => Date.parse(serverNow));
  // How far the server is ahead of this device, so a device clock set wrong opens nothing early.
  const ahead = useRef(0);

  useEffect(() => {
    ahead.current = Date.parse(serverNow) - Date.now();
  }, [serverNow]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(timer);
      const current = Date.now() + ahead.current;
      setNow(current);
      const next = nextWaitEnd(items, current);
      if (next !== null) timer = setTimeout(look, Math.min(next - current, MAX_TIMER_MS));
    };
    // Not called straight away: an effect sets no state in its own body.
    timer = setTimeout(look);
    const onVisible = () => document.visibilityState === "visible" && look();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", look);
    window.addEventListener("focus", look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", look);
      window.removeEventListener("focus", look);
    };
  }, [items, serverNow]);

  const isOver = useCallback((until: Date) => until.getTime() <= Date.now() + ahead.current, []);
  return { now, isOver };
}
