// Giving the calendar access, through Better Auth's own link and callback routes: what is asked of
// Google, what is kept, and what a later login leaves of it. Google is stubbed at `fetch`.
import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { account, user } from "@/db/schema";
import { CALENDAR_CHANGE_SCOPE, CALENDAR_SCOPE, calendarLinkRequest } from "@/lib/calendar";

const SECRET = "integration-secret-not-for-production-0123456789";
process.env.ALLOWED_EMAILS = "anna@example.com";
process.env.BETTER_AUTH_SECRET = SECRET;
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.GOOGLE_CLIENT_ID = "client";
process.env.GOOGLE_CLIENT_SECRET = "secret";

const { getAuth } = await import("./auth");
const auth = getAuth();
const { calendarNeedsAccess } = await import("./calendar");

const BASE = "http://localhost:3000/api/auth";
const anna = { userId: "anna", role: "adult" as const };
let cookie: string;

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const idToken = `${part({ alg: "RS256" })}.${part({ sub: "google-anna", email: "anna@example.com", email_verified: true, name: "Anna" })}.sig`;

beforeAll(async () => {
  await db.insert(user).values({ id: "anna", name: "Anna", email: "anna@example.com", emailVerified: true });
  // The account a first login leaves behind.
  await db
    .insert(account)
    .values({ id: "a", accountId: "google-anna", providerId: "google", userId: "anna", scope: "email,profile,openid" });
  const session = await (await auth.$context).internalAdapter.createSession("anna");
  const signature = createHmac("sha256", SECRET).update(session.token).digest("base64");
  cookie = `better-auth.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`;
});

afterEach(() => vi.unstubAllGlobals());

const post = (path: string, body: object) =>
  auth.handler(
    new Request(`${BASE}${path}`, {
      method: "POST",
      headers: { cookie, origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

/** Starts a trip to Google at `path`, and comes back with `answer` from its token endpoint. */
async function viaGoogle(path: string, body: object, answer: object) {
  const started = await post(path, body);
  const { url } = (await started.json()) as { url: string };
  const google = new URL(url);
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(JSON.stringify({ access_token: "access", expires_in: 3600, id_token: idToken, ...answer }), {
        headers: { "content-type": "application/json" },
      }),
  );
  const jar = [cookie, ...started.headers.getSetCookie().map((c) => c.split(";")[0])].join("; ");
  const back = await auth.handler(
    new Request(`${BASE}/callback/google?code=code&state=${google.searchParams.get("state")}`, { headers: { cookie: jar } }),
  );
  return { google, back };
}

/** Presses the button, and comes back from Google having granted `scope`. */
const giveAccess = (scope: string) =>
  viaGoogle("/link-social", calendarLinkRequest(), { refresh_token: "the-refresh-token", scope });

/** An ordinary login: Google gives no refresh token, and names only the login's scopes. */
const logInAgain = () =>
  viaGoogle("/sign-in/social", { provider: "google", callbackURL: "/" }, { scope: "openid email profile" });
const stored = async () => (await db.select().from(account).where(eq(account.userId, "anna")))[0]!;

describe("giving access to the calendar", () => {
  it("asks Google for access to read and change that lasts", async () => {
    const { google } = await giveAccess("openid");

    expect(google.origin + google.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(google.searchParams.get("scope")!.split(" ")).toEqual(
      expect.arrayContaining([CALENDAR_SCOPE, CALENDAR_CHANGE_SCOPE]),
    );
    expect(google.searchParams.get("access_type")).toBe("offline");
    expect(google.searchParams.get("prompt")).toBe("consent");
    expect(google.searchParams.get("include_granted_scopes")).toBe("true");
  });

  it("asks again when Google comes back without the calendar", async () => {
    const { back } = await giveAccess("openid");

    expect(back.headers.get("location")).toBe("/kalender");
    expect(await calendarNeedsAccess(anna)).toBe(true);
  });

  it("keeps the grant, with the refresh token encrypted", async () => {
    const { back } = await giveAccess(`openid ${CALENDAR_SCOPE} ${CALENDAR_CHANGE_SCOPE}`);

    expect(back.headers.get("location")).toBe("/kalender");
    const row = await stored();
    expect(row.scope).toContain(CALENDAR_SCOPE);
    expect(row.refreshToken).toBeTruthy();
    expect(row.refreshToken).not.toContain("the-refresh-token");

    // And it is that token Google is asked with.
    let sent: string | null = null;
    vi.stubGlobal("fetch", async (_: unknown, init: RequestInit) => {
      sent = new URLSearchParams(String(init.body)).get("refresh_token");
      return new Response(JSON.stringify({ access_token: "b", expires_in: 3600 }));
    });
    expect(await calendarNeedsAccess(anna)).toBe(false);
    expect(sent).toBe("the-refresh-token");
  });

  it("adds the right to change to an access that could only read", async () => {
    await giveAccess(`openid ${CALENDAR_SCOPE}`);

    await giveAccess(`openid ${CALENDAR_SCOPE} ${CALENDAR_CHANGE_SCOPE}`);

    expect((await stored()).scope).toContain(CALENDAR_CHANGE_SCOPE);
  });

  it("comes back to the event it was asked from", async () => {
    const { back } = await viaGoogle("/link-social", calendarLinkRequest({ eventId: "abc", action: "edit" }), {
      refresh_token: "t",
      scope: `openid ${CALENDAR_SCOPE} ${CALENDAR_CHANGE_SCOPE}`,
    });

    expect(back.headers.get("location")).toBe("/kalender?handelse=abc&gor=andra");
  });

  it("keeps the grant through a later login", async () => {
    await giveAccess(`openid ${CALENDAR_SCOPE}`);
    const granted = await stored();

    const { back } = await logInAgain();

    expect(back.headers.get("location")).toBe("/");
    const row = await stored();
    expect(row.scope).toContain(CALENDAR_SCOPE);
    expect(row.refreshToken).toBe(granted.refreshToken);
  });
});

describe("the stored Google tokens", () => {
  it.each(["/get-access-token", "/refresh-token"])("are not handed to the browser by %s", async (path) => {
    const response = await post(path, { accountId: "a" });
    expect(response.status).toBe(404);
  });
});
