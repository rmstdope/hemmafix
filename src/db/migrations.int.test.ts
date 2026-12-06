// The newest migration, tested against data in the previous shape and with the previous release's
// queries. A release is only rolled back to the image before it, so the pull request that adds the
// next migration deletes these tests, once these are live in production (CLAUDE.md, Migrations).
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, inject } from "vitest";
import { createDatabase, databaseUrl, dropDatabase } from "../../test/database.mjs";
import { migrateUpTo } from "../../test/integration/migrations";

const name = `${inject("testDbPrefix")}migrations`;
let sql: postgres.Sql;

beforeAll(async () => {
  await createDatabase(name);
  sql = postgres(databaseUrl(name), { max: 1, onnotice: () => {} });
});
afterAll(async () => {
  await sql.end();
  await dropDatabase(name);
});

const reset = async () => {
  await sql`drop schema if exists public cascade`;
  await sql`drop schema if exists drizzle cascade`;
  await sql`create schema public`;
};
beforeEach(reset);

describe("0022: a bonus tick that stays done", () => {
  it("adds a column with a default, so the previous release still ticks and undoes", async () => {
    await migrateUpTo(sql, "0021_bonus_chores");
    const [home] = await sql`insert into household (name) values ('Hemma') returning id`;
    await sql`insert into floor (household_id, name, position) values (${home!.id}, '1', 1)`;
    const [r] = await sql`insert into room (household_id, floor_id, name)
      select ${home!.id}, id, 'Kök' from floor returning id`;
    const [c] = await sql`insert into chore (household_id, room_id, title) values (${home!.id}, ${r!.id}, 'Diska') returning id`;
    await sql`insert into chore_instance (chore_id, household_id, completed_at) values (${c!.id}, ${home!.id}, now())`;

    await migrateUpTo(sql, "0022_done_for_good");

    await sql`insert into chore_instance (chore_id, household_id) values (${c!.id}, ${home!.id})`;
    expect(await sql`select done_for_good from chore_instance`).toEqual([{ done_for_good: false }, { done_for_good: false }]);
  });
});
