// The Kalender part: what Google's events look like on the page, and the access that reading
// them takes. Pure: the server reads Google (src/server/calendar.ts) and the browser only shows.
import { addDays, formatTime, todayIso } from "./dates";
import type { EventDetails } from "./event-details";

/** Reading the calendar, the list of the person's calendars included. */
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
/** Changing and removing events; it does not cover the list of calendars. */
export const CALENDAR_CHANGE_SCOPE = "https://www.googleapis.com/auth/calendar.events";

/** How many days after today Kalender shows. */
export const CALENDAR_DAYS = 14;

/** What the person was about to do with an event when they were sent to Google. */
export type CalendarAction = "edit" | "remove";
/** The event, and the action, that the way back from Google opens again. */
export type CalendarIntent = { eventId: string; action: CalendarAction | null };

const ACTION_WORDS: Record<CalendarAction, string> = { edit: "andra", remove: "ta-bort" };

/** The address's word for coming back to a new event. */
const NEW_EVENT = "ny";

/**
 * What asking a family member for access sends to Better Auth, which sends them on to Google.
 * With `back`, they return to that event's sheet, or to a new event's form; the action is done, and
 * the form opened, only if they agreed.
 */
export function calendarLinkRequest(back?: { eventId: string; action: CalendarAction } | { newEvent: true }) {
  const event = back && "eventId" in back ? back : null;
  const sheet = event ? `/kalender?handelse=${encodeURIComponent(event.eventId)}` : "/kalender";
  return {
    provider: "google" as const,
    scopes: [CALENDAR_SCOPE, CALENDAR_CHANGE_SCOPE],
    callbackURL: event ? `${sheet}&gor=${ACTION_WORDS[event.action]}` : back ? `${sheet}?${NEW_EVENT}=ja` : sheet,
    errorCallbackURL: sheet,
    // A refresh token, so the calendar can be reached later: Google gives one only when asked this way.
    additionalParams: { access_type: "offline", prompt: "consent" },
  };
}

export const returnsToNewEvent = (search: string) => new URLSearchParams(search).has(NEW_EVENT);

/** What to open, from the query of the address the person came back to. */
export function returnIntent(search: string): CalendarIntent | null {
  const query = new URLSearchParams(search);
  const eventId = query.get("handelse");
  if (!eventId || !EVENT_ID.test(eventId)) return null;
  const word = query.get("gor");
  const action = (Object.keys(ACTION_WORDS) as CalendarAction[]).find((a) => ACTION_WORDS[a] === word);
  return { eventId, action: action ?? null };
}

/** A Google Calendar event's id, an occurrence of a series included. */
export const EVENT_ID = /^[A-Za-z0-9_-]{1,1024}$/;

const scopesOf = (stored: string | null | undefined) => (stored ?? "").split(/[\s,]+/).filter(Boolean);
const without = (stored: string | null | undefined, gone: string[]) =>
  scopesOf(stored)
    .filter((s) => !gone.includes(s))
    .join(",");

export function hasCalendarScope(stored: string | null | undefined): boolean {
  return scopesOf(stored).includes(CALENDAR_SCOPE);
}

export function hasChangeScope(stored: string | null | undefined): boolean {
  return hasCalendarScope(stored) && scopesOf(stored).includes(CALENDAR_CHANGE_SCOPE);
}

/** The stored scopes (comma separated, as Better Auth keeps them) without the calendar's. */
export function withoutCalendarScope(stored: string | null | undefined): string {
  return without(stored, [CALENDAR_SCOPE, CALENDAR_CHANGE_SCOPE]);
}

/** The stored scopes without the right to change; reading stays. */
export function withoutChangeScope(stored: string | null | undefined): string {
  return without(stored, [CALENDAR_CHANGE_SCOPE]);
}

/** The calendar a Google family group shares has an id of its own form. */
export function isFamilyCalendarId(id: string): boolean {
  return id.startsWith("family") && id.endsWith("@group.calendar.google.com");
}

/** A timed event has `dateTime`; an all-day one `date`, whose end is the day after its last. */
export type CalendarEventTime = { dateTime: string } | { date: string };

export type CalendarEvent = {
  id: string;
  title: string | null;
  location: string | null;
  start: CalendarEventTime;
  end: CalendarEventTime;
  description?: string | null;
  guests?: CalendarGuest[];
  creator?: CalendarPerson | null;
  /** The repeating event this is one occurrence of, and that one's rule when it could be read. */
  seriesId?: string | null;
  rule?: CalendarRule | null;
  /** For a series that Hemmafix cut off from another: that first one's id. */
  originSeriesId?: string | null;
};

export type CalendarPerson = { email: string | null; name: string | null };
/**
 * `answer` is Google's `responseStatus`; a `resource` is a meeting room; `self` is the calendar the
 * event was read from, whatever form Google gives its address in.
 */
export type CalendarGuest = CalendarPerson & { answer: string | null; resource?: boolean; self?: boolean };
/** A series' recurrence lines (RFC 5545) and when its first occurrence starts. */
export type CalendarRule = { lines: string[]; start: CalendarEventTime };

export type CalendarCard = { id: string; title: string; line: string; ended: boolean };

/** `lead` is the part set strong: "Idag", "Imorgon" or the whole date. */
export type CalendarDay = { day: string; heading: { lead: string; rest: string | null }; events: CalendarCard[] };

export type CalendarView =
  | { state: "needs-access" }
  /** `mayChange` is false while the person has only let Hemmafix read. */
  | { state: "no-calendar"; mayChange: boolean }
  /** Without `mayChange` when it is the browser that cannot reach Hemmafix. */
  | { state: "unreachable"; mayChange?: boolean }
  /** `details` is what each event's sheet shows, by event id. */
  | { state: "ok"; mayChange: boolean; days: CalendarDay[]; details: Record<string, EventDetails> };

const longDate = new Intl.DateTimeFormat("sv-SE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** "söndag 29 november", with the year when it is not today's. */
export function dayText(day: string, today: string): string {
  const year = day.slice(0, 4);
  return longDate.format(new Date(`${day}T00:00:00Z`)) + (year === today.slice(0, 4) ? "" : ` ${year}`);
}

function heading(day: string, today: string): CalendarDay["heading"] {
  const text = dayText(day, today);
  if (day === today) return { lead: "Idag", rest: text };
  if (day === addDays(today, 1)) return { lead: "Imorgon", rest: text };
  return { lead: text.charAt(0).toUpperCase() + text.slice(1), rest: null };
}

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
export const oneLine = (text: string | null) => text?.replace(/\s+/g, " ").trim() ?? "";
export const eventTitle = (event: CalendarEvent) => oneLine(event.title) || "(Ingen titel)";

/** An event's days and clock times in the home's time zone, an all-day one ending on its last day. */
export function eventTimes(start: CalendarEventTime, end: CalendarEventTime) {
  if ("date" in start) {
    const last = "date" in end ? addDays(end.date, -1) : start.date;
    const endDate = last < start.date ? start.date : last;
    // The times offered when Heldag is switched off.
    return { allDay: true, startDate: start.date, startTime: "12:00", endDate, endTime: "13:00" };
  }
  const from = new Date(start.dateTime);
  const to = new Date("dateTime" in end ? end.dateTime : start.dateTime);
  return {
    allDay: false,
    startDate: todayIso(from),
    startTime: formatTime(from),
    endDate: todayIso(to),
    endTime: formatTime(to),
  };
}

/** An event placed in time: its first and last day, and what orders it within a day. */
export function placed(event: CalendarEvent) {
  if ("date" in event.start) {
    const first = event.start.date;
    const end = "date" in event.end ? addDays(event.end.date, -1) : first;
    return { first, last: end < first ? first : end, allDay: true, startsAt: Date.parse(first), endsAt: null, time: "Heldag" };
  }
  const start = new Date(event.start.dateTime);
  const end = new Date("dateTime" in event.end ? event.end.dateTime : event.start.dateTime);
  const first = todayIso(start);
  // The last moment it covers: one that ends at midnight does not reach the next day.
  const last = todayIso(new Date(Math.max(start.getTime(), end.getTime() - 1)));
  return {
    first,
    last,
    allDay: false,
    startsAt: start.getTime(),
    endsAt: end.getTime(),
    time: `${formatTime(start)}–${formatTime(end)}`,
  };
}

const byTitle = new Intl.Collator("sv-SE");

/**
 * Today and the following days, each with the events that cover it. Days without events are left
 * out. All-day events lead their day; the rest go by when they started.
 */
export function agenda(events: CalendarEvent[], now: Date): CalendarDay[] {
  const today = todayIso(now);
  const final = addDays(today, CALENDAR_DAYS);
  const all = events
    .map((event) => ({ event, title: eventTitle(event), ...placed(event) }))
    .sort(
      (a, b) => Number(b.allDay) - Number(a.allDay) || a.startsAt - b.startsAt || byTitle.compare(a.title, b.title),
    );

  const days: CalendarDay[] = [];
  for (let day = today; day <= final; day = addDays(day, 1)) {
    const cards = all
      .filter((e) => e.first <= day && day <= e.last)
      .map((e): CalendarCard => {
        const length = dayNumber(e.last) - dayNumber(e.first) + 1;
        const nth = dayNumber(day) - dayNumber(e.first) + 1;
        const line = [e.time, length > 1 ? `dag ${nth} av ${length}` : "", oneLine(e.event.location)];
        return {
          id: e.event.id,
          title: e.title,
          line: line.filter(Boolean).join(" · "),
          ended: day === today && e.endsAt !== null && e.endsAt <= now.getTime(),
        };
      });
    if (cards.length > 0) days.push({ day, heading: heading(day, today), events: cards });
  }
  return days;
}
