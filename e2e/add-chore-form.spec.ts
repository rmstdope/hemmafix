import type { Locator, Page } from "@playwright/test";
import { eq, sql } from "drizzle-orm";
import { chore, household, room, routine } from "../src/db/schema";
import { db, logIn, seedRooms } from "./support/family";
import { expect, test } from "./support/test";

async function openForm(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Ny uppgift" }).click();
  return page.getByRole("form", { name: "Ny uppgift" });
}

/** The second room, a unit other than the first, and a person: none of them a select's first option. */
async function chooseNonDefaults(form: Locator, me: string) {
  await form.getByRole("combobox", { name: "Rum" }).selectOption({ label: "Kök" });
  // The unit only exists for a recurring task, and a new one starts as a one-off.
  await form.getByText("Återkommande", { exact: true }).click();
  await form.getByRole("combobox", { name: "Enhet" }).selectOption({ label: "vecka" });
  await form.getByRole("combobox", { name: "Vem" }).selectOption({ label: `${me} (jag)` });
}

/** What each select shows once the save has settled, read from the page rather than from React's draft. */
async function expectChosenShown(form: Locator, me: string) {
  // The notice comes from inside the action; the form is reset when it settles, as pending ends.
  await expect(form.getByRole("button", { name: /^Lägg till/ })).toBeEnabled();
  for (const [name, label] of [
    ["Rum", "Kök"],
    ["Enhet", "vecka"],
    ["Vem", `${me} (jag)`],
  ] as const) {
    await expect(form.getByRole("combobox", { name })).toHaveValue(
      await form.getByRole("combobox", { name }).getByRole("option", { name: label, exact: true }).getAttribute("value") ?? "",
    );
  }
}

test("a task the server refuses leaves the form showing what was chosen", async ({ page, context }) => {
  const anna = await logIn(context, "anna", "adult");
  await seedRooms("Badrum", "Kök");
  const form = await openForm(page);

  // The browser caps the title at 200; lift the cap so the server's own check answers.
  const title = form.getByRole("textbox", { name: "Titel" });
  await title.evaluate((el) => el.removeAttribute("maxlength"));
  await title.fill("x".repeat(201));
  await chooseNonDefaults(form, anna.name);
  await form.getByRole("button", { name: "Lägg till" }).click();

  await expect(page.getByText("Max 200 tecken")).toBeVisible();
  await expect(form).toBeVisible();
  await expectChosenShown(form, anna.name);
});

test("a routine removed before the save leaves the form showing what was chosen", async ({ page, context }) => {
  const anna = await logIn(context, "anna", "adult");
  await seedRooms("Badrum", "Kök");
  const form = await openForm(page);
  await form.getByText("En rutin", { exact: true }).click();
  await form.getByRole("combobox", { name: "Rutin" }).selectOption({ label: "Städa kök" });
  await chooseNonDefaults(form, anna.name);

  await db.delete(routine).where(eq(routine.name, "Städa kök"));
  await form.getByRole("button", { name: /^Lägg till/ }).click();

  await expect(page.getByText("Rutinen finns inte längre")).toBeVisible();
  await expect(form).toBeVisible();
  await expectChosenShown(form, anna.name);
});

test("a room chosen in Ny uppgift and removed elsewhere meanwhile has to be chosen again", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  const rooms = await seedRooms("Badrum", "Kök", "Tvättstuga");
  const form = await openForm(page);
  await form.getByRole("textbox", { name: "Titel" }).fill("Tvätta");
  const roomSelect = form.getByRole("combobox", { name: "Rum" });
  await roomSelect.selectOption({ label: "Tvättstuga" });

  // Another adult removes Tvättstuga; the live refresh takes its option out of the open form.
  await db.delete(room).where(eq(room.id, rooms["Tvättstuga"]!.id));
  const [home] = await db.select({ id: household.id }).from(household);
  await db.execute(sql`select pg_notify('hemmafix_tasks', ${home!.id})`);
  await expect(roomSelect.locator("option", { hasText: "Tvättstuga" })).toHaveCount(0);

  // Not quietly another room: back to "Välj rum", and Lägg till is refused until one is picked.
  await expect(roomSelect).toHaveValue("");
  await form.getByRole("button", { name: "Lägg till" }).click();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Välj ett rum" })).toBeVisible();
  await expect(form).toBeVisible();
  await expect(page.getByText("Uppgiften är tillagd")).toHaveCount(0);
  expect(await db.select({ id: chore.id }).from(chore)).toHaveLength(0);

  await roomSelect.selectOption({ label: "Badrum" });
  await form.getByRole("button", { name: "Lägg till" }).click();
  await expect(page.getByText("Uppgiften är tillagd")).toBeVisible();
  const [added] = await db.select({ roomId: chore.roomId }).from(chore);
  expect(added!.roomId).toBe(rooms["Badrum"]!.id);
});

test("Lägg till without a room or a title is refused in Swedish by the app, not by the browser", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await seedRooms("Kök");
  const form = await openForm(page);
  const add = form.getByRole("button", { name: "Lägg till" });

  // No room: a browser bubble would stop the submit before the server answers.
  await form.getByRole("textbox", { name: "Titel" }).fill("Torka bordet");
  await add.click();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Välj ett rum" })).toBeVisible();

  // No title.
  await form.getByRole("textbox", { name: "Titel" }).fill("");
  await form.getByRole("combobox", { name: "Rum" }).selectOption({ label: "Kök" });
  await add.click();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Skriv vad som ska göras" })).toBeVisible();

  await expect(form).toBeVisible();
  expect(await db.select({ id: chore.id }).from(chore)).toHaveLength(0);
});

test("a save that never reaches the server keeps Ny uppgift and what was typed, and says so", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  const rooms = await seedRooms("Badrum", "Kök");
  const form = await openForm(page);
  await form.getByRole("textbox", { name: "Titel" }).fill("Torka bänken");
  await form.getByRole("combobox", { name: "Rum" }).selectOption({ label: "Kök" });

  // A phone that lost its connection: the action's POST fails before any answer.
  await page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await form.getByRole("button", { name: "Lägg till" }).click();

  await expect(page.getByText("Det gick inte att spara. Försök igen.")).toBeVisible();
  await expect(form).toBeVisible();
  await expect(form.getByRole("textbox", { name: "Titel" })).toHaveValue("Torka bänken");
  await expect(form.getByRole("combobox", { name: "Rum" })).toHaveValue(rooms["Kök"]!.id);
  await expect(form.getByRole("button", { name: "Lägg till" })).toBeEnabled();
  await expect(form.getByRole("button", { name: "Lägg till" })).toBeFocused();
});

test("a half-typed date is answered in Swedish and saves nothing", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await seedRooms("Kök");
  const form = await openForm(page);
  await form.getByRole("textbox", { name: "Titel" }).fill("Diska");
  await form.getByRole("combobox", { name: "Rum" }).selectOption({ label: "Kök" });
  const date = form.getByLabel("Klart senast");
  // One part of the date only, which the field holds but does not give out as a value.
  await date.focus();
  await page.keyboard.type("1");
  expect(await date.evaluate((el: HTMLInputElement) => el.validity.badInput)).toBe(true);

  await form.getByRole("button", { name: "Lägg till" }).click();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Ogiltigt datum" })).toBeVisible();
  await expect(form).toBeVisible();
  expect(await db.select({ id: chore.id }).from(chore)).toHaveLength(0);
});
