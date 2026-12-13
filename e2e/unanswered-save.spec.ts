// A save that gets no answer (a dropped connection) is a notice on the screen the person is on:
// never the error page, nothing typed lost, and the button pressed keeps focus for a retry.
import type { Page } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { choreInstance, highFive, household, reward, rewardPurchase, weekRecapSeen } from "../src/db/schema";
import { addDays, todayIso } from "../src/lib/dates";
import { weekStart } from "../src/lib/weeks";
import { addMember, db, logIn, logInWithChestTaken, seedChore, seedDone, seedFloor, seedRooms } from "./support/family";
import { expect, test } from "./support/test";

const FAILED = "Det gick inte att spara. Försök igen.";

const notice = (page: Page, text = FAILED) => page.locator("[data-sonner-toast]").filter({ hasText: text }).first();
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const hydrated = (page: Page) => expect(page.locator('[data-hydrated="true"]')).toBeAttached();

/** Saves (the actions' POSTs) get no answer from here until `mend`. */
const cut = (page: Page) =>
  page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
const mend = (page: Page) => page.unroute("**/*");

/** A reload drops the notices already shown, so the next one seen is the next press's own. */
async function cutAfresh(page: Page) {
  await mend(page);
  await page.reload();
  await cut(page);
}

async function homeId() {
  const [home] = await db.select({ id: household.id }).from(household);
  return home!.id;
}

test("Ändra keeps what was typed, and pressing again saves", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  const rooms = await seedRooms("Kök");
  await seedChore({ title: "Diska", roomId: rooms["Kök"]!.id, dueDate: todayIso() });
  await page.goto("/");
  const row = page.getByRole("tabpanel").getByRole("listitem").filter({ hasText: "Diska" });
  await row.getByRole("button", { name: "Mer" }).click();
  await row.getByRole("button", { name: "Ändra" }).click();
  const form = page.getByRole("form", { name: "Ändra Diska" });
  await form.getByRole("textbox", { name: "Titel" }).fill("Torka bänken");

  await cut(page);
  const save = form.getByRole("button", { name: "Spara" });
  await save.click();
  await expect(notice(page)).toBeVisible();
  await expect(form.getByRole("textbox", { name: "Titel" })).toHaveValue("Torka bänken");
  await expect(save).toBeEnabled();
  await expect(save).toBeFocused();

  await mend(page);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Uppgiften är ändrad")).toBeVisible();
});

test("Hemmet's name, a new room and a room's new name stay as typed", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await seedRooms("Kök");
  await page.goto("/hemmet");
  await cut(page);

  const name = page.getByRole("textbox", { name: "Hemmets namn" });
  await name.fill("Villan");
  await button(page, "Spara").click();
  await expect(notice(page)).toBeVisible();
  await expect(name).toHaveValue("Villan");
  await expect(button(page, "Spara")).toBeFocused();

  await cutAfresh(page);
  const room = page.getByRole("textbox", { name: "Nytt rum" });
  await room.fill("Gästrum");
  await button(page, "Lägg till rum").click();
  await expect(notice(page)).toBeVisible();
  await expect(room).toHaveValue("Gästrum");
  await expect(button(page, "Lägg till rum")).toBeFocused();

  await cutAfresh(page);
  await button(page, "Byt namn på Kök").click();
  const renamed = page.getByRole("textbox", { name: "Nytt namn för Kök" });
  await renamed.fill("Köket");
  const save = button(page, "Spara namnet på Kök");
  await save.click();
  await expect(notice(page)).toBeVisible();
  await expect(renamed).toHaveValue("Köket");
  await expect(save).toBeFocused();

  await mend(page);
  await save.click();
  await expect(page.getByRole("list", { name: "Rum" }).getByText("Köket")).toBeVisible();
});

test("renaming a floor waits for its answer and keeps a name that was not saved", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await seedRooms("Kök");
  await seedFloor("2");
  await page.goto("/hemmet");
  await button(page, "Byt namn på Plan 2").click();
  const field = page.getByRole("textbox", { name: "Nytt namn för Plan 2" });
  const save = button(page, "Spara namnet på Plan 2");

  // Held: the field stays open and Spara waits.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await held;
    await route.abort();
  });
  await field.fill("Vinden");
  await save.click();
  await expect(save).toBeDisabled();
  await expect(save).toBeFocused();
  await expect(field).toHaveValue("Vinden");
  release();
  await expect(notice(page)).toBeVisible();
  await expect(field).toHaveValue("Vinden");
  await expect(save).toBeEnabled();
  await expect(save).toBeFocused();

  // A name the home refuses says why and stays too.
  await mend(page);
  await field.fill("1");
  await save.click();
  await expect(notice(page, "Det finns redan en våning med det namnet")).toBeVisible();
  await expect(field).toHaveValue("1");

  await field.fill("Vinden");
  await save.click();
  await expect(field).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Vinden" })).toBeVisible();
});

test("a role, a suggested room, a room and a floor stay as they were", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await addMember("Cleo");
  await seedRooms("Kök");
  await seedFloor("2");
  await page.goto("/hemmet");

  await cut(page);
  const role = page.getByRole("combobox", { name: "Roll för Cleo" });
  await role.focus();
  await role.selectOption("adult");
  await expect(notice(page)).toBeVisible();
  await expect(role).toHaveValue("child");
  await expect(role).toBeFocused();

  const presses = [
    page.getByRole("button", { name: /^\+ / }).first(),
    button(page, "Ta bort Kök på Plan 1"),
    button(page, "Flytta Plan 2 ner en våning"),
    button(page, "Ta bort Plan 2"),
    button(page, "Lägg till våning"),
  ];
  for (const press of presses) {
    await cutAfresh(page);
    await press.click();
    await expect(notice(page)).toBeVisible();
    await expect(press).toBeEnabled();
    await expect(press).toBeFocused();
  }
  await expect(page.getByRole("list", { name: "Rum på Plan 1" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(["Plan 2", "Plan 1"]);
});

test("a new routine keeps its name, and a routine's page stays as it was", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await seedRooms("Kök");
  await page.goto("/hemmet");
  await cut(page);
  const name = page.getByRole("textbox", { name: "Ny rutin" });
  const add = page.locator("form").filter({ has: name }).getByRole("button", { name: "Lägg till" });
  await name.fill("Fredagsstäd");
  await add.click();
  await expect(notice(page)).toBeVisible();
  await expect(name).toHaveValue("Fredagsstäd");
  await expect(add).toBeFocused();

  await mend(page);
  await add.click();
  await expect(page.getByRole("heading", { name: "Fredagsstäd", level: 1 })).toBeVisible();

  await cut(page);
  await button(page, "Byt namn på Fredagsstäd").click();
  const field = page.getByRole("textbox", { name: "Nytt namn för Fredagsstäd" });
  await field.fill("Söndagsstäd");
  await button(page, "Spara").click();
  await expect(notice(page)).toBeVisible();
  await expect(field).toHaveValue("Söndagsstäd");
  await expect(button(page, "Spara")).toBeFocused();
});

test("a chore ticked or removed comes back, never the error page", async ({ page, context }) => {
  await logInWithChestTaken(context, "anna", "adult");
  const rooms = await seedRooms("Kök");
  await seedChore({ title: "Diska", roomId: rooms["Kök"]!.id, dueDate: todayIso() });
  await page.goto("/");
  await cut(page);

  const tick = button(page, "Diska: markera som klar");
  await tick.click();
  await expect(notice(page)).toBeVisible();
  await expect(tick).toBeFocused();

  await cutAfresh(page);
  await button(page, "Diska: mer").click();
  const remove = button(page, "Ta bort uppgiften");
  await remove.click();
  await expect(notice(page)).toBeVisible();
  await expect(remove).toBeFocused();
  await expect(tick).toBeVisible();
});

test("Butik's windows and Ångra köpet stay when the save gets no answer", async ({ page, context }) => {
  const anna = await logIn(context, "anna", "adult");
  const rooms = await seedRooms("Kök");
  const done = await seedDone({ title: "Stor", roomId: rooms["Kök"]!.id, completedById: anna.id });
  await db.update(choreInstance).set({ coins: 500 }).where(eq(choreInstance.choreId, done.id));
  const householdId = await homeId();
  await db.insert(reward).values({ householdId, name: "Glass", price: 50 });
  await db.insert(rewardPurchase).values({ householdId, buyerId: anna.id, name: "Bio", price: 60 });
  const butik = async () => {
    await page.getByRole("group", { name: "Visa" }).getByRole("button", { name: "Butik" }).click();
  };
  await page.goto("/jag");
  await hydrated(page);
  await butik();
  await cut(page);

  await button(page, "Ångra köpet: Bio").click();
  await expect(notice(page)).toBeVisible();
  await expect(button(page, "Ångra köpet: Bio")).toBeFocused();

  await button(page, "Köp Glass för 50 mynt").click();
  const buying = page.getByRole("dialog", { name: "Köpa Glass?" });
  await buying.getByRole("button", { name: "Köp för 50 mynt" }).click();
  await expect(notice(page)).toBeVisible();
  await expect(buying.getByRole("button", { name: "Köp för 50 mynt" })).toBeFocused();
  await buying.getByRole("button", { name: "Avbryt" }).click();

  await button(page, "Glass").click();
  const edit = page.getByRole("dialog", { name: "Ändra belöning" });
  await edit.getByLabel("Namn").fill("Stor glass");
  await edit.getByLabel("Pris i mynt").fill("60");
  for (const name of ["Spara", "Ta bort belöning"]) {
    await edit.getByRole("button", { name }).click();
    await expect(notice(page)).toBeVisible();
    await expect(edit.getByRole("button", { name })).toBeEnabled();
    await expect(edit.getByRole("button", { name })).toBeFocused();
    await expect(edit.getByLabel("Namn")).toHaveValue("Stor glass");
    await expect(edit.getByLabel("Pris i mynt")).toHaveValue("60");
  }

  await mend(page);
  await edit.getByRole("button", { name: "Spara" }).click();
  await expect(edit).toBeHidden();
  await expect(button(page, "Stor glass")).toBeVisible();
});

test("a look being bought keeps its window", async ({ page, context }) => {
  const anna = await logIn(context, "anna", "adult");
  const rooms = await seedRooms("Kök");
  const done = await seedDone({ title: "Stor", roomId: rooms["Kök"]!.id, completedById: anna.id });
  await db.update(choreInstance).set({ coins: 500 }).where(eq(choreInstance.choreId, done.id));
  await page.goto("/jag");
  await hydrated(page);
  await page.getByRole("group", { name: "Visa" }).getByRole("button", { name: "Butik" }).click();
  await button(page, "Grön ram, 150 mynt").click();
  await cut(page);

  const buy = page.getByRole("dialog").getByRole("button", { name: "Köp för 150 mynt" });
  await buy.click();
  await expect(notice(page)).toBeVisible();
  await expect(buy).toBeEnabled();
  await expect(buy).toBeFocused();

  await mend(page);
  await buy.click();
  await expect(button(page, "Grön ram, används")).toBeVisible();
});

test("a Guld row that could not be given or declined comes back", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  const bo = await addMember("Bo Berg");
  await db.insert(rewardPurchase).values({ householdId: await homeId(), buyerId: bo.id, name: "Glass", price: 50 });
  await page.goto("/");
  await cut(page);

  const give = button(page, "Ge Bo: Glass: markera som given");
  await give.click();
  await expect(notice(page)).toBeVisible();
  await expect(give).toBeFocused();

  await cutAfresh(page);
  await button(page, "Ge inte").click();
  await page.getByRole("dialog", { name: "Ge inte Glass till Bo?" }).getByRole("button", { name: "Ge inte" }).click();
  await expect(notice(page)).toBeVisible();
  await expect(button(page, "Ge inte")).toBeFocused();
});

test("a high-five note that could not be closed comes back", async ({ page, context }) => {
  const anna = await logIn(context, "anna", "adult");
  const bo = await addMember("Bo Berg");
  const rooms = await seedRooms("Kök");
  const done = await seedDone({ title: "Diska", roomId: rooms["Kök"]!.id, completedById: anna.id });
  const [instance] = await db
    .select({ id: choreInstance.id })
    .from(choreInstance)
    .where(and(eq(choreInstance.choreId, done.id)));
  await db.insert(highFive).values({ instanceId: instance!.id, userId: bo.id });
  await page.goto("/");
  await cut(page);

  const close = button(page, "Stäng");
  await close.click();
  await expect(notice(page)).toBeVisible();
  await expect(page.getByRole("list", { name: "High fives" })).toContainText("high five för Diska");
  await expect(close).toBeFocused();
});

test("Din vecka stays closed, quietly, when its close could not be saved", async ({ page, context }) => {
  const anna = await logIn(context, "anna", "adult");
  await db.insert(weekRecapSeen).values({ userId: anna.id, weekStart: addDays(weekStart(todayIso()), -7) });
  await page.goto("/");
  const sheet = page.getByRole("dialog", { name: "Din vecka" });
  await expect(sheet).toBeVisible();
  await cut(page);

  const failed = page.waitForEvent("requestfailed", (r) => r.method() === "POST");
  await sheet.getByRole("button", { name: "Fortsätt" }).click();
  await failed;
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Uppgifter" })).toBeVisible();
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);

  await mend(page);
  await page.reload();
  await expect(sheet).toBeVisible();
});

test("a chest that could not be opened says so", async ({ page, context }) => {
  await logIn(context, "bo", "child");
  const rooms = await seedRooms("Kök");
  await seedChore({ title: "Diska", roomId: rooms["Kök"]!.id, recurrence: null });
  await page.goto("/");
  await button(page, "Diska: markera som klar").click();
  const card = page.getByRole("dialog", { name: "Dagens kista" });
  await expect(card).toBeVisible({ timeout: 5_000 });
  await cut(page);
  await page.keyboard.press("Escape");
  await expect(notice(page)).toBeVisible();
});
