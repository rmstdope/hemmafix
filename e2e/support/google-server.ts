// A stand-in for Google's token endpoint and Calendar API. The app is pointed at it with
// GOOGLE_API_ORIGIN: by playwright.config.ts for the tests, and by scripts/verify-app.mjs for a
// verification. It reads no settings, so either can start it.
import { createServer } from "node:http";
import { CALENDAR_SCOPE } from "../../src/lib/calendar";
import { addDays, HOME_TIME_ZONE, todayIso, zonedInstant } from "../../src/lib/dates";

export const FAMILY_CALENDAR = "family0123456789@group.calendar.google.com";

type Time = { date: string } | { dateTime: string };
export type GoogleEvent = {
  id: string;
  summary?: string;
  location?: string;
  description?: string;
  recurringEventId?: string;
  originalStartTime?: Time;
  creator?: { email?: string; displayName?: string };
  attendees?: { email?: string; displayName?: string; responseStatus?: string }[];
  start: Time;
  end: Time;
};

const offset = new Intl.DateTimeFormat("en-US", { timeZone: HOME_TIME_ZONE, timeZoneName: "longOffset" });
/** `time` (hh:mm) on the day `days` from today, in the home's time zone. */
function at(days: number, time: string) {
  const day = addDays(todayIso(), days);
  const zone = offset.formatToParts(new Date(`${day}T12:00:00Z`)).find((p) => p.type === "timeZoneName")!.value;
  return { dateTime: `${day}T${time}:00${zone.replace("GMT", "") || "+00:00"}` };
}

export type Series = {
  id: string;
  recurrence: string[];
  start: Time;
  end?: Time;
  creator?: GoogleEvent["creator"];
};
export type Write = {
  method: string;
  id: string;
  body: (Partial<GoogleEvent> & Partial<Series>) | null;
  sendUpdates: string | null;
};

/** A time as sent in a change, as Google then gives it: a clock time gets its offset. */
function given(time: Time & { timeZone?: string }): Time {
  // The other form of a time is sent as null, which clears it.
  const { date, dateTime } = time as { date?: string | null; dateTime?: string | null };
  if (date) return { date };
  if (/(Z|[+-]\d\d:\d\d)$/.test(dateTime!)) return { dateTime: dateTime! };
  return { dateTime: zonedInstant(dateTime!.slice(0, 10), dateTime!.slice(11)).toISOString() };
}

let made = 0;
export function timed(
  summary: string | undefined,
  days: number,
  from: string,
  to: string,
  location?: string,
  /** The day it ends, when that is not the day it starts. */
  endDays = days,
): GoogleEvent {
  return { id: `event-${++made}`, summary, location, start: at(days, from), end: at(endDays, to) };
}
/** An all-day event from `days` from today, `length` days long. */
export function allDay(summary: string, days: number, length = 1, location?: string): GoogleEvent {
  const today = todayIso();
  return {
    id: `event-${++made}`,
    summary,
    location,
    start: { date: addDays(today, days) },
    end: { date: addDays(today, days + length) },
  };
}

/** Starts the stand-in. Change its properties to change what Google holds or how it answers. */
export async function startGoogleOn({ port, host, events = [] }: { port: number; host?: string; events?: GoogleEvent[] }) {
  const google = {
    events,
    /** The repeating events that occurrences name with `recurringEventId`. */
    series: [] as Series[],
    /** Who Google records as the creator of a new event, when it holds none to copy from. */
    me: undefined as GoogleEvent["creator"],
    /** Asked for that creator when `me` is not set. */
    whoAmI: undefined as (() => Promise<GoogleEvent["creator"]>) | undefined,
    /** Every change and removal asked for, in order. */
    writes: [] as Write[],
    /** Answers every change and removal with a server error. */
    refusesWrites: false,
    /** The person has taken back the right to change, and only that: new tokens and writes say so. */
    changeWithdrawn: false,
    /** Holds every change and removal back until it resolves. */
    hold: undefined as Promise<void> | undefined,
    hasFamilyCalendar: true,
    /** Answers every request with a server error. */
    down: false,
    /** The person has withdrawn Hemmafix's access. */
    withdrawn: false,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
  const apply = (event: GoogleEvent, body: Partial<GoogleEvent>) => {
    const { start, end, ...rest } = body;
    Object.assign(event, rest);
    if (start) event.start = given(start);
    if (end) event.end = given(end);
  };
  const write = (method: string, id: string, body: Write["body"]) => {
    const mine = (e: GoogleEvent) => e.id === id || e.recurringEventId === id;
    if (method === "DELETE") {
      google.events = google.events.filter((e) => !mine(e));
      google.series = google.series.filter((e) => e.id !== id);
      return;
    }
    const series = google.series.find((e) => e.id === id);
    // A series' words reach its times; what a new rule does with them is Google's, not the stand-in's.
    if (series && body?.recurrence) series.recurrence = body.recurrence;
    const words = Object.fromEntries(
      Object.entries(body ?? {}).filter(([key]) => !["start", "end", "recurrence"].includes(key)),
    );
    for (const event of google.events.filter(mine)) apply(event, series ? words : body!);
    // An event given a rule becomes a series, whose times have ids of their own.
    const single = google.events.find((e) => e.id === id);
    if (!series && single && body?.recurrence?.length) {
      const { start, end, creator } = single;
      google.series.push({ id, recurrence: body.recurrence, start, end, creator });
      Object.assign(single, { id: `${id}_1`, recurringEventId: id, originalStartTime: start });
      delete (single as Partial<Series>).recurrence;
    }
  };
  const server = createServer(async (request, response) => {
    const { pathname, searchParams } = new URL(request.url!, "http://google");
    const answer = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    let sent = "";
    for await (const chunk of request) sent += chunk;
    if (google.down) return answer(503, {});
    if (pathname === "/token") {
      return google.withdrawn
        ? answer(400, { error: "invalid_grant" })
        : answer(200, {
            access_token: "e2e-access",
            expires_in: 3600,
            ...(google.changeWithdrawn && { scope: CALENDAR_SCOPE }),
          });
    }
    if (google.withdrawn) return answer(401, {});
    if (pathname === "/calendar/v3/users/me/calendarList") {
      const mine = { id: "someone@e2e.test" };
      return answer(200, { items: google.hasFamilyCalendar ? [mine, { id: FAMILY_CALENDAR }] : [mine] });
    }
    const events = `/calendar/v3/calendars/${encodeURIComponent(FAMILY_CALENDAR)}/events`;
    const method = request.method!;
    if (pathname === events && method === "GET") {
      // As Google does, only what reaches into the time asked about.
      const moment = (t: Time) => Date.parse("date" in t ? t.date : t.dateTime);
      const from = Date.parse(searchParams.get("timeMin")!);
      const to = Date.parse(searchParams.get("timeMax")!);
      return answer(200, { items: google.events.filter((e) => moment(e.end) >= from && moment(e.start) < to) });
    }
    if (pathname === events || pathname.startsWith(`${events}/`)) {
      const [id = "", listing] = pathname.slice(events.length + 1).split("/").map(decodeURIComponent);
      if (listing === "instances") {
        return answer(200, { items: google.events.filter((e) => e.recurringEventId === id) });
      }
      const one = [...google.events, ...google.series].find((e) => e.id === id);
      if (method === "GET") return one ? answer(200, one) : answer(404, {});
      await google.hold;
      if (google.refusesWrites) return answer(500, {});
      if (google.changeWithdrawn) return answer(403, { error: { errors: [{ reason: "insufficientPermissions" }] } });
      const body = sent ? (JSON.parse(sent) as Partial<GoogleEvent> & Partial<Series>) : null;
      google.writes.push({ method, id, body, sendUpdates: searchParams.get("sendUpdates") });
      if (method === "POST") {
        const made = `made-${google.writes.length}`;
        const { recurrence, ...event } = body as GoogleEvent & Partial<Series>;
        const start = given(event.start);
        // The app names no creator; one that is named is somebody else's event being put there.
        const creator = event.creator ?? google.me ?? (await google.whoAmI?.()) ?? google.events[0]?.creator;
        const stored = { ...event, creator, start, end: given(event.end) };
        if (recurrence?.length) {
          // A series' times have ids of their own.
          google.series.push({ id: made, recurrence, start, creator: stored.creator });
          google.events.push({ ...stored, id: `${made}_1`, recurringEventId: made, originalStartTime: start });
        } else google.events.push({ ...stored, id: made });
        return answer(200, { id: made });
      }
      if (!one) return answer(410, {});
      write(method, id, body);
      if (method === "DELETE") return response.writeHead(204).end();
      return answer(200, one);
    }
    return answer(404, {});
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(port, host, resolve));
  return google;
}
