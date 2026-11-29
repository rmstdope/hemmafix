// What an event's sheet says. Pure: the server works it out from what Google holds, and the
// browser shows it, picks the map and decides what an open sheet shows after a new reading.
import {
  dayText,
  eventTitle,
  oneLine,
  placed,
  type CalendarEvent,
  type CalendarPerson,
  type CalendarRule,
  type CalendarView,
} from "./calendar";
import { formatTime, todayIso } from "./dates";
import { noteParts, type NotePart } from "./event-notes";
import { firstName } from "./mcp-texts";

export type EventPlace = {
  name: string;
  rest: string | null;
  /** The whole of it, which a map is asked for. */
  full: string;
};
export type EventGuest = { name: string; answer: string };

export type EventDetails = {
  id: string;
  seriesId: string | null;
  firstDay: string;
  title: string;
  /** One or two lines. */
  when: string[];
  place: EventPlace | null;
  notes: NotePart[];
  repeats: string | null;
  guests: EventGuest[];
  creator: string | null;
};

type Reading = {
  now: Date;
  /** The home's members, who go by their Hemmafix names. */
  members: readonly { name: string; email: string }[];
  calendarId: string;
};

function when(event: CalendarEvent, today: string): string[] {
  const { first, last, allDay, startsAt, endsAt, time } = placed(event);
  const day = (iso: string) => dayText(iso, today);
  if (allDay) return [first === last ? day(first) : `${day(first)} – ${day(last)}`, time];
  if (first === last) return [day(first), time];
  const end = new Date(endsAt!);
  return [`${day(first)} ${formatTime(new Date(startsAt))} – ${day(todayIso(end))} ${formatTime(end)}`];
}

function place(location: string | null): EventPlace | null {
  const full = oneLine(location);
  const [head = "", ...tail] = full.split(",");
  const name = head.trim();
  const rest = tail.join(",").trim();
  if (name) return { name, rest: rest || null, full };
  return rest ? { name: rest, rest: null, full } : null;
}

const WEEKDAYS: Record<string, string> = {
  MO: "måndag",
  TU: "tisdag",
  WE: "onsdag",
  TH: "torsdag",
  FR: "fredag",
  SA: "lördag",
  SU: "söndag",
};
const OTHER_REPEAT = "Återkommande";

/** Plain Swedish for the common rules, and "Återkommande" for every other. */
export function repeatLabel({ lines, start }: CalendarRule): string {
  const [line, ...more] = lines.filter((l) => !l.startsWith("EXDATE"));
  if (!line?.startsWith("RRULE:") || more.length > 0) return OTHER_REPEAT;
  const { FREQ, INTERVAL = "1", ...by } = Object.fromEntries(
    line.slice("RRULE:".length).split(";").map((part) => part.split("=", 2) as [string, string]),
  );
  // Where a series ends, or its week begins, changes no word.
  for (const key of ["COUNT", "UNTIL", "WKST"]) delete by[key];
  /** Whether the rule narrows by these only, each to the shape given. */
  const only = (allowed: Record<string, RegExp>) =>
    Object.entries(by).every(([key, value]) => allowed[key]?.test(value));
  if (FREQ === "WEEKLY" && only({ BYDAY: /^(MO|TU|WE|TH|FR|SA|SU)$/ })) {
    if (INTERVAL === "2") return "Varannan vecka";
    const day = "date" in start ? start.date : todayIso(new Date(start.dateTime));
    const named = by.BYDAY;
    const weekday = named ? WEEKDAYS[named] : dayText(day, day).split(" ")[0];
    return INTERVAL === "1" ? `Varje ${weekday}` : OTHER_REPEAT;
  }
  if (INTERVAL !== "1") return OTHER_REPEAT;
  if (FREQ === "DAILY" && only({})) return "Varje dag";
  const monthDay = /^-?\d+$/;
  const nthWeekday = /^-?\d(MO|TU|WE|TH|FR|SA|SU)$/;
  if (FREQ === "MONTHLY" && Object.keys(by).length <= 1 && only({ BYMONTHDAY: monthDay, BYDAY: nthWeekday })) {
    return "Varje månad";
  }
  if (FREQ === "YEARLY" && only({ BYMONTH: /^\d+$/, BYMONTHDAY: monthDay })) return "Varje år";
  return OTHER_REPEAT;
}

const ANSWERS: Record<string, string> = { accepted: "Kommer", declined: "Kommer inte", tentative: "Kanske" };

export function eventDetails(event: CalendarEvent, { now, members, calendarId }: Reading): EventDetails {
  const atHome = new Map(members.map((m) => [m.email.toLowerCase(), firstName(m.name)]));
  const nameOf = ({ email, name }: CalendarPerson) =>
    (email ? atHome.get(email.toLowerCase()) : undefined) || oneLine(name) || email || null;
  const seriesId = event.seriesId ?? null;
  return {
    id: event.id,
    seriesId,
    firstDay: placed(event).first,
    title: eventTitle(event),
    when: when(event, todayIso(now)),
    place: place(event.location),
    notes: noteParts(event.description),
    repeats: seriesId ? (event.rule ? repeatLabel(event.rule) : OTHER_REPEAT) : null,
    guests: (event.guests ?? []).flatMap((guest) => {
      // Rooms are booked, not invited, and the family calendar is where the event is.
      if (guest.resource || guest.email === calendarId) return [];
      const name = nameOf(guest);
      return name ? [{ name, answer: ANSWERS[guest.answer ?? ""] ?? "Har inte svarat" }] : [];
    }),
    creator: event.creator ? nameOf(event.creator) : null,
  };
}

export type Device = { userAgent: string; maxTouchPoints: number };

/** Where a press on a place leads: the phone's map app, or Google Maps on a computer. */
export function mapLink(place: string, { userAgent, maxTouchPoints }: Device): { href: string; newTab: boolean } {
  const query = encodeURIComponent(place);
  if (/Android/.test(userAgent)) return { href: `geo:0,0?q=${query}`, newTab: false };
  // An iPad says it is a Mac; only it has fingers.
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) {
    return { href: `https://maps.apple.com/?q=${query}`, newTab: true };
  }
  return { href: `https://www.google.com/maps/search/?api=1&query=${query}`, newTab: true };
}

export type OpenSheet = { details: EventDetails; deleted: boolean };

/** An edit of "this and the following events" gives them a series of their own, `<id>_R<time>`. */
const originalSeries = (seriesId: string) => seriesId.replace(/_R\d{8}(T\d{6}Z?)?$/, "");

/**
 * What an open sheet shows after a new reading, or null when it is to close. `asked` is the event
 * the reading looked up by itself, if any: only then does its absence mean that it is deleted.
 */
export function nextSheet(sheet: OpenSheet, view: CalendarView, asked: string | undefined): OpenSheet | null {
  if (view.state === "unreachable") return sheet;
  if (view.state !== "ok") return null;
  const { id, seriesId, firstDay } = sheet.details;
  const found =
    view.details[id] ??
    // A series whose time is changed gets new ids; the same day's occurrence is the same event.
    (seriesId
      ? Object.values(view.details).find(
          (e) => e.seriesId && originalSeries(e.seriesId) === originalSeries(seriesId) && e.firstDay === firstDay,
        )
      : undefined);
  if (found) return { details: found, deleted: false };
  return asked === id ? { details: sheet.details, deleted: true } : sheet;
}
