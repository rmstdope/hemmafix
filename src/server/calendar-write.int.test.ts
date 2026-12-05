// Changing and removing the family calendar's events with the creator's own access. Google is
// stubbed at `fetch`: what it holds is read from `held`, and every write is recorded.
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { account, household, membership, user } from "@/db/schema";
import { CALENDAR_CHANGE_SCOPE, CALENDAR_SCOPE } from "@/lib/calendar";

process.env.BETTER_AUTH_SECRET = "integration-secret-not-for-production-0123456789";
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.GOOGLE_CLIENT_ID = "client";
process.env.GOOGLE_CLIENT_SECRET = "secret";

const { addCalendarEvent, changeCalendarEvent, removeCalendarEvent } = await import("./calendar-write");

const FAMILY = "family0123@group.calendar.google.com";
const HOME = "00000000-0000-4000-8000-000000000001";
const anna = { userId: "anna", role: "adult" as const, householdId: HOME };
const bo = { userId: "bo", role: "child" as const, householdId: HOME };
const BOTH = `openid,${CALENDAR_SCOPE},${CALENDAR_CHANGE_SCOPE}`;

type Held = Record<string, unknown> & { id: string };
type Write = { method: string; calendar: string; id: string | null; body: Record<string, unknown> | null; query: URLSearchParams };

let held: Map<string, Held>;
let instances: Held[];
let writes: Write[];
/** Answers a request instead of the stub, when it gives anything. */
let fail: (method: string, url: URL) => { status: number; body?: unknown } | "offline" | undefined;
let tokenScope: string;

const at = (day: string, time: string) => ({ dateTime: `${day}T${time}:00+01:00`, timeZone: "Europe/Stockholm" });
const single = (id: string, creator = "anna@example.com"): Held => ({
  id,
  status: "confirmed",
  summary: "Simskola",
  start: at("2026-12-06", "10:00"),
  end: at("2026-12-06", "11:00"),
  creator: { email: creator },
  organizer: { email: FAMILY },
});
const series = (id: string): Held => ({
  ...single(id),
  start: at("2026-11-29", "10:00"),
  end: at("2026-11-29", "11:00"),
  recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU"],
});
const occurrence = (seriesId: string, day: string): Held => ({
  ...single(`${seriesId}_${day.replaceAll("-", "")}T090000Z`),
  recurringEventId: seriesId,
  originalStartTime: at(day, "10:00"),
  start: at(day, "10:00"),
  end: at(day, "11:00"),
});

async function grant(userId: string, scope = BOTH) {
  await db.delete(account).where(eq(account.userId, userId));
  await db.insert(account).values({
    id: `account-${userId}`,
    accountId: `google-${userId}`,
    providerId: "google",
    userId,
    refreshToken: `refresh-${userId}-${Math.random()}`,
    scope,
  });
}
const storedScope = async () =>
  (await db.select({ scope: account.scope }).from(account).where(eq(account.userId, "anna")))[0]?.scope;

beforeAll(async () => {
  await db.insert(user).values(
    ["anna", "bo"].map((id) => ({ id, name: `${id} Ek`, email: `${id}@example.com`, emailVerified: true })),
  );
  await db.insert(household).values({ id: HOME, name: "Hemma" });
  await db.insert(membership).values([
    { householdId: HOME, userId: "anna", role: "adult" },
    { householdId: HOME, userId: "bo", role: "child" },
  ]);
});

beforeEach(async () => {
  await db.delete(account);
  await grant("anna");
  held = new Map([single("one"), series("s"), occurrence("s", "2026-12-06")].map((e) => [e.id, e]));
  instances = [];
  writes = [];
  fail = () => undefined;
  tokenScope = `${CALENDAR_SCOPE} ${CALENDAR_CHANGE_SCOPE}`;
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input);
    const method = init?.method ?? "GET";
    const reply = (status: number, body?: unknown) =>
      new Response(status === 204 ? null : JSON.stringify(body ?? {}), { status });
    const failure = fail(method, url);
    if (failure === "offline") throw new TypeError("fetch failed");
    if (failure) return reply(failure.status, failure.body);
    if (url.pathname.endsWith("/token")) return reply(200, { access_token: "a", expires_in: 3600, scope: tokenScope });
    if (url.pathname.endsWith("/calendarList")) return reply(200, { items: [{ id: FAMILY }] });
    const found = /\/calendars\/([^/]+)\/events(?:\/([^/]+))?(\/instances)?$/.exec(url.pathname)!;
    const [, calendar, rawId, listing] = found;
    const id = rawId ? decodeURIComponent(rawId) : null;
    if (method === "GET") {
      if (listing) return reply(200, { items: instances.filter((e) => e.recurringEventId === id) });
      if (!id) return reply(200, { items: [...held.values()].filter((e) => !e.recurrence) });
      return held.has(id) ? reply(200, held.get(id)) : reply(404);
    }
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    writes.push({ method, calendar: decodeURIComponent(calendar!), id, body, query: url.searchParams });
    if (method === "DELETE") {
      held.delete(id!);
      return reply(204);
    }
    if (method === "POST") {
      // Google gives a clock time back with its offset.
      const given = (time: unknown) => {
        const { dateTime } = time as { dateTime: string };
        return { dateTime: dateTime.endsWith("Z") || dateTime.includes("+") ? dateTime : `${dateTime}+01:00` };
      };
      held.set("fresh", { ...body, id: "fresh", start: given(body!.start), end: given(body!.end) });
      return reply(200, { id: "fresh" });
    }
    held.set(id!, { ...held.get(id!)!, ...body });
    return reply(200, held.get(id!));
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const rename = (eventId: string, scope?: "this" | "following" | "all") => ({
  eventId,
  scope,
  changes: { title: "Innebandy" },
});

describe("changing one's own event", () => {
  it("writes the change to Google, mailing the guests, and answers with the calendar as it now is", async () => {
    const done = await changeCalendarEvent(anna, rename("one"));

    expect(writes).toMatchObject([{ method: "PATCH", calendar: FAMILY, id: "one", body: { summary: "Innebandy" } }]);
    expect(writes[0]!.query.get("sendUpdates")).toBe("all");
    expect(done).toMatchObject({ result: "saved", eventId: "one", view: { state: "ok" } });
    if (done.result !== "saved" || done.view.state !== "ok") throw new Error(done.result);
    expect(done.view.details.one!.title).toBe("Innebandy");
  });

  it("is a child's to do too", async () => {
    await grant("bo");
    held.set("boet", single("boet", "Bo@Example.com"));

    expect((await changeCalendarEvent(bo, rename("boet"))).result).toBe("saved");
  });

  it("writes to the calendar that organizes the event, when that is not the family's", async () => {
    held.set("mine", { ...single("mine"), organizer: { email: "anna@example.com" } });

    await changeCalendarEvent(anna, rename("mine"));

    expect(writes[0]!.calendar).toBe("anna@example.com");
  });
});

describe("someone else's event", () => {
  it.each([
    ["changed", () => changeCalendarEvent(anna, rename("hers"))],
    ["removed", () => removeCalendarEvent(anna, { eventId: "hers" })],
  ])("is never %s", async (_, act) => {
    held.set("hers", single("hers", "bo@example.com"));

    expect(await act()).toEqual({ result: "failed" });
    expect(writes).toEqual([]);
  });

  it("is also one whose series someone else created", async () => {
    held.set("s", { ...series("s"), creator: { email: "bo@example.com" } });

    expect(await changeCalendarEvent(anna, rename("s_20261206T090000Z", "all"))).toEqual({ result: "failed" });
    expect(writes).toEqual([]);
  });
});

describe("what may be sent", () => {
  const when = { allDay: false, startDate: "2026-12-06", startTime: "10:00", endDate: "2026-12-06", endTime: "09:00" };

  it.each([
    ["an end before the start", { eventId: "one", changes: { when } }],
    ["an id that is a path", { eventId: "a/../b", changes: {} }],
    ["a rule made in Google", { eventId: "one", changes: { repeat: { kind: "google" } } }],
    ["an unknown scope", { eventId: "one", scope: "mine", changes: {} }],
  ])("refuses %s", async (_, input) => {
    await expect(changeCalendarEvent(anna, input)).rejects.toThrow();
    expect(writes).toEqual([]);
  });

  it("fails for a repeating event with no word about which times", async () => {
    expect(await changeCalendarEvent(anna, rename("s_20261206T090000Z"))).toEqual({ result: "failed" });
    expect(writes).toEqual([]);
  });
});

describe("without the right to change", () => {
  const nothingWritten = async (result: Promise<unknown>) => {
    expect(await result).toEqual({ result: "needs-permission" });
    expect(writes).toEqual([]);
  };

  it("asks for it when only reading was given, or nothing", async () => {
    await grant("anna", `openid,${CALENDAR_SCOPE}`);
    await nothingWritten(changeCalendarEvent(anna, rename("one")));
    await db.delete(account);
    await nothingWritten(removeCalendarEvent(anna, { eventId: "one" }));
  });

  it("asks again when it was withdrawn in Google", async () => {
    tokenScope = CALENDAR_SCOPE;
    await nothingWritten(changeCalendarEvent(anna, rename("one")));
    expect(await storedScope()).toBe(`openid,${CALENDAR_SCOPE}`);
  });

  it("asks again when the whole access was withdrawn", async () => {
    fail = (_, url) => (url.pathname.endsWith("/token") ? { status: 400, body: { error: "invalid_grant" } } : undefined);
    await nothingWritten(changeCalendarEvent(anna, rename("one")));
    expect(await storedScope()).toBe("openid");
  });

  it("asks again when the write is refused for lack of it, keeping the reading", async () => {
    fail = (method) =>
      method === "PATCH"
        ? { status: 403, body: { error: { errors: [{ reason: "insufficientPermissions" }] } } }
        : undefined;
    await nothingWritten(changeCalendarEvent(anna, rename("one")));
    expect(await storedScope()).toBe(`openid,${CALENDAR_SCOPE}`);
  });
});

describe("when it cannot be done", () => {
  it.each<[string, typeof fail]>([
    ["Google cannot be reached", () => "offline"],
    ["Google answers with an error", (method) => (method === "PATCH" ? { status: 500 } : undefined)],
    ["Google refuses the write for another reason", (method) => (method === "PATCH" ? { status: 403 } : undefined)],
    ["the organizer's calendar does not take it", (method) => (method === "PATCH" ? { status: 404 } : undefined)],
  ])("says so when %s, keeping the access", async (_, failure) => {
    fail = failure;
    expect(await changeCalendarEvent(anna, rename("one"))).toEqual({ result: "failed" });
    expect(await storedScope()).toBe(BOTH);
  });

  it.each([
    ["is not there", () => held.delete("one")],
    ["is cancelled", () => held.set("one", { id: "one", status: "cancelled" })],
  ])("says that the event is gone when it %s", async (_, remove) => {
    remove();
    expect(await changeCalendarEvent(anna, rename("one"))).toEqual({ result: "gone" });
    expect(writes).toEqual([]);
  });

  it("says that it is gone when it goes between the reading and the writing", async () => {
    fail = (method) => {
      if (method !== "PATCH") return undefined;
      held.delete("one");
      return { status: 410 };
    };
    expect(await changeCalendarEvent(anna, rename("one"))).toEqual({ result: "gone" });
  });
});

describe("removing one's own event", () => {
  it("deletes it in Google, mailing the guests, and answers with the calendar without it", async () => {
    const done = await removeCalendarEvent(anna, { eventId: "one" });

    expect(writes).toMatchObject([{ method: "DELETE", calendar: FAMILY, id: "one" }]);
    expect(writes[0]!.query.get("sendUpdates")).toBe("all");
    expect(done.result).toBe("removed");
  });

  it("counts one that is already gone as removed", async () => {
    held.delete("one");
    expect((await removeCalendarEvent(anna, { eventId: "one" })).result).toBe("removed");
    expect(writes).toEqual([]);
  });

  it("removes the series for all times", async () => {
    await removeCalendarEvent(anna, { eventId: "s_20261206T090000Z", scope: "all" });
    expect(writes).toMatchObject([{ method: "DELETE", id: "s" }]);
  });
});

describe("this and the following times", () => {
  const split = () => changeCalendarEvent(anna, rename("s_20261206T090000Z", "following"));

  it("starts the new series before ending the old one, and shows its first time", async () => {
    instances = [{ ...occurrence("fresh", "2026-12-06"), summary: "Innebandy" }];

    const done = await split();

    expect(writes.map((w) => [w.method, w.id])).toEqual([
      ["POST", null],
      ["PATCH", "s"],
    ]);
    expect(done).toMatchObject({ result: "saved", eventId: "fresh_20261206T090000Z" });
  });

  it("takes the new series away again when the old one cannot be ended", async () => {
    fail = (method) => (method === "PATCH" ? { status: 500 } : undefined);

    expect(await split()).toEqual({ result: "failed" });
    expect(writes.map((w) => [w.method, w.id])).toEqual([
      ["POST", null],
      ["DELETE", "fresh"],
    ]);
  });

  it("takes the new series away again when the old one was deleted meanwhile", async () => {
    fail = (method) => {
      if (method !== "PATCH") return undefined;
      held.delete("s");
      held.delete("s_20261206T090000Z");
      return { status: 410 };
    };

    expect(await split()).toEqual({ result: "gone" });
    expect(writes.map((w) => [w.method, w.id])).toEqual([
      ["POST", null],
      ["DELETE", "fresh"],
    ]);
  });

  it("shows the earliest of the new series' times, whatever their ids", async () => {
    instances = [
      { ...occurrence("fresh", "2026-12-13"), id: "a" },
      { ...occurrence("fresh", "2026-12-06"), id: "b" },
    ];

    expect(await split()).toMatchObject({ eventId: "b" });
  });

  it("keeps the new series when the old one did end although the answer was lost", async () => {
    let lost = false;
    fail = (method) => {
      if (method !== "PATCH" || lost) return undefined;
      lost = true;
      held.set("s", { ...series("s"), recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=20261206T085959Z"] });
      return "offline";
    };

    expect((await split()).result).toBe("saved");
    expect(writes.map((w) => w.method)).toEqual(["POST"]);
  });

  it("counts the times already passed, the removed ones too, in a counted series", async () => {
    held.set("s", { ...series("s"), recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU;COUNT=10"] });
    instances = [
      occurrence("s", "2026-11-29"),
      { ...occurrence("s", "2026-12-06") },
      occurrence("s", "2026-12-13"),
    ];

    await split();

    expect(writes[0]!.body!.recurrence).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=SU;COUNT=9"]);
  });
});

describe("adding an event", () => {
  const fika = {
    title: " Fika ",
    allDay: false,
    startDate: "2026-12-06",
    startTime: "15:00",
    endDate: "2026-12-06",
    endTime: "16:00",
    repeat: { kind: "none" },
    location: "",
    notes: "",
  };

  /** The insert; the token is asked for with a POST too. */
  const adds = (method: string, url: URL) => method === "POST" && url.pathname.endsWith("/events");

  it("makes it in the family calendar, and answers with the calendar as it now is", async () => {
    const done = await addCalendarEvent(anna, fika);

    expect(writes).toMatchObject([{ method: "POST", calendar: FAMILY, body: { summary: "Fika" } }]);
    expect(done).toMatchObject({ result: "added", eventId: "fresh", firstDay: "2026-12-06", view: { state: "ok" } });
  });

  it("is a child's to do too", async () => {
    await grant("bo");
    expect((await addCalendarEvent(bo, fika)).result).toBe("added");
  });

  it("answers with a repeating event's first time", async () => {
    instances = [{ ...occurrence("fresh", "2026-12-06"), id: "fresh_1" }];

    expect(await addCalendarEvent(anna, { ...fika, repeat: { kind: "daily" } })).toMatchObject({ eventId: "fresh_1" });
  });

  it.each([
    ["no title", { title: " " }],
    ["an end before the start", { endTime: "14:00" }],
  ])("refuses %s", async (_, over) => {
    await expect(addCalendarEvent(anna, { ...fika, ...over })).rejects.toThrow();
    expect(writes).toEqual([]);
  });

  it("needs the right to change", async () => {
    await grant("anna", `openid,${CALENDAR_SCOPE}`);

    expect(await addCalendarEvent(anna, fika)).toEqual({ result: "needs-permission" });
    expect(writes).toEqual([]);
  });

  it("notices a right to change that Google has taken back", async () => {
    fail = (method, url) =>
      adds(method, url)
        ? { status: 403, body: { error: { errors: [{ reason: "insufficientPermissions" }] } } }
        : undefined;

    expect(await addCalendarEvent(anna, fika)).toEqual({ result: "needs-permission" });
    expect(await storedScope()).not.toContain(CALENDAR_CHANGE_SCOPE);
  });

  it("fails when Google does not answer, having sent it once", async () => {
    let posts = 0;
    fail = (method, url) => (adds(method, url) ? (posts++, "offline") : undefined);

    expect(await addCalendarEvent(anna, fika)).toEqual({ result: "failed" });
    expect(posts).toBe(1);
  });
});
