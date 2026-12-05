// The trip to Google from a new event, and what the browser keeps for the way back.
import { authClient } from "@/lib/auth-client";
import { calendarLinkRequest } from "@/lib/calendar";
import { readDraft, type EventDraft } from "@/lib/event-draft";

const KEY = "hemmafix.new-event";

/** The draft is taken once: a reload after this shows no form. */
export function takeDraft(): EventDraft | null {
  try {
    const stored = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return readDraft(stored);
  } catch {
    return null;
  }
}

/**
 * Leaves for Google to be allowed to change, keeping `draft` for the way back. False when the way
 * there could not be started.
 */
export async function allowChangeForNewEvent(loginHint: string | undefined, draft?: EventDraft): Promise<boolean> {
  try {
    if (draft) sessionStorage.setItem(KEY, JSON.stringify(draft));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage the browser refuses: the form comes back empty.
  }
  return authClient
    .linkSocial({ ...calendarLinkRequest({ newEvent: true }), loginHint })
    .then((result) => result.error === null)
    .catch(() => false);
}
