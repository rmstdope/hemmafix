import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import postgres from "postgres";
import { afterAll, afterEach, describe, expect, inject, it, vi } from "vitest";
import { databaseUrl, dropDatabase } from "../../test/database.mjs";

const run = promisify(execFile);
// Under the run's prefix, so a killed run's leftover is swept by the next one.
const scratch = `${inject("testDbPrefix")}verifyapp${randomBytes(2).toString("hex")}`;
const script = resolve("scripts/verify-app.mjs");
const verifyApp = async (command: string, args: string[] = [], env: Record<string, string> = {}) => {
  const { stdout } = await run(process.execPath, [script, command, ...args], {
    env: { ...process.env, VERIFY_APP_DB: scratch, ...env },
  });
  return stdout;
};

afterAll(async () => {
  await dropDatabase(scratch);
});

describe("verify-app reset", () => {
  // One home for every case, so the script starts as few times as possible, not once per group:
  // every start re-checks the database and its migrations.
  it("empties every table and member setting, ones it has never heard of too, and keeps the logins", { timeout: 30_000 }, async () => {
    await verifyApp("status"); // creates and migrates the scratch database
    const sql = postgres(databaseUrl(scratch), { max: 1 });
    try {
      const [home] = await sql`insert into household (name) values ('Hemma') returning id`;
      const [r] = await sql`insert into routine (household_id, name) values (${home!.id}, 'Tom rutin') returning id`;
      await sql`insert into routine_task (routine_id, title) values (${r!.id}, 'Damma')`;
      const [l] = await sql`insert into list (household_id, name) values (${home!.id}, 'Ölkväll') returning id`;
      await sql`insert into list_item (list_id, text, rank) values (${l!.id}, 'Chips', 1)`;
      const [u] = await sql`insert into "user" (id, name, email) values ('u-coins', 'Mia', 'mia@example.com') returning id`;
      await sql`insert into account (id, account_id, provider_id, user_id) values ('a-coins', 'g1', 'google', ${u!.id})`;
      await sql`insert into membership (user_id, household_id, role, frame, theme, coin_look) values (${u!.id}, ${home!.id}, 'adult', 'f', 'x', 'c')`;
      await sql`insert into look_purchase (household_id, user_id, kind, key, price) values (${home!.id}, ${u!.id}, 'theme', 'x', 169)`;
      await sql`insert into reward (household_id, name, price) values (${home!.id}, 'Glass', 10)`;
      await sql`insert into reward_purchase (household_id, buyer_id, name, price) values (${home!.id}, ${u!.id}, 'Glass', 10)`;
      await sql`insert into badge_award (household_id, user_id, key, coins) values (${home!.id}, ${u!.id}, 'first', 25)`;
      await sql`insert into daily_chest (household_id, user_id, day, coins) values (${home!.id}, ${u!.id}, '2026-11-24', 5)`;
      await sql`insert into week_recap_seen (user_id, week_start) values (${u!.id}, '2026-11-23')`;
      // A table the script has never heard of, as the next schema change would add.
      await sql`create table later_table (household_id uuid references household)`;
      await sql`insert into later_table values (${home!.id})`;
      // Per-member columns it has never heard of either, nullable and with a default.
      await sql`alter table membership add column later_pref text, add column later_count integer not null default 0`;
      await sql`update membership set list_order = 'skapad', later_pref = 'p', later_count = 7`;
      const counted = ["routine", "list", "look_purchase", "reward_purchase", "reward", "daily_chest", "badge_award", "later_table"];
      const rows = async () => JSON.parse(await verifyApp("status")).rows as Record<string, number>;
      const before = await rows();
      expect(before).toMatchObject(Object.fromEntries(counted.map((table) => [table, 1])));
      const kept = ["user", "account", "session", "verification", "household", "membership", "jwks", "badge_epoch", "oauth_resource"];
      for (const table of kept) expect(before).not.toHaveProperty(table);

      // A kept table pointing at the home's contents: emptying it would take the members along, so
      // reset refuses, names both tables and changes nothing.
      await sql`create table later_team (id integer primary key)`;
      await sql`alter table membership add column later_team_id integer references later_team`;
      await expect(verifyApp("reset")).rejects.toMatchObject({
        stderr: expect.stringContaining('Table "membership" references "later_team".'),
      });
      expect(await sql`select list_order, later_pref from membership`).toEqual([{ list_order: "skapad", later_pref: "p" }]);
      expect(await sql`select 1 from later_table`).toHaveLength(1);
      expect(await sql`select 1 from membership`).toHaveLength(1);
      await sql`alter table membership drop column later_team_id`;
      await sql`drop table later_team`;
      // Login state and the server's own rows stay.
      await sql`insert into verification (id, identifier, value, expires_at) values ('v', 'i', 'x', now())`;
      await sql`insert into oauth_resource (id, identifier, name) values ('r', 'https://example.com/mcp', 'MCP')`;

      await verifyApp("reset");

      // Every table of the home's contents is empty, but for the new home's one floor.
      const emptied = await rows();
      expect(emptied).toEqual({ ...Object.fromEntries(Object.keys(before).map((table) => [table, 0])), floor: 1 });
      const [after] = await sql`select routines_seeded_at from household`;
      expect(after!.routines_seeded_at).not.toBeNull();
      const [m] = await sql`select list_order, frame, theme, coin_look, later_pref, later_count from membership where user_id = ${u!.id}`;
      expect(m).toEqual({ list_order: null, frame: null, theme: null, coin_look: null, later_pref: null, later_count: 0 });

      expect(await sql`select 1 from later_table`).toHaveLength(0);
      expect(await sql`select 1 from "user" where id = 'u-coins'`).toHaveLength(1);
      expect(await sql`select 1 from account where id = 'a-coins'`).toHaveLength(1);
      expect(await sql`select 1 from verification`).toHaveLength(1);
      expect(await sql`select 1 from oauth_resource`).toHaveLength(1);
      expect(await sql`select 1 from badge_epoch`).toHaveLength(1);
    } finally {
      await sql.end();
    }
  });
});

/** A port nothing listens on, and the server holding it until it is closed. */
async function holdPort() {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { port: (server.address() as AddressInfo).port, server };
}
const close = (server: Server) => new Promise((done) => server.close(done));

describe("verify-app serve", () => {
  const dirs: string[] = [];
  let served: ChildProcess | undefined;

  afterEach(async () => {
    if (served && served.exitCode === null && served.signalCode === null) {
      const gone = new Promise((done) => served!.once("exit", done));
      served.kill("SIGTERM");
      await gone;
    }
    served = undefined;
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
  });

  /** A tree whose "build" only writes down the environment it was started with. */
  async function fakeTree() {
    const dir = await mkdtemp(join(tmpdir(), "verify-app-"));
    dirs.push(dir);
    for (const sub of [".next/standalone", ".next/static", "public"]) await mkdir(join(dir, sub), { recursive: true });
    await symlink(resolve("drizzle"), join(dir, "drizzle"));
    await writeFile(
      join(dir, ".next/standalone/server.js"),
      `require("node:fs").writeFileSync("env.tmp", JSON.stringify(process.env));
       require("node:fs").renameSync("env.tmp", "env.json");
       setInterval(() => {}, 1000);`,
    );
    return dir;
  }

  function serve(cwd: string, port: number) {
    const child = spawn(process.execPath, [script, "serve"], {
      cwd,
      stdio: ["ignore", "ignore", "pipe"],
      env: {
        ...process.env,
        VERIFY_APP_DB: scratch,
        VERIFY_APP_GOOGLE_PORT: String(port),
        // Whatever the shell holds, the app must get the stand-in.
        GOOGLE_API_ORIGIN: "https://www.googleapis.com",
      },
    });
    served = child;
    return child;
  }

  it("points the app at a stand-in for Google that the helper can fill", { timeout: 30_000 }, async () => {
    const { port, server } = await holdPort();
    await close(server);
    const dir = await fakeTree();
    serve(dir, port);
    await vi.waitFor(() => expect(existsSync(join(dir, "env.json"))).toBe(true), { timeout: 20_000 });
    const origin: string = JSON.parse(await readFile(join(dir, "env.json"), "utf8")).GOOGLE_API_ORIGIN;
    expect(origin).toBe(`http://127.0.0.1:${port}`);

    // The member who has logged in, whose events the app's own new ones must be.
    const sql = postgres(databaseUrl(scratch), { max: 1 });
    try {
      await sql`insert into "user" (id, name, email) values ('u-cal', 'Kim', 'kim@example.com')`;
      await sql`insert into account (id, account_id, provider_id, user_id) values ('a-cal', 'g-cal', 'google', 'u-cal')`;
      await sql`insert into session (id, token, user_id, expires_at, updated_at) values ('s-cal', 't-cal', 'u-cal', now() + interval '1 day', now())`;
    } finally {
      await sql.end();
    }

    const env = { VERIFY_APP_GOOGLE_PORT: String(port) };
    await verifyApp("event", ["1", "10:00-11:00", "Tandläkare", "Folktandvården"], env);
    await verifyApp("event", ["2", "heldag", "Sportlov"], env);

    const calendars = await (await fetch(`${origin}/calendar/v3/users/me/calendarList`)).json();
    const family = calendars.items.map((c: { id: string }) => c.id).find((id: string) => id.endsWith("@group.calendar.google.com"));
    const events = `${origin}/calendar/v3/calendars/${encodeURIComponent(family)}/events`;
    // As the app adds one: no creator named.
    const day = { date: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) };
    await fetch(events, { method: "POST", body: JSON.stringify({ summary: "Egen", start: day, end: day }) });

    const range = new URLSearchParams({ timeMin: "2000-01-01T00:00:00Z", timeMax: "2100-01-01T00:00:00Z" });
    const { items } = await (await fetch(`${events}?${range}`)).json();
    expect(items).toMatchObject([
      { summary: "Tandläkare", location: "Folktandvården", creator: { email: "annan@verify.invalid" } },
      { summary: "Sportlov", start: { date: expect.any(String) }, creator: { email: "annan@verify.invalid" } },
      { summary: "Egen", creator: { email: "kim@example.com" } },
    ]);
  });

  it("does not start the app when the stand-in cannot listen", { timeout: 30_000 }, async () => {
    const { port, server } = await holdPort();
    try {
      const dir = await fakeTree();
      const child = serve(dir, port);
      let said = "";
      child.stderr!.on("data", (chunk) => (said += chunk));
      const code = await new Promise((done) => child.once("close", done));
      expect(code).toBe(1);
      expect(said).toContain(`port ${port}`);
      expect(existsSync(join(dir, "env.json"))).toBe(false);
    } finally {
      await close(server);
    }
  });
});
