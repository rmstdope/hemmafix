// Keeping the person's place after a failed save, so a retry is one press away.
import { useCallback, useEffect, useMemo, useRef } from "react";

/** Nothing has focus, or only the open window has. */
const lost = () =>
  !document.activeElement || document.activeElement === document.body || document.activeElement instanceof HTMLDialogElement;

/**
 * For fields disabled while `busy`: the element handed to the returned function gets focus back
 * once the page is drawn without `busy`, unless the person has moved on.
 */
export function useRegainFocus(busy: boolean) {
  const wanted = useRef<Element | null>(null);
  useEffect(() => {
    const el = wanted.current;
    if (busy || !el) return;
    wanted.current = null;
    if (el instanceof HTMLElement && lost()) el.focus();
  }, [busy]);
  return useCallback((el: Element | null) => {
    wanted.current = el;
  }, []);
}

/**
 * For a button that leaves the screen while its save runs: `attach(key)` goes in its `ref` and
 * `want(key)` is called when the save failed, so it takes focus again as it returns.
 */
export function useRefocus() {
  const wanted = useRef<string | null>(null);
  return useMemo(
    () => ({
      want: (key: string) => {
        wanted.current = key;
      },
      attach: (key: string, el: HTMLElement | null) => {
        if (!el || wanted.current !== key) return;
        wanted.current = null;
        if (lost()) el.focus();
      },
    }),
    [],
  );
}
