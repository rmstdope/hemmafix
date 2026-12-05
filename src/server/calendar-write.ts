// Adding events to the family calendar, and changing and removing one's own, with the person's own
// Google access. Everything is read from Google afresh before it is written, and who may write is
// decided here, from what Google holds. Nothing is stored.
import "server-only";
import { hasChangeScope, type CalendarEventTime, type CalendarView } from "@/lib/calendar";
import { addDays, todayIso } from "@/lib/dates";
import { isCreator } from "@/lib/event-details";
import { planChange, planNew, planRemoval, type Operation, type Show } from "@/lib/event-writes";
import { assertCan, type Role } from "@/lib/permissions";
import { calendarEventChange, calendarEventNew, calendarEventRemoval } from "@/lib/validation";
import {
  forgetCalendarReadings,
  grantOf,
  logFailure,
  loginHintFor,
  readCalendar,
  type Grant,
  withdraw,
  withdrawChange,
  withToken,
} from "./calendar";
import {
  AccessExpired,
  AccessWithdrawn,
  allInstances,
  ChangeRefused,
  deleteEvent,
  findFamilyCalendar,
  getStored,
  insertEvent,
  instancesFrom,
  NotFound,
  patchEvent,
  type FoundEvent,
} from "./google-calendar";

export type CalendarWriteResult =
  | { result: "saved"; eventId: string; view: CalendarView }
  | { result: "removed"; view: CalendarView }
  | { result: "added"; eventId: string; firstDay: string; view: CalendarView }
  | { result: "needs-permission" }
  /** The event was deleted in Google. */
  | { result: "gone" }
  | { result: "failed" };

type Viewer = { userId: string; role: Role; householdId: string };

/** The event as Google holds it now, and where to write. */
type Opened = {
  token: string;
  /** The calendar that organizes the event: only a write there changes it for everyone. */
  target: string;
  family: string;
  event: FoundEvent;
  series: FoundEvent | null;
};

/**
 * Reads the event with the person's own access, checks that they created it, and lets `write`
 * change it. `gone` answers for an event that Google no longer has.
 */
async function writing(
  viewer: Viewer,
  eventId: string,
  gone: () => Promise<CalendarWriteResult>,
  write: (opened: Opened) => Promise<CalendarWriteResult>,
): Promise<CalendarWriteResult> {
  assertCan(viewer, "calendar:change-own");
  const grant = await grantOf(viewer.userId);
  if (!grant || !hasChangeScope(grant.scope)) return { result: "needs-permission" };
  const email = (await loginHintFor(viewer)) ?? "";
  try {
    // Only the reading is tried again with a new token: a write is never sent twice.
    const read = await withToken(grant, async (token) => {
      const family = await findFamilyCalendar(token);
      if (!family) return null;
      const event = await getStored(token, family, eventId);
      const series = event?.seriesId ? await getStored(token, family, event.seriesId) : null;
      return { token, family, event, series };
    });
    // The new token may have shown that changing was taken back.
    if (!hasChangeScope(grant.scope)) return { result: "needs-permission" };
    if (!read) return { result: "failed" };
    const { token, family, event, series } = read;
    if (!event || (event.seriesId && !series)) return await gone();
    if (![event, series ?? event].every((e) => isCreator(e.creator, email))) {
      console.error("refused a calendar change by someone who did not create the event");
      return { result: "failed" };
    }
    const target = event.organizer ?? family;
    try {
      return await write({ token, family, target, event, series });
    } catch (error) {
      // Deleted between the reading and the writing.
      if (error instanceof NotFound && !(await getStored(token, family, eventId))) return await gone();
      throw error;
    }
  } catch (error) {
    return refused(grant, error);
  }
}

/** The answer to a write that did not happen. */
async function refused(grant: Grant, error: unknown): Promise<CalendarWriteResult> {
  if (error instanceof AccessWithdrawn) {
    await withdraw(grant);
    return { result: "needs-permission" };
  }
  if (error instanceof ChangeRefused) {
    await withdrawChange(grant);
    return { result: "needs-permission" };
  }
  if (error instanceof AccessExpired) forgetCalendarReadings(grant);
  logFailure(error);
  return { result: "failed" };
}

const instant = (time: CalendarEventTime) => Date.parse("date" in time ? time.date : time.dateTime);

/** Carries out a planned write, and gives the id of the event it made, if it made one. */
async function carryOut({ token, family, target, series }: Opened, operation: Operation): Promise<string | null> {
  switch (operation.kind) {
    case "patch":
      await patchEvent(token, target, operation.id, operation.body);
      return null;
    case "delete":
      await deleteEvent(token, target, operation.id);
      return null;
    case "split": {
      // The new series first: a failure then leaves nothing lost.
      const made = await insertEvent(token, target, operation.insert);
      try {
        await patchEvent(token, target, operation.end.id, { recurrence: operation.end.recurrence });
      } catch (error) {
        const old = await getStored(token, family, operation.end.id);
        // The answer can be lost after the series ended.
        if (old && old.recurrence.join() === operation.end.recurrence.join()) return made;
        // Not ended, or deleted meanwhile: the new series would be a second copy.
        if (!old || old.recurrence.join() === series?.recurrence.join()) await deleteEvent(token, target, made);
        throw error;
      }
      return made;
    }
  }
}

/** The id of the event the sheet is to show: a new series gives its times ids of their own. */
async function shown({ token, target }: Pick<Opened, "token" | "target">, show: Show, made: string | null): Promise<string> {
  if (show.kind === "event") return show.id;
  const seriesId = show.kind === "series" ? show.id : made!;
  try {
    // A day earlier, so no time zone cuts the first one off.
    const asked = await instancesFrom(token, target, seriesId, `${addDays(show.from, -1)}T00:00:00Z`);
    const [first] = asked
      .flatMap(({ id, start }) => (start ? [{ id, at: instant(start) }] : []))
      .filter(({ at }) => todayIso(new Date(at)) >= show.from)
      .sort((a, b) => a.at - b.at);
    return first?.id ?? seriesId;
  } catch (error) {
    // The change is made; the next reading finds the event.
    logFailure(error);
    return seriesId;
  }
}

export async function changeCalendarEvent(viewer: Viewer, input: unknown): Promise<CalendarWriteResult> {
  const { eventId, scope, changes } = calendarEventChange.parse(input);
  return writing(
    viewer,
    eventId,
    async () => ({ result: "gone" }),
    async (opened) => {
      const { token, target, event, series } = opened;
      let before = 0;
      if (series && event.originalStart && scope === "following" && series.recurrence.some((l) => l.includes("COUNT="))) {
        const split = instant(event.originalStart);
        const all = await allInstances(token, target, series.id);
        before = all.filter((i) => i.originalStartTime && instant(i.originalStartTime) < split).length;
      }
      const plan = planChange({ event, series, changes, scope, before });
      const made = await carryOut(opened, plan.operation);
      forgetCalendarReadings();
      const id = await shown(opened, plan.show, made);
      return { result: "saved", eventId: id, view: await readCalendar(viewer, { eventId: id }) };
    },
  );
}

export async function removeCalendarEvent(viewer: Viewer, input: unknown): Promise<CalendarWriteResult> {
  const { eventId, scope } = calendarEventRemoval.parse(input);
  const removed = async (): Promise<CalendarWriteResult> => {
    forgetCalendarReadings();
    return { result: "removed", view: await readCalendar(viewer) };
  };
  return writing(viewer, eventId, removed, async (opened) => {
    await carryOut(opened, planRemoval({ event: opened.event, series: opened.series, scope }));
    return removed();
  });
}

/** Makes a new event in the family calendar; Google records the person as its creator. */
export async function addCalendarEvent(viewer: Viewer, input: unknown): Promise<CalendarWriteResult> {
  assertCan(viewer, "calendar:add");
  const { body, firstDay, repeats } = planNew(calendarEventNew.parse(input));
  const grant = await grantOf(viewer.userId);
  if (!grant || !hasChangeScope(grant.scope)) return { result: "needs-permission" };
  try {
    // Only the reading is tried again with a new token: a write is never sent twice.
    const { token, family } = await withToken(grant, async (token) => ({
      token,
      family: await findFamilyCalendar(token),
    }));
    // The new token may have shown that changing was taken back.
    if (!hasChangeScope(grant.scope)) return { result: "needs-permission" };
    if (!family) return { result: "failed" };
    const made = await insertEvent(token, family, body);
    forgetCalendarReadings();
    const show: Show = repeats ? { kind: "series", id: made, from: firstDay } : { kind: "event", id: made };
    const eventId = await shown({ token, target: family }, show, made);
    return { result: "added", eventId, firstDay, view: await readCalendar(viewer, { eventId }) };
  } catch (error) {
    return refused(grant, error);
  }
}
