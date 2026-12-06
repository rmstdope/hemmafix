"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { FloatingAdd } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import {
  calendarLinkRequest,
  returnIntent,
  returnsToNewEvent,
  type CalendarAction,
  type CalendarDay,
  type CalendarIntent,
  type CalendarView as View,
} from "@/lib/calendar";
import { todayIso } from "@/lib/dates";
import type { EventDraft } from "@/lib/event-draft";
import { nextSheet, type OpenSheet } from "@/lib/event-details";
import { addedNote, newForm } from "@/lib/event-form";
import { SAVE_FAILED } from "@/lib/routine-texts";
import { setNeedsCalendarAccess } from "./access-store";
import { CalendarSkeleton } from "./calendar-skeleton";
import { PermissionBox } from "./event-boxes";
import { EventSheet } from "./event-sheet";
import { allowChangeForNewEvent, takeDraft } from "./new-event";
import { NewEventSheet, type Added } from "./new-event-sheet";

/** How often an open page reads Google again: how late a change there shows. */
const LOOK_MS = 15_000;
/** Longer than the server waits for Google, so only a lost connection reaches it. */
const GIVE_UP_MS = 60_000;
/** How long a new event stays outlined. */
const OUTLINE_MS = 3_000;

const emptyDraft = (): EventDraft => {
  const form = newForm(new Date());
  return { initial: form, values: form };
};

/**
 * The family calendar's coming days, read again and again while the page is shown. What was read is
 * held only here, never on the device.
 */
export function CalendarView({ loginHint }: { loginHint?: string }) {
  const router = useRouter();
  /** null while there is nothing to show yet. */
  const [view, setView] = useState<View | null>(null);
  const reading = useRef(false);
  /** The event someone has open, if any. */
  const [sheet, setSheet] = useState<(OpenSheet & { startWith: CalendarAction | null }) | null>(null);
  const openId = useRef<string | undefined>(undefined);
  /** True while something in the sheet is being changed. */
  const held = useRef(false);
  /** The event, and the action, that the address asked to have opened on the way back from Google. */
  const returning = useRef<CalendarIntent | null>(null);
  /** Counts the writes to Google, after which an older reading is out of date. */
  const writes = useRef(0);
  /** The card that opened the sheet. */
  const opener = useRef<HTMLButtonElement | null>(null);
  /** The new event being filled in, apart from what is read, which never touches it. */
  const [adding, setAdding] = useState<EventDraft | null>(null);
  /** Whether + was pressed without the right to change. */
  const [askingToAdd, setAskingToAdd] = useState(false);
  /** The form to open on the way back from Google. */
  const returningToAdd = useRef<EventDraft | null>(null);
  /** The event just added. */
  const [added, setAdded] = useState<string | null>(null);
  const plus = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!added) return;
    // The card's box, not its button, holds the margins that keep it clear of the header, and of the + and the note below.
    document.querySelector(`[data-event="${CSS.escape(added)}"]`)?.closest("li")?.scrollIntoView({ block: "nearest" });
    const timer = setTimeout(() => setAdded(null), OUTLINE_MS);
    return () => clearTimeout(timer);
  }, [added]);

  // A page that is left is kept, hidden: its sheet must not be waiting on the way back.
  useEffect(
    () => () => {
      setSheet(null);
      setAdding(null);
      setAskingToAdd(false);
      openId.current = undefined;
    },
    [],
  );

  const shownId = sheet?.details.id;
  useEffect(() => {
    const closed = openId.current;
    openId.current = shownId;
    // A card that moved while its sheet was open is a new one; focus goes to it instead.
    if (shownId || !closed || document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>(`[data-event="${CSS.escape(closed)}"]`)?.focus({ preventScroll: true });
  }, [shownId]);

  const read = useCallback(async () => {
    if (reading.current) return;
    reading.current = true;
    try {
      let before: number;
      do {
        before = writes.current;
        const asked = openId.current;
        const url = asked ? `/api/calendar?event=${encodeURIComponent(asked)}` : "/api/calendar";
        const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(GIVE_UP_MS) });
        // Logged out: the refresh leads to the login page.
        if (response.status === 401) return router.refresh();
        if (!response.ok) throw new Error(`${response.status}`);
        const next = (await response.json()) as View;
        // Written to while Google was being read: read again.
        if (before !== writes.current) continue;
        setView(next);
        if (!held.current) {
          setSheet((shown) => {
            if (!shown) return shown;
            const after = nextSheet(shown, next, asked);
            return after && { ...after, startWith: shown.startWith };
          });
        }
        const draft = returningToAdd.current;
        if (draft && next.state !== "unreachable") {
          returningToAdd.current = null;
          // Only for someone who agreed.
          if (next.state === "ok" && next.mayChange) setAdding(draft);
        }
        const back = returning.current;
        if (back && next.state !== "unreachable") {
          returning.current = null;
          const details = next.state === "ok" ? next.details[back.eventId] : undefined;
          if (details) setSheet({ details, deleted: false, startWith: back.action });
        }
        // A Google that does not answer says nothing about the access.
        if (next.state === "needs-access" || next.mayChange === false) setNeedsCalendarAccess(true);
        else if (next.state !== "unreachable") setNeedsCalendarAccess(false);
      } while (before !== writes.current);
    } catch {
      // Hemmafix does not answer, as during a deploy: what is shown stays.
      setView((shown) => shown ?? { state: "unreachable" });
    } finally {
      reading.current = false;
    }
  }, [router, setAdding]);

  useEffect(() => {
    const whenVisible = () => {
      if (document.visibilityState === "visible") void read();
    };
    const back = returnIntent(window.location.search);
    // Taken on every arrival, so that what was typed never outlives one.
    const draft = takeDraft();
    if (returnsToNewEvent(window.location.search)) {
      returningToAdd.current = draft ?? emptyDraft();
      window.history.replaceState(null, "", window.location.pathname);
    }
    if (back) {
      returning.current = back;
      openId.current = back.eventId;
      // A reload is to show the list, with no sheet open.
      window.history.replaceState(null, "", window.location.pathname);
    }
    const first = setTimeout(read);
    const timer = setInterval(whenVisible, LOOK_MS);
    document.addEventListener("visibilitychange", whenVisible);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", whenVisible);
    };
  }, [read]);

  const hold = useCallback(
    (busy: boolean) => {
      const released = held.current && !busy;
      held.current = busy;
      // The sheet catches up with what it was kept from.
      if (released) void read();
    },
    [read],
  );

  const written = (next: View, eventId?: string) => {
    writes.current++;
    // A calendar that could not be read after the write keeps what was shown; the next look brings it.
    if (next.state === "ok") {
      setView(next);
      const details = eventId ? next.details[eventId] : undefined;
      if (details) {
        openId.current = details.id;
        setSheet({ details, deleted: false, startWith: null });
      }
    }
    held.current = false;
    void read();
  };

  const mayChange = view !== null && view.state !== "needs-access" && view.mayChange !== false;

  const needsPermission = () => {
    setView((shown) => (shown && shown.state !== "needs-access" ? { ...shown, mayChange: false } : shown));
    setNeedsCalendarAccess(true);
  };

  const wasAdded = ({ title, eventId, firstDay, view: next }: Added) => {
    writes.current++;
    // A calendar that could not be read after the write keeps what was shown; the next look brings it.
    if (next.state === "ok") setView(next);
    setAdding(null);
    setAdded(eventId);
    toast.success(addedNote(title, firstDay, todayIso()));
    void read();
  };

  const retry = (
    <Button
      variant="outline"
      className="h-11 px-4"
      onClick={() => {
        setView(null);
        void read();
      }}
    >
      Försök igen
    </Button>
  );

  const shown = () => {
    if (!view) return <CalendarSkeleton />;
    switch (view.state) {
      case "needs-access":
        return (
          <Card
            picture="📅"
            title="Se familjens kalender här"
            text="Ge Hemmafix tillgång till familjekalendern i ditt Google-konto, så ser du vad som händer de närmaste 14 dagarna och kan lägga till händelser och ändra det du själv har skapat."
          >
            <GiveAccess loginHint={loginHint} />
          </Card>
        );
      case "no-calendar":
        return (
          <Card
            picture="🔍"
            title="Ingen familjekalender hittades"
            text="Ditt Google-konto har ingen familjekalender. Den finns när du är med i en familjegrupp i Google."
          >
            {retry}
          </Card>
        );
      case "unreachable":
        return (
          <Card picture="⚠️" title="Kunde inte hämta kalendern" text="Google svarar inte just nu.">
            {retry}
          </Card>
        );
      case "ok":
        if (view.days.length === 0) {
          return <Card picture="🌤️" title="Inget i kalendern" text="Familjekalendern är tom de närmaste 14 dagarna." />;
        }
        return (
          <Days
            days={view.days}
            added={added}
            onOpen={(id, card) => {
              const details = view.details[id];
              if (!details) return;
              opener.current = card;
              openId.current = id;
              setSheet({ details, deleted: false, startWith: null });
              // The form starts from what Google holds now.
              void read();
            }}
          />
        );
    }
  };

  return (
    <div className="flex flex-1 flex-col">
      {/* A block of its own, so that the margins inside it collapse as in the page. */}
      <div>
        {view && view.state !== "needs-access" && view.mayChange === false && (
          <Card picture="✏️" title="Lägg till och ändra händelser här" text="Ge Hemmafix rätt att ändra i familjekalendern, så kan du lägga till händelser och ändra eller ta bort det du själv har skapat.">
            <GiveAccess loginHint={loginHint} />
          </Card>
        )}
        {shown()}
      </div>
      {view?.state === "ok" && (
        <FloatingAdd
          label="Ny händelse"
          buttonRef={plus}
          onClick={() => (mayChange ? setAdding(emptyDraft()) : setAskingToAdd(true))}
        />
      )}
      {adding && (
        <NewEventSheet
          draft={adding}
          loginHint={loginHint}
          onClose={() => setAdding(null)}
          onAdded={wasAdded}
          onNeedsPermission={needsPermission}
          returnFocusTo={plus}
        />
      )}
      {askingToAdd && (
        <PermissionBox
          returnFocusTo={plus}
          onClose={() => setAskingToAdd(false)}
          onContinue={async () => {
            if (await allowChangeForNewEvent(loginHint)) return;
            setAskingToAdd(false);
            toast.error(SAVE_FAILED);
          }}
        />
      )}
      {sheet && (
        <EventSheet
          sheet={sheet}
          mayChange={mayChange}
          startWith={sheet.startWith}
          loginHint={loginHint}
          onBusy={hold}
          onClose={() => setSheet(null)}
          onWritten={written}
          onGone={() => {
            setSheet((shown) => shown && { ...shown, deleted: true });
            held.current = false;
            writes.current++;
            void read();
          }}
          onNeedsPermission={needsPermission}
          returnFocusTo={opener}
        />
      )}
    </div>
  );
}

function GiveAccess({ loginHint }: { loginHint?: string }) {
  return (
    <Button
      className="h-11 px-4"
      onClick={async () => {
        // On success the browser leaves for Google, and comes back to Kalender.
        const failed = await authClient
          .linkSocial({ ...calendarLinkRequest(), loginHint })
          .then((result) => result.error !== null)
          .catch(() => true);
        if (failed) toast.error(SAVE_FAILED);
      }}
    >
      Ge tillgång med Google
    </Button>
  );
}

function Card({ picture, title, text, children }: { picture: string; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="sky-box mt-8 rounded-xl border border-dashed px-5 py-6 text-center">
      <p className="text-4xl" aria-hidden>
        {picture}
      </p>
      <h2 className="mt-2 mb-1.5 font-semibold">{title}</h2>
      <p className="text-sm text-muted-foreground">{text}</p>
      {children ? <div className="mt-4">{children}</div> : null}
    </div>
  );
}

/** The days with their events. Each card opens its event's sheet. */
function Days({
  days,
  added,
  onOpen,
}: {
  days: CalendarDay[];
  /** The event to outline. */
  added: string | null;
  onOpen: (id: string, card: HTMLButtonElement) => void;
}) {
  return (
    <>
      {days.map(({ day, heading, events }) => (
        <section key={day}>
          <h2 className="on-sky-muted mt-4 mb-1.5 text-sm font-semibold text-muted-foreground">
            <span className="on-sky text-foreground">{heading.lead}</span>
            {heading.rest ? ` · ${heading.rest}` : null}
          </h2>
          <ul className="space-y-2">
            {events.map((event) => (
              <li
                key={event.id}
                data-ended={event.ended || undefined}
                data-added={event.id === added || undefined}
                className="scroll-mt-[calc(var(--bar-under,0px)+0.5rem)] scroll-mb-[calc(var(--parts-bar-h)+env(safe-area-inset-bottom)+var(--room-below))] rounded-xl border bg-card wrap-anywhere data-added:ring-3 data-added:ring-primary data-ended:opacity-45"
              >
                <button
                  type="button"
                  data-event={event.id}
                  onClick={(e) => onOpen(event.id, e.currentTarget)}
                  className="block w-full cursor-pointer rounded-xl px-3 py-2.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span className="block font-semibold">{event.title}</span>
                  <span className="block text-sm text-muted-foreground">{event.line}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {/* On a phone the page must reach --room-below under the last card, or it cannot be scrolled clear of
          the note and the +. Already there: this line with its margin (2.5rem), the + and main's pb-4. */}
      <p className="on-sky-muted mt-5 text-center text-sm text-muted-foreground max-sm:pb-[calc(var(--room-below)-2.5rem-var(--add-size)-1rem)]">Visar de närmaste 14 dagarna.</p>
    </>
  );
}
