"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import {
  calendarLinkRequest,
  returnIntent,
  type CalendarAction,
  type CalendarDay,
  type CalendarIntent,
  type CalendarView as View,
} from "@/lib/calendar";
import { nextSheet, type OpenSheet } from "@/lib/event-details";
import { SAVE_FAILED } from "@/lib/routine-texts";
import { setNeedsCalendarAccess } from "./access-store";
import { CalendarSkeleton } from "./calendar-skeleton";
import { EventSheet } from "./event-sheet";

/** How often an open page reads Google again: how late a change there shows. */
const LOOK_MS = 15_000;
/** Longer than the server waits for Google, so only a lost connection reaches it. */
const GIVE_UP_MS = 60_000;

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

  // A page that is left is kept, hidden: its sheet must not be waiting on the way back.
  useEffect(
    () => () => {
      setSheet(null);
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
  }, [router]);

  useEffect(() => {
    const whenVisible = () => {
      if (document.visibilityState === "visible") void read();
    };
    const back = returnIntent(window.location.search);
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
            text="Ge Hemmafix tillgång till familjekalendern i ditt Google-konto, så ser du vad som händer de närmaste 14 dagarna och kan ändra det du själv har skapat."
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
    <>
      {view && view.state !== "needs-access" && view.mayChange === false && (
        <Card picture="✏️" title="Ändra dina händelser här" text="Ge Hemmafix rätt att ändra i familjekalendern, så kan du ändra eller ta bort det du själv har skapat.">
          <GiveAccess loginHint={loginHint} />
        </Card>
      )}
      {shown()}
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
          onNeedsPermission={() => {
            setView((shown) => (shown && shown.state !== "needs-access" ? { ...shown, mayChange: false } : shown));
            setNeedsCalendarAccess(true);
          }}
          returnFocusTo={opener}
        />
      )}
    </>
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
function Days({ days, onOpen }: { days: CalendarDay[]; onOpen: (id: string, card: HTMLButtonElement) => void }) {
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
                className="rounded-xl border bg-card wrap-anywhere data-ended:opacity-45"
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
      <p className="on-sky-muted mt-5 text-center text-sm text-muted-foreground">Visar de närmaste 14 dagarna.</p>
    </>
  );
}
