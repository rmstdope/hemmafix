"use client";

import { useEffect, useId, useRef, useSyncExternalStore } from "react";
import { toast, useSonner } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { openNoticeArea, subscribeNoticeAreas, topNoticeArea } from "@/lib/notice-areas";

/*
 * Where a message goes: every caller just calls `toast`, and only one toaster is mounted at a time,
 * the topmost open dialog's or else the page's. A newly mounted one is given the messages still up.
 */

/** A message still up this long after it came was read over the window; a newer one came as it closed. */
const SETTLE_MS = 300;

const useTopArea = () => useSyncExternalStore(subscribeNoticeAreas, topNoticeArea, () => null);

/** The page's notices, for the root layout. */
export function PageNotices() {
  if (useTopArea() !== null) return null;
  /* At the bottom, as the agreed mockups draw notices: at the top they covered the field they were about.
     On a phone a notice spans the width, so it sits above the round + (--notice-over-add) rather
     than over it, where the + could not be tapped until it faded. */
  return (
    <Toaster
      position="bottom-center"
      offset={{ bottom: "calc(var(--parts-bar-h) + env(safe-area-inset-bottom) + 1.5rem)" }}
      mobileOffset={{ bottom: "calc(var(--parts-bar-h) + env(safe-area-inset-bottom) + var(--notice-over-add))" }}
    />
  );
}

/**
 * Put inside every modal `<dialog>`, for as long as it is open: it covers the page's notices. What
 * was shown over the window goes with it; what is raised as it closes moves to what is below.
 */
export function DialogNotices() {
  const key = useId();
  const top = useTopArea();
  const { toasts } = useSonner();
  /** The messages that were already up when the window opened, which stay when it closes. */
  const before = useRef(new Set<number | string>());
  const shown = useRef(new Set<number | string>());
  const timers = useRef(new Map<number | string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    before.current = new Set(toast.getToasts().map((t) => t.id));
    const close = openNoticeArea(key);
    const pending = timers.current;
    const over = shown.current;
    return () => {
      pending.forEach(clearTimeout);
      pending.clear();
      over.forEach((id) => toast.dismiss(id));
      over.clear();
      close();
    };
  }, [key]);

  useEffect(() => {
    for (const { id } of toasts) {
      if (before.current.has(id) || timers.current.has(id)) continue;
      timers.current.set(id, setTimeout(() => shown.current.add(id), SETTLE_MS));
    }
  }, [toasts]);

  if (key !== top) return null;
  // At the top: at the bottom a message would cover the window's own button.
  return <Toaster position="top-center" offset={{ top: "1rem" }} mobileOffset={{ top: "1rem" }} />;
}
