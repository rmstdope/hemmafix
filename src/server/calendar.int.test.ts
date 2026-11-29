// Reading the family calendar: the grant kept on the person's Google account, and Google's answers.
// Google itself is stubbed at `fetch`.
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { account, household, membership, user } from "@/db/schema";
import { CALENDAR_CHANGE_SCOPE, CALENDAR_SCOPE } from "@/lib/calendar";

process.env.BETTER_AUTH_SECRET = "integration-secret-not-for-production-0123456789";
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.GOOGLE_CLIENT_ID = "client";
process.env.GOOGLE_CLIENT_SECRET = "secret";

const { calendarNeedsAccess, readCalendar } = await import("./calendar");

const FAMILY = "family0123@group.calendar.google.com";
const NOW = new Date("2026-11-28T11:00:00Z");
const HOME = "00000000-0000-4000-8000-000000000001";
const anna = { userId: "anna", role: "adult" as const, householdId: HOME };
const bo = { userId: "bo", role: "child" as const, householdId: HOME };
const AT = { now: NOW };

type Answer = { status?: number; body: unknown };
type Request = { url: URL; token: string | null; form: URLSearchParams | null };

/** The stub Google: each test changes the part it is about. */
let google: {
  token: (r: Request) => Answer;
  calendars: (r: Request) => Answer;
  events: (r: Request) => Answer;
  /** One event or series, asked for by its id. */
  event: (id: string) => Answer;
};
let requests: Request[];
const asked = (part: string) => requests.filter((r) => r.url.pathname.endsWith(part));
const details = (view: Awaited<ReturnType<typeof readCalendar>>) => {
  if (view.state !== "ok") throw new Error(view.state);
  return view.details;
};

const event = (summary: string) => ({
  id: summary,
  summary,
  start: { dateTime: "2026-11-28T15:00:00+01:00" },
  end: { dateTime: "2026-11-28T16:00:00+01:00" },
});
const titles = (view: Awaited<ReturnType<typeof readCalendar>>) =>
  view.state === "ok" ? view.days.flatMap((d) => d.events.map((e) => e.title)) : view.state;

let grants = 0;
/** Gives the person a grant of their own, as linking the calendar does. */
/** Everything Hemmafix asks for. */
const BOTH = `openid,${CALENDAR_SCOPE},${CALENDAR_CHANGE_SCOPE}`;
async function grant(userId: string, scope = BOTH) {
  const refreshToken = `refresh-${userId}-${++grants}`;
  await db.delete(account).where(eq(account.userId, userId));
  await db
    .insert(account)
    .values({ id: `account-${userId}`, accountId: `google-${userId}`, providerId: "google", userId, refreshToken, scope });
  return refreshToken;
}
const storedScope = async (userId: string) =>
  (await db.select({ scope: account.scope }).from(account).where(eq(account.userId, userId)))[0]?.scope;

beforeAll(async () => {
  await db.insert(user).values(
    ["anna", "bo", "granne"].map((id) => ({ id, name: `${id} Ek`, email: `${id}@example.com`, emailVerified: true })),
  );
  const [other] = await db.insert(household).values({ name: "Grannen" }).returning();
  await db.insert(household).values({ id: HOME, name: "Hemma" });
  await db.insert(membership).values([
    { householdId: HOME, userId: "anna", role: "adult" },
    { householdId: HOME, userId: "bo", role: "child" },
    { householdId: other!.id, userId: "granne", role: "adult" },
  ]);
});

beforeEach(async () => {
  await db.delete(account);
  requests = [];
  google = {
    token: (r) => ({ body: { access_token: `access:${r.form!.get("refresh_token")}`, expires_in: 3600, scope: `${CALENDAR_SCOPE} ${CALENDAR_CHANGE_SCOPE}` } }),
    calendars: () => ({ body: { items: [{ id: "anna@example.com" }, { id: FAMILY }] } }),
    events: () => ({ body: { items: [event("Kalas")] } }),
    event: () => ({ status: 404, body: {} }),
  };
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input);
    const request: Request = {
      url,
      token: new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? null,
      form: init?.body ? new URLSearchParams(String(init.body)) : null,
    };
    requests.push(request);
    const one = /\/events\/([^/]+)$/.exec(url.pathname)?.[1];
    const route = url.pathname.endsWith("/token") ? "token" : url.pathname.endsWith("/events") ? "events" : "calendars";
    const { status = 200, body } = one ? google.event(one) : google[route](request);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("without access", () => {
  it("asks for it, and never calls Google", async () => {
    expect(await readCalendar(anna, AT)).toEqual({ state: "needs-access" });
    expect(await calendarNeedsAccess(anna)).toBe(true);
    expect(requests).toEqual([]);
  });

  it("asks for it when the Google account was only used to log in", async () => {
    await grant("anna", "openid,email");
    expect(await readCalendar(anna, AT)).toEqual({ state: "needs-access" });
    expect(await calendarNeedsAccess(anna)).toBe(true);
  });

  it("is each person's own", async () => {
    await grant("anna");
    expect(await calendarNeedsAccess(anna)).toBe(false);
    expect(await readCalendar(bo, AT)).toEqual({ state: "needs-access" });
  });
});

describe("with reading access only", () => {
  const readOnly = `openid,${CALENDAR_SCOPE}`;

  it("still reads the calendar, and asks for the right to change", async () => {
    await grant("anna", readOnly);

    expect(await readCalendar(anna, AT)).toMatchObject({ state: "ok", mayChange: false });
    expect(await calendarNeedsAccess(anna)).toBe(true);
  });

  it("asks for nothing more once both are given", async () => {
    await grant("anna");

    expect(await readCalendar(anna, AT)).toMatchObject({ state: "ok", mayChange: true });
    expect(await calendarNeedsAccess(anna)).toBe(false);
  });

  it("says so also without a family calendar, and while Google is down", async () => {
    await grant("anna", readOnly);
    google.calendars = () => ({ body: { items: [] } });
    expect(await readCalendar(anna, AT)).toEqual({ state: "no-calendar", mayChange: false });
    google.calendars = () => ({ status: 500, body: {} });
    expect(await readCalendar(anna, AT)).toEqual({ state: "unreachable", mayChange: false });
  });

  it("notices that the right to change was withdrawn in Google, and keeps the reading", async () => {
    await grant("anna");
    google.token = () => ({ body: { access_token: "a", expires_in: 3600, scope: `openid ${CALENDAR_SCOPE}` } });

    expect(await calendarNeedsAccess(anna)).toBe(true);
    expect(await storedScope("anna")).toBe(readOnly);
    expect(await readCalendar(anna, AT)).toMatchObject({ state: "ok", mayChange: false });
  });
});

describe("reading", () => {
  it("lists the family calendar's events and no other calendar's, with the person's own token", async () => {
    const mine = await grant("bo");
    await grant("anna");

    expect(titles(await readCalendar(bo, AT))).toEqual(["Kalas"]);

    const [events] = asked("/events");
    expect(decodeURIComponent(events!.url.pathname)).toContain(FAMILY);
    expect(asked("/events")).toHaveLength(1);
    expect(events!.token).toBe(`access:${mine}`);
    expect(Object.fromEntries(events!.url.searchParams)).toMatchObject({ singleEvents: "true" });
    expect(Date.parse(events!.url.searchParams.get("timeMin")!)).toBeLessThan(Date.parse("2026-11-27T23:00:00Z"));
    expect(Date.parse(events!.url.searchParams.get("timeMax")!)).toBeGreaterThanOrEqual(Date.parse("2026-12-12T23:00:00Z"));
    expect(asked("/token")[0]!.form!.get("client_id")).toBe("client");
  });

  it("finds a hidden family calendar, on a later page too", async () => {
    await grant("anna");
    google.calendars = (r) =>
      r.url.searchParams.get("pageToken") === "2"
        ? { body: { items: [{ id: FAMILY }] } }
        : { body: { items: [{ id: "anna@example.com" }], nextPageToken: "2" } };

    expect(titles(await readCalendar(anna, AT))).toEqual(["Kalas"]);
    expect(asked("/calendarList")[0]!.url.searchParams.get("showHidden")).toBe("true");
  });

  it("reads every page of events, and skips cancelled ones", async () => {
    await grant("anna");
    google.events = (r) =>
      r.url.searchParams.get("pageToken") === "2"
        ? { body: { items: [event("Andra")] } }
        : { body: { items: [event("Första"), { id: "borta", status: "cancelled" }], nextPageToken: "2" } };

    expect(titles(await readCalendar(anna, AT))).toEqual(["Andra", "Första"]);
  });

  it("says so when the account has no family calendar", async () => {
    await grant("anna");
    google.calendars = () => ({ body: { items: [{ id: "anna@example.com" }] } });

    expect(await readCalendar(anna, AT)).toEqual({ state: "no-calendar", mayChange: true });
    expect(await calendarNeedsAccess(anna)).toBe(false);
  });
});

describe("when Google cannot be read", () => {
  const unreachable = async () => {
    expect(await readCalendar(anna, AT)).toEqual({ state: "unreachable", mayChange: true });
    expect(await storedScope("anna")).toContain(CALENDAR_SCOPE);
  };

  it("keeps the access over a network failure", async () => {
    await grant("anna");
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    await unreachable();
    expect(await calendarNeedsAccess(anna)).toBe(false);
  });

  it.each([
    ["the token endpoint is down", "token", { status: 503, body: {} }],
    ["the app's credentials are refused", "token", { status: 401, body: { error: "invalid_client" } }],
    ["the calendar API fails", "events", { status: 500, body: {} }],
    ["the calendar API is not enabled", "calendars", { status: 403, body: { error: { errors: [{ reason: "accessNotConfigured" }] } } }],
    ["the answer makes no sense", "events", { body: { items: "?" } }],
  ] as const)("keeps the access when %s", async (_, part, answer) => {
    await grant("anna");
    google[part] = () => answer;
    await unreachable();
  });
});

describe("when the access is withdrawn in Google", () => {
  const withdrawn = async () => {
    expect(await readCalendar(anna, AT)).toEqual({ state: "needs-access" });
    expect(await storedScope("anna")).toBe("openid");
    expect(await calendarNeedsAccess(anna)).toBe(true);
  };

  it("asks again once the refresh token is refused", async () => {
    await grant("anna");
    google.token = () => ({ status: 400, body: { error: "invalid_grant" } });
    await withdrawn();
  });

  it("asks again when a new token comes without the calendar", async () => {
    await grant("anna");
    google.token = () => ({ body: { access_token: "a", expires_in: 3600, scope: "openid" } });
    await withdrawn();
  });

  it.each([
    { error: { errors: [{ reason: "insufficientPermissions" }] } },
    { error: { details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }] } },
  ])("asks again when the calendar refuses the token's scope", async (body) => {
    await grant("anna");
    google.calendars = () => ({ status: 403, body });
    await withdrawn();
  });

  it("notices it from the access check alone", async () => {
    await grant("anna");
    google.token = () => ({ status: 400, body: { error: "invalid_grant" } });
    expect(await calendarNeedsAccess(anna)).toBe(true);
    expect(await storedScope("anna")).toBe("openid");
  });

  it("does not undo an access given while the old one was being refused", async () => {
    await grant("anna");
    let renewed = false;
    google.token = () => ({ status: 400, body: { error: "invalid_grant" } });
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
      if (!renewed) {
        renewed = true;
        await grant("anna");
      }
      return answer(input, init);
    });

    await readCalendar(anna, AT);

    expect(await storedScope("anna")).toContain(CALENDAR_SCOPE);
  });
});

describe("access tokens", () => {
  it("are reused for five minutes and then asked for again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    await grant("anna");

    await readCalendar(anna, AT);
    vi.setSystemTime(new Date(NOW.getTime() + 4 * 60_000));
    await readCalendar(anna, AT);
    expect(asked("/token")).toHaveLength(1);

    vi.setSystemTime(new Date(NOW.getTime() + 6 * 60_000));
    await readCalendar(anna, AT);
    expect(asked("/token")).toHaveLength(2);
  });

  it("are asked for again after a new grant", async () => {
    await grant("anna");
    await readCalendar(anna, AT);
    const second = await grant("anna");
    await readCalendar(anna, AT);
    expect(asked("/events").at(-1)!.token).toBe(`access:${second}`);
  });

  it("are renewed once when Google no longer takes one", async () => {
    await grant("anna");
    let refused = 0;
    google.events = () => (refused++ === 0 ? { status: 401, body: {} } : { body: { items: [event("Kalas")] } });

    expect(titles(await readCalendar(anna, AT))).toEqual(["Kalas"]);
    expect(asked("/token")).toHaveLength(2);
  });

  it("are not renewed for ever", async () => {
    await grant("anna");
    google.events = () => ({ status: 401, body: {} });

    expect(await readCalendar(anna, AT)).toEqual({ state: "unreachable", mayChange: true });
    expect(asked("/events")).toHaveLength(2);
  });
});

describe("what an event's sheet shows", () => {
  const invited = {
    ...event("Simskola"),
    description: "Ta med<br>handduk",
    location: "Badet, Gatan 1",
    creator: { email: "anna@example.com", displayName: "Annie" },
    attendees: [
      { email: "bo@example.com", responseStatus: "accepted" },
      { email: "granne@example.com", displayName: "Grannen G", responseStatus: "tentative" },
      { email: FAMILY, organizer: true, responseStatus: "accepted" },
      { email: "rum@resource.calendar.google.com", resource: true },
    ],
  };

  it("comes with the list, with the home's own members named as at home and no one else's", async () => {
    await grant("bo");
    google.events = () => ({ body: { items: [invited] } });

    expect(details(await readCalendar(bo, AT)).Simskola).toMatchObject({
      title: "Simskola",
      place: { name: "Badet", rest: "Gatan 1" },
      notes: [{ text: "Ta med\nhandduk", href: null }],
      creator: "anna",
      guests: [
        { name: "bo", answer: "Kommer" },
        { name: "Grannen G", answer: "Kanske" },
      ],
      repeats: null,
    });
  });

  it("leaves out the family calendar's own entry, which Google marks as itself in whatever form", async () => {
    await grant("bo");
    google.events = () => ({
      body: {
        items: [
          {
            ...event("Diska köksfläktfilter"),
            creator: { email: FAMILY, displayName: "Familjen Kurelid", self: true },
            attendees: [
              { email: FAMILY.toUpperCase(), displayName: "Familjen Kurelid", self: true, responseStatus: "declined" },
            ],
          },
        ],
      },
    });

    expect(details(await readCalendar(bo, AT))["Diska köksfläktfilter"]).toMatchObject({ guests: [] });
  });

  const occurrence = (id: string, series: string) => ({ ...event(id), recurringEventId: series });
  const series = (rule: string) => ({
    body: { id: "serie", recurrence: [rule], start: { dateTime: "2026-11-07T15:00:00+01:00" } },
  });
  const repeats = async (eventId?: string) =>
    Object.values(details(await readCalendar(anna, { ...AT, eventId }))).map((e) => e.repeats);
  /** Each test has a series of its own, since a rule is kept once read. */
  const twice = (id: string) => ({ body: { items: [occurrence(`${id}_1`, id), occurrence(`${id}_2`, id)] } });

  it("says how a series repeats, asking for its rule once and keeping it five minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    await grant("anna");
    google.events = () => twice("veckan");
    let rule = "RRULE:FREQ=WEEKLY;BYDAY=SA";
    google.event = () => series(rule);

    expect(await repeats()).toEqual(["Varje lördag", "Varje lördag"]);
    rule = "RRULE:FREQ=DAILY";
    expect(await repeats()).toEqual(["Varje lördag", "Varje lördag"]);
    expect(asked("/events/veckan")).toHaveLength(1);

    vi.setSystemTime(new Date(NOW.getTime() + 6 * 60_000));
    expect(await repeats()).toEqual(["Varje dag", "Varje dag"]);
  });

  it("reads the open event's rule afresh every time", async () => {
    await grant("anna");
    google.events = () => twice("oppen");
    let rule = "RRULE:FREQ=WEEKLY;BYDAY=SA";
    google.event = () => series(rule);
    await readCalendar(anna, AT);
    rule = "RRULE:FREQ=DAILY";

    expect(await repeats("oppen_2")).toEqual(["Varje dag", "Varje dag"]);
    expect(await repeats()).toEqual(["Varje dag", "Varje dag"]);
  });

  it.each([
    ["is gone", { status: 404, body: {} }],
    ["cannot be read", { status: 500, body: {} }],
    ["makes no sense", { status: 200, body: { recurrence: "?" } }],
  ])("only says that it repeats when the series %s", async (_, answer) => {
    await grant("anna");
    google.events = () => twice(`trasig${answer.status}`);
    google.event = () => answer;

    expect(await repeats()).toEqual(["Återkommande", "Återkommande"]);
  });

  it("waits a minute before asking again for a series it could not read", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    await grant("anna");
    google.events = () => twice("seg");
    google.event = () => ({ status: 500, body: {} });
    await readCalendar(anna, AT);
    google.event = () => series("RRULE:FREQ=DAILY");

    expect(await repeats()).toEqual(["Återkommande", "Återkommande"]);
    expect(asked("/events/seg")).toHaveLength(1);
    vi.setSystemTime(new Date(NOW.getTime() + 61_000));
    expect(await repeats()).toEqual(["Varje dag", "Varje dag"]);
  });

  it("asks for access again when the series is refused for lack of it", async () => {
    await grant("anna");
    google.events = () => twice("nekad");
    google.event = () => ({ status: 403, body: { error: { errors: [{ reason: "insufficientPermissions" }] } } });

    expect(await readCalendar(anna, AT)).toEqual({ state: "needs-access" });
  });

  it("finds the open event when the coming days no longer hold it, without listing it", async () => {
    await grant("anna");
    google.event = (id) => ({
      body: { ...event(id), start: { date: "2027-03-01" }, end: { date: "2027-03-02" }, status: "confirmed" },
    });

    const view = await readCalendar(anna, { ...AT, eventId: "Flyttad" });

    expect(titles(view)).toEqual(["Kalas"]);
    expect(details(view).Flyttad).toMatchObject({ title: "Flyttad", when: ["måndag 1 mars 2027", "Heldag"] });
    expect(decodeURIComponent(asked("/events/Flyttad")[0]!.url.pathname)).toContain(FAMILY);
  });

  it("does not ask for an open event that the list holds", async () => {
    await grant("anna");
    await readCalendar(anna, { ...AT, eventId: "Kalas" });
    expect(asked("/events/Kalas")).toEqual([]);
  });

  it.each([
    ["not found", { status: 404, body: {} }],
    ["gone", { status: 410, body: {} }],
    ["cancelled", { body: { ...event("Borta"), status: "cancelled" } }],
  ])("leaves out a deleted open event that Google calls %s", async (_, answer) => {
    await grant("anna");
    google.event = () => answer;

    expect(Object.keys(details(await readCalendar(anna, { ...AT, eventId: "Borta" })))).toEqual(["Kalas"]);
  });

  it("is unreachable when the open event cannot be looked up", async () => {
    await grant("anna");
    google.event = () => ({ status: 500, body: {} });

    expect(await readCalendar(anna, { ...AT, eventId: "Borta" })).toEqual({ state: "unreachable", mayChange: true });
  });
});
