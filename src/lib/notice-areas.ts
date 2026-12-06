/**
 * The open windows that can show notices, in the order they opened. A modal `<dialog>` covers
 * everything below it, so only the one opened last, or the page when there is none, shows them.
 */
let open: readonly string[] = [];
const listeners = new Set<() => void>();

function set(next: readonly string[]) {
  open = next;
  listeners.forEach((listener) => listener());
}

/** Puts the window `key` on top; the answer takes it away again. */
export function openNoticeArea(key: string) {
  set([...open, key]);
  return () => {
    if (open.includes(key)) set(open.filter((other) => other !== key));
  };
}

export function topNoticeArea(): string | null {
  return open.at(-1) ?? null;
}

export function subscribeNoticeAreas(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
