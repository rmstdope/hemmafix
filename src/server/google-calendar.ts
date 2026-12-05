// The calls to Google that reading and changing the family calendar take. No database: the grant is
// calendar.ts's. Every answer is checked before it is used.
import "server-only";
import { z } from "zod";
import { hasCalendarScope, isFamilyCalendarId, type CalendarEvent, type CalendarRule } from "@/lib/calendar";
import { ORIGIN_PROPERTY, type EventBody, type StoredEvent } from "@/lib/event-writes";

/** Google no longer lets this grant read the calendar; the person has to give access again. */
export class AccessWithdrawn extends Error {}
/** Google did not take the access token; a new one may do. */
export class AccessExpired extends Error {}
/** Google holds no such thing (any more). */
export class NotFound extends Error {}
/** Google lets this grant read, but no longer change. */
export class ChangeRefused extends Error {}

const TIMEOUT_MS = 10_000;
/** More pages than any family fills in two weeks; it stops a Google that never says "last page". */
const MAX_PAGES = 20;

// `GOOGLE_API_ORIGIN` is for the stand-in for Google of the end-to-end tests and of a verification
// (scripts/verify-app.mjs); it is unset everywhere else.
const tokenUrl = () => {
  const origin = process.env.GOOGLE_API_ORIGIN;
  return origin ? `${origin}/token` : "https://oauth2.googleapis.com/token";
};
const calendarUrl = () => `${process.env.GOOGLE_API_ORIGIN || "https://www.googleapis.com"}/calendar/v3`;

const request = (url: string, init: RequestInit) =>
  fetch(url, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });

const tokenAnswer = z.object({ access_token: z.string().min(1), expires_in: z.number(), scope: z.string().optional() });

export async function refreshAccess(
  refreshToken: string,
): Promise<{ accessToken: string; expiresIn: number; scope: string | undefined }> {
  const response = await request(tokenUrl(), {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    }),
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    // The one refusal that is about this person's grant; the others are about the app or Google.
    const refused = z.object({ error: z.literal("invalid_grant") }).safeParse(body).success;
    if (refused) throw new AccessWithdrawn("Google refused the refresh token");
    throw new Error(`Google's token endpoint answered ${response.status}`);
  }
  const answer = tokenAnswer.parse(await response.json());
  if (answer.scope !== undefined && !hasCalendarScope(answer.scope)) {
    throw new AccessWithdrawn("The new token does not cover the calendar");
  }
  return { accessToken: answer.access_token, expiresIn: answer.expires_in, scope: answer.scope };
}

const SCOPE_REFUSALS = new Set(["insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"]);
const reasons = z.array(z.object({ reason: z.string().optional() })).optional();
const errorAnswer = z.object({ error: z.object({ errors: reasons, details: reasons }) });

/** The error a refused or failed answer stands for; `scope` is thrown when the grant lacks the right. */
async function refusal(response: Response, scope: new (message: string) => Error): Promise<Error> {
  if (response.status === 401) return new AccessExpired("Google did not take the access token");
  if (response.status === 403) {
    const body = errorAnswer.safeParse(await response.json().catch(() => null));
    const given = body.success ? [...(body.data.error.errors ?? []), ...(body.data.error.details ?? [])] : [];
    if (given.some((e) => e.reason && SCOPE_REFUSALS.has(e.reason))) {
      return new scope("The token does not cover the calendar");
    }
  }
  const Failure = response.status === 404 || response.status === 410 ? NotFound : Error;
  return new Failure(`Google Calendar answered ${response.status}`);
}

async function get(accessToken: string, path: string, query: Record<string, string>): Promise<unknown> {
  const response = await request(`${calendarUrl()}${path}?${new URLSearchParams(query)}`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (response.ok) return response.json();
  throw await refusal(response, AccessWithdrawn);
}

/** A write. Google mails the guests about it, and keeps the call and the files an event carries. */
async function send(accessToken: string, method: "POST" | "PATCH" | "DELETE", path: string, body?: EventBody) {
  const query = new URLSearchParams({ sendUpdates: "all", conferenceDataVersion: "1", supportsAttachments: "true" });
  const response = await request(`${calendarUrl()}${path}?${query}`, {
    method,
    headers: { authorization: `Bearer ${accessToken}`, ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  if (response.ok) return response;
  throw await refusal(response, ChangeRefused);
}

async function pages<T>(
  accessToken: string,
  path: string,
  query: Record<string, string>,
  item: z.ZodType<T>,
): Promise<T[]> {
  const page = z.object({ items: z.array(item).default([]), nextPageToken: z.string().optional() });
  const all: T[] = [];
  let pageToken: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const answer = page.parse(await get(accessToken, path, pageToken ? { ...query, pageToken } : query));
    all.push(...answer.items);
    pageToken = answer.nextPageToken;
    if (!pageToken) return all;
  }
  throw new Error(`Google Calendar gave more than ${MAX_PAGES} pages`);
}

/** The id of the calendar the person's Google family group shares, or null when they have none. */
export async function findFamilyCalendar(accessToken: string): Promise<string | null> {
  const calendars = await pages(
    accessToken,
    "/users/me/calendarList",
    // The family calendar counts also when the person has hidden it in Google.
    { maxResults: "250", showHidden: "true" },
    z.object({ id: z.string() }),
  );
  return calendars.find((c) => isFamilyCalendarId(c.id))?.id ?? null;
}

const eventTime = z.union([
  z.object({ dateTime: z.iso.datetime({ offset: true }) }),
  z.object({ date: z.iso.date() }),
]);
const eventAnswer = z.object({
  id: z.string(),
  status: z.string().optional(),
  summary: z.string().optional(),
  location: z.string().optional(),
  // A cancelled event may come without its times.
  start: eventTime.optional(),
  end: eventTime.optional(),
  description: z.string().optional(),
  recurringEventId: z.string().optional(),
  extendedProperties: z.object({ private: z.record(z.string(), z.string()).optional() }).optional(),
  creator: z.object({ email: z.string().optional(), displayName: z.string().optional() }).optional(),
  attendees: z
    .array(
      z.object({
        email: z.string().optional(),
        displayName: z.string().optional(),
        resource: z.boolean().optional(),
        self: z.boolean().optional(),
        responseStatus: z.string().optional(),
      }),
    )
    .optional(),
});

/** The event as the app knows it, or null for one that is cancelled. */
function known(answer: z.infer<typeof eventAnswer>): CalendarEvent | null {
  const { id, status, summary, location, start, end, description, recurringEventId, creator, attendees } = answer;
  if (status === "cancelled" || !start || !end) return null;
  return {
    id,
    title: summary ?? null,
    location: location ?? null,
    start,
    end,
    description: description ?? null,
    seriesId: recurringEventId ?? null,
    originSeriesId: answer.extendedProperties?.private?.[ORIGIN_PROPERTY] ?? null,
    creator: creator ? { email: creator.email ?? null, name: creator.displayName ?? null } : null,
    guests: (attendees ?? []).map((a) => ({
      email: a.email ?? null,
      name: a.displayName ?? null,
      answer: a.responseStatus ?? null,
      resource: a.resource ?? false,
      self: a.self ?? false,
    })),
  };
}

const eventsPath = (calendarId: string) => `/calendars/${encodeURIComponent(calendarId)}/events`;

async function getOne<T>(accessToken: string, calendarId: string, id: string, shape: z.ZodType<T>): Promise<T | null> {
  try {
    return shape.parse(await get(accessToken, `${eventsPath(calendarId)}/${encodeURIComponent(id)}`, {}));
  } catch (error) {
    if (error instanceof NotFound) return null;
    throw error;
  }
}

/** One event by its id, or null when it is deleted. */
export async function getEvent(accessToken: string, calendarId: string, id: string): Promise<CalendarEvent | null> {
  const answer = await getOne(accessToken, calendarId, id, eventAnswer);
  return answer && known(answer);
}

const seriesAnswer = z.object({ recurrence: z.array(z.string()), start: eventTime });

/** How a repeating event repeats, or null when Google holds no such series. */
export async function getRule(accessToken: string, calendarId: string, seriesId: string): Promise<CalendarRule | null> {
  const answer = await getOne(accessToken, calendarId, seriesId, seriesAnswer);
  return answer && { lines: answer.recurrence, start: answer.start };
}

/** The calendar's events between `from` and `to`, each repetition on its own. */
export async function listEvents(
  accessToken: string,
  calendarId: string,
  from: string,
  to: string,
): Promise<CalendarEvent[]> {
  const events = await pages(
    accessToken,
    eventsPath(calendarId),
    { singleEvents: "true", orderBy: "startTime", maxResults: "2500", timeMin: from, timeMax: to },
    eventAnswer,
  );
  return events.flatMap((answer) => known(answer) ?? []);
}

const storedTime = z.union([
  z.object({ dateTime: z.iso.datetime({ offset: true }), timeZone: z.string().optional() }),
  z.object({ date: z.iso.date() }),
]);
const storedAnswer = z.looseObject({
  id: z.string(),
  status: z.string().optional(),
  start: storedTime.optional(),
  end: storedTime.optional(),
  originalStartTime: storedTime.optional(),
  recurringEventId: z.string().optional(),
  recurrence: z.array(z.string()).optional(),
  creator: z.object({ email: z.string().optional() }).optional(),
  organizer: z.object({ email: z.string().optional() }).optional(),
  extendedProperties: z.object({ private: z.record(z.string(), z.string()).optional() }).optional(),
});

/** What a new series takes along from the event it is cut from. */
const COPIED = [
  "summary",
  "description",
  "location",
  "attendees",
  "reminders",
  "colorId",
  "transparency",
  "visibility",
  "guestsCanModify",
  "guestsCanInviteOthers",
  "guestsCanSeeOtherGuests",
  "conferenceData",
  "attachments",
  "source",
  "extendedProperties",
];

export type FoundEvent = StoredEvent & {
  creator: { email: string | null; name: null } | null;
  /** The calendar that organizes it. */
  organizer: string | null;
};

/** An event or a series with everything a write is planned from, or null when it is deleted. */
export async function getStored(accessToken: string, calendarId: string, id: string): Promise<FoundEvent | null> {
  const answer = await getOne(accessToken, calendarId, id, storedAnswer);
  if (!answer || answer.status === "cancelled" || !answer.start || !answer.end) return null;
  return {
    id: answer.id,
    seriesId: answer.recurringEventId ?? null,
    originalStart: answer.originalStartTime ?? null,
    start: answer.start,
    end: answer.end,
    recurrence: answer.recurrence ?? [],
    originSeriesId: answer.extendedProperties?.private?.[ORIGIN_PROPERTY] ?? null,
    copy: Object.fromEntries(COPIED.flatMap((field) => (field in answer ? [[field, answer[field]]] : []))),
    creator: answer.creator ? { email: answer.creator.email ?? null, name: null } : null,
    organizer: answer.organizer?.email ?? null,
  };
}

const instanceAnswer = z.object({ id: z.string(), start: eventTime.optional(), originalStartTime: eventTime.optional() });

const instancesPath = (calendarId: string, seriesId: string) =>
  `${eventsPath(calendarId)}/${encodeURIComponent(seriesId)}/instances`;

/** All of a counted series' times, the removed ones too. */
export function allInstances(accessToken: string, calendarId: string, seriesId: string) {
  const query = { maxResults: "2500", showDeleted: "true" };
  return pages(accessToken, instancesPath(calendarId, seriesId), query, instanceAnswer);
}

/** The first few of a series' times from `from`; a series without end has too many to ask for all. */
export async function instancesFrom(accessToken: string, calendarId: string, seriesId: string, from: string) {
  const query = { maxResults: "10", timeMin: from };
  const page = z.object({ items: z.array(instanceAnswer).default([]) });
  return page.parse(await get(accessToken, instancesPath(calendarId, seriesId), query)).items;
}

const eventPath = (calendarId: string, id: string) => `${eventsPath(calendarId)}/${encodeURIComponent(id)}`;

export async function patchEvent(accessToken: string, calendarId: string, id: string, body: EventBody) {
  await send(accessToken, "PATCH", eventPath(calendarId, id), body);
}

export async function deleteEvent(accessToken: string, calendarId: string, id: string) {
  await send(accessToken, "DELETE", eventPath(calendarId, id));
}

/** Makes the event, and gives its id. */
export async function insertEvent(accessToken: string, calendarId: string, body: EventBody): Promise<string> {
  const response = await send(accessToken, "POST", eventsPath(calendarId), body);
  return z.object({ id: z.string() }).parse(await response.json()).id;
}
