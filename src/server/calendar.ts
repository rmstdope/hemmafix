// The family calendar for one person, read with the access that person has given. The grant is
// their Google account row, which Better Auth writes when they give access: the calendar scope and
// a refresh token. Nothing about the events is stored.
import "server-only";
import { decryptOAuthToken } from "better-auth/oauth2";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { account, membership, user } from "@/db/schema";
import {
  CALENDAR_DAYS,
  agenda,
  hasCalendarScope,
  hasChangeScope,
  withoutCalendarScope,
  withoutChangeScope,
  type CalendarEvent,
  type CalendarRule,
  type CalendarView,
} from "@/lib/calendar";
import { addDays, todayIso } from "@/lib/dates";
import { eventDetails } from "@/lib/event-details";
import { assertCan, type Role } from "@/lib/permissions";
import { getAuth } from "./auth";
import {
  AccessExpired,
  AccessWithdrawn,
  findFamilyCalendar,
  getEvent,
  getRule,
  listEvents,
  refreshAccess,
} from "./google-calendar";

type Viewer = { userId: string; role: Role };
export type Grant = { id: string; refreshToken: string; scope: string };

export async function grantOf(userId: string): Promise<Grant | null> {
  const rows = await db
    .select({ id: account.id, refreshToken: account.refreshToken, scope: account.scope })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "google")));
  for (const { id, refreshToken, scope } of rows) {
    if (refreshToken && scope && hasCalendarScope(scope)) return { id, refreshToken, scope };
  }
  return null;
}

/** Rewrites what the grant covers, unless a new one has replaced the one Google answered about. */
async function narrow(grant: Grant, scope: string) {
  await db
    .update(account)
    .set({ scope })
    .where(and(eq(account.id, grant.id), eq(account.refreshToken, grant.refreshToken)));
  grant.scope = scope;
}

/** Forgets that access was given. */
export const withdraw = (grant: Grant) => narrow(grant, withoutCalendarScope(grant.scope));
/** Forgets that changing was allowed; reading stays. */
export const withdrawChange = (grant: Grant) => narrow(grant, withoutChangeScope(grant.scope));

/** How long an access token is used before a new one is asked for, which is also how late a
 * withdrawal in Google can be noticed. */
const REUSE_MS = 5 * 60_000;
const tokens = new Map<string, { refreshToken: string; accessToken: string; until: number }>();

async function accessTokenFor(grant: Grant): Promise<string> {
  const kept = tokens.get(grant.id);
  if (kept && kept.refreshToken === grant.refreshToken && Date.now() < kept.until) return kept.accessToken;
  let refreshToken: string;
  try {
    // The context's own type names this app's options, which Better Auth's helper does not take.
    const context = (await getAuth().$context) as unknown as Parameters<typeof decryptOAuthToken>[1];
    refreshToken = await decryptOAuthToken(grant.refreshToken, context);
  } catch {
    // Written under another secret: unusable, and giving access again repairs it.
    throw new AccessWithdrawn("The stored refresh token cannot be read");
  }
  const { accessToken, expiresIn, scope } = await refreshAccess(refreshToken);
  // Google names what the grant still covers: changing may have been taken back.
  if (scope !== undefined && hasChangeScope(grant.scope) && !hasChangeScope(scope)) await withdrawChange(grant);
  const until = Date.now() + Math.min(REUSE_MS, (expiresIn - 60) * 1000);
  tokens.set(grant.id, { refreshToken: grant.refreshToken, accessToken, until });
  return accessToken;
}

export async function withToken<T>(grant: Grant, run: (accessToken: string) => Promise<T>): Promise<T> {
  try {
    return await run(await accessTokenFor(grant));
  } catch (error) {
    if (!(error instanceof AccessExpired)) throw error;
    tokens.delete(grant.id);
    return run(await accessTokenFor(grant));
  }
}

export const logFailure = (error: unknown) =>
  console.error("could not read Google Calendar:", error instanceof Error ? error.message : error);

/**
 * Whether the person has to give access (again). True only when that is known: a Google that does
 * not answer is not a reason to ask.
 */
export async function calendarNeedsAccess(viewer: Viewer): Promise<boolean> {
  assertCan(viewer, "calendar:view");
  const grant = await grantOf(viewer.userId);
  if (!grant) return true;
  try {
    await accessTokenFor(grant);
  } catch (error) {
    if (error instanceof AccessWithdrawn) {
      await withdraw(grant);
      return true;
    }
    logFailure(error);
  }
  return !hasChangeScope(grant.scope);
}

/**
 * The address of the person's own Google account, the one they log in with: Google preselects it
 * when they are asked for access, and records it as the creator of what they create.
 */
export async function loginHintFor(viewer: Viewer): Promise<string | undefined> {
  const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, viewer.userId)).limit(1);
  return row?.email;
}

/** How long a series' rule is used before Google is asked again. */
const RULE_MS = 5 * 60_000;
/** How long before a rule that could not be read is asked for again. */
const RETRY_RULE_MS = 60_000;
/** More series than a home has; reaching it starts over. */
const MAX_RULES = 500;
const rules = new Map<string, { rule: CalendarRule | null; until: number }>();

function keep(key: string, rule: CalendarRule | null, ms: number) {
  if (rules.size >= MAX_RULES) rules.clear();
  rules.set(key, { rule, until: Date.now() + ms });
  return rule;
}

/**
 * How a series repeats, read once in a while: every open page reads the calendar often, and the
 * list itself does not say. `fresh` asks now, for the series whose event someone has open. A rule
 * that cannot be read is not worth losing the calendar over.
 */
async function ruleOf(token: string, calendar: string, series: string, fresh: boolean): Promise<CalendarRule | null> {
  const key = `${calendar}/${series}`;
  const kept = rules.get(key);
  if (!fresh && kept && Date.now() < kept.until) return kept.rule;
  try {
    const rule = await getRule(token, calendar, series);
    return keep(key, rule, rule ? RULE_MS : RETRY_RULE_MS);
  } catch (error) {
    if (error instanceof AccessWithdrawn || error instanceof AccessExpired) throw error;
    logFailure(error);
    return keep(key, kept?.rule ?? null, RETRY_RULE_MS);
  }
}

/**
 * After a write the rules are read anew. With a grant, its token is asked for anew too.
 */
export function forgetCalendarReadings(grant?: Grant) {
  if (grant) tokens.delete(grant.id);
  rules.clear();
}

/** Gives each occurrence its series' rule. */
async function withRules(token: string, calendar: string, events: CalendarEvent[], open: string | undefined) {
  const openSeries = events.find((e) => e.id === open)?.seriesId;
  const all = [...new Set(events.flatMap((e) => e.seriesId ?? []))];
  const found = new Map(
    await Promise.all(all.map(async (s) => [s, await ruleOf(token, calendar, s, s === openSeries)] as const)),
  );
  return events.map((e) => (e.seriesId ? { ...e, rule: found.get(e.seriesId) ?? null } : e));
}

/** The home's members, whose names the guests who are at home go by. */
const membersOf = (householdId: string) =>
  db
    .select({ name: user.name, email: user.email })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(eq(membership.householdId, householdId));

/** `eventId` is the event the person has open, which may no longer be among the coming days'. */
export async function readCalendar(
  viewer: Viewer & { householdId: string },
  { now = new Date(), eventId }: { now?: Date; eventId?: string } = {},
): Promise<CalendarView> {
  assertCan(viewer, "calendar:view");
  const grant = await grantOf(viewer.userId);
  if (!grant) return { state: "needs-access" };
  // A day more at each end than is shown, so no time zone cuts an event off; `agenda` picks the days.
  const today = todayIso(now);
  const from = `${addDays(today, -1)}T00:00:00Z`;
  const to = `${addDays(today, CALENDAR_DAYS + 2)}T00:00:00Z`;
  try {
    const read = await withToken(grant, async (token) => {
      const calendarId = await findFamilyCalendar(token);
      if (!calendarId) return null;
      const listed = await listEvents(token, calendarId, from, to);
      const missing = eventId && !listed.some((e) => e.id === eventId);
      const open = missing ? await getEvent(token, calendarId, eventId) : null;
      const all = await withRules(token, calendarId, open ? [...listed, open] : listed, eventId);
      return { calendarId, listed, all };
    });
    if (!read) return { state: "no-calendar", mayChange: hasChangeScope(grant.scope) };
    const reading = {
      now,
      calendarId: read.calendarId,
      members: await membersOf(viewer.householdId),
      viewerEmail: (await loginHintFor(viewer)) ?? "",
    };
    return {
      state: "ok",
      mayChange: hasChangeScope(grant.scope),
      days: agenda(read.listed, now),
      details: Object.fromEntries(read.all.map((e) => [e.id, eventDetails(e, reading)])),
    };
  } catch (error) {
    if (error instanceof AccessWithdrawn) {
      await withdraw(grant);
      return { state: "needs-access" };
    }
    logFailure(error);
    return { state: "unreachable", mayChange: hasChangeScope(grant.scope) };
  }
}
