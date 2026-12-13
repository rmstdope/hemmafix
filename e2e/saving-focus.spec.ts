// Every window that stays open after a failed save keeps the family member's place (DEV-3): the
// pressed button stays focused and only looks disabled while it saves, so it can be pressed again.
import type { Locator, Page, Route } from "@playwright/test";
import { eq } from "drizzle-orm";
import { choreInstance, reward } from "../src/db/schema";
import { todayIso } from "../src/lib/dates";
import { db, logIn, seedChore, seedDone, seedRooms } from "./support/family";
import { expect, test } from "./support/test";

const FAILED = "Det gick inte att spara. Försök igen.";

/** Holds back every save until the test drops it, as a connection that dies does. */
async function holdSaves(page: Page) {
  const held: Route[] = [];
  let sent = 0;
  await page.route("**/*", (route) => {
    // Falls back, not continues: the live refresh stays off.
    if (route.request().method() !== "POST") return route.fallback();
    sent += 1;
    held.push(route);
  });
  return { sent: () => sent, drop: () => held.shift()!.abort() };
}

const ringOf = (button: Locator) => button.evaluate((el) => getComputedStyle(el).boxShadow);

/** Saves with the keyboard, looks at the window while it saves and after it fails, and retries. */
async function expectKeepsPlace(page: Page, button: Locator, { cancel, window }: { cancel?: Locator; window?: Locator } = {}) {
  const saves = await holdSaves(page);
  await button.focus();
  await page.keyboard.press("Enter");

  await expect.poll(saves.sent).toBe(1);
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toHaveCSS("opacity", "0.5");
  await expect(button).toBeFocused();
  if (cancel) {
    await expect(cancel).toHaveAttribute("aria-disabled", "true");
    await expect(cancel).toHaveCSS("opacity", "0.5");
    // Dispatched, not clicked: a real click would move the focus this test is about.
    await cancel.dispatchEvent("click");
    await expect(cancel).toBeVisible();
  }
  if (window) {
    await page.keyboard.press("Escape");
    await expect(window).toBeVisible();
  }
  await page.keyboard.press("Enter");

  await saves.drop();
  // A notice, or in the sheet itself (Utseenden).
  await expect(page.getByText(FAILED).first()).toBeVisible();
  await expect(button).not.toHaveAttribute("aria-disabled", "true");
  await expect(button).toHaveCSS("opacity", "1");
  await expect(button).toBeFocused();
  expect(await button.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
  // The Enter pressed while saving sent nothing, so this one sends the second request.
  expect(saves.sent()).toBe(1);
  await page.keyboard.press("Enter");
  await expect.poll(saves.sent).toBe(2);
  await saves.drop();
}

const hydrated = (page: Page) => expect(page.locator('[data-hydrated="true"]')).toBeAttached();

async function openButik(page: Page) {
  await page.goto("/jag");
  await hydrated(page);
  await page.getByRole("group", { name: "Visa" }).getByRole("button", { name: "Butik" }).click();
}

/** Coins by a task done earlier. */
async function grant(userId: string, coins: number) {
  const rooms = await seedRooms("Kök");
  const done = await seedDone({ title: "Stor", roomId: rooms["Kök"]!.id, completedById: userId });
  await db.update(choreInstance).set({ coins }).where(eq(choreInstance.choreId, done.id));
}

async function addGlass(userId: string) {
  const m = await db.query.membership.findFirst({ where: (t, { eq }) => eq(t.userId, userId) });
  await db.insert(reward).values({ householdId: m!.householdId, name: "Glass", price: 50 });
}

/** Loads Hemmet or a page under it, and waits for the event stream the page opens once it listens. */
async function loaded(page: Page, load: () => Promise<unknown>) {
  const stream = page.waitForRequest("**/api/events");
  await load();
  await stream;
}

async function openRoutine(page: Page) {
  await loaded(page, () => page.goto("/hemmet"));
  await page.getByRole("list", { name: "Rutiner" }).getByRole("link", { name: /Städa kök/ }).click();
  await expect(page.getByRole("heading", { name: "Städa kök", level: 1 })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  // No live refresh: nothing but the save under test may change the page.
  await page.route("**/api/events", (route) => route.fulfill({ status: 204 }));
});

test("Ny uppgift", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await seedRooms("Kök");
  await loaded(page, () => page.goto("/"));
  await page.getByRole("button", { name: "Ny uppgift" }).click();
  const form = page.getByRole("form", { name: "Ny uppgift" });
  await form.getByRole("textbox", { name: "Titel" }).fill("Dammsuga");
  await form.getByRole("combobox", { name: "Rum" }).selectOption({ label: "Kök" });
  await expectKeepsPlace(page, form.getByRole("button", { name: "Lägg till", exact: true }));
  await expect(form.getByRole("textbox", { name: "Titel" })).toHaveValue("Dammsuga");
});

test("Ändra a task", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  const rooms = await seedRooms("Kök");
  await seedChore({ title: "Diska", roomId: rooms["Kök"]!.id, dueDate: todayIso() });
  await loaded(page, () => page.goto("/"));
  const item = page.getByRole("tabpanel").getByRole("listitem").filter({ hasText: "Diska" });
  await item.getByRole("button", { name: "Mer" }).click();
  await item.getByRole("button", { name: "Ändra" }).click();
  const form = page.getByRole("form", { name: "Ändra Diska" });
  await form.getByRole("textbox", { name: "Titel" }).fill("Diska allt");
  await expectKeepsPlace(page, form.getByRole("button", { name: "Spara" }), {
    cancel: form.getByRole("button", { name: "Avbryt" }),
  });
  await expect(form.getByRole("textbox", { name: "Titel" })).toHaveValue("Diska allt");
});

test("Ny belöning", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await openButik(page);
  await page.getByRole("button", { name: "＋ Ny belöning" }).click();
  const sheet = page.getByRole("dialog", { name: "Ny belöning" });
  await sheet.getByLabel("Namn").fill("Glass");
  await sheet.getByLabel("Pris i mynt").fill("50");
  await expectKeepsPlace(page, sheet.getByRole("button", { name: "Lägg till" }), {
    cancel: sheet.getByRole("button", { name: "Avbryt" }),
    window: sheet,
  });
  await expect(sheet.getByLabel("Namn")).toHaveValue("Glass");
});

test("Ta bort belöning, with the same ring as Spara", async ({ page, context }) => {
  const anna = await logIn(context, "anna", "adult");
  await addGlass(anna.id);
  await openButik(page);
  await page.getByRole("button", { name: "Glass", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Ändra belöning" });
  const save = sheet.getByRole("button", { name: "Spara" });
  const remove = sheet.getByRole("button", { name: "Ta bort belöning" });
  // Tabbed to, as a keyboard user does, so that the ring shows.
  await save.focus();
  await page.keyboard.press("Tab");
  await expect(remove).toBeFocused();
  // The ring fades in: wait for its full width before reading the colour.
  await expect.poll(() => ringOf(remove)).toContain("0px 0px 0px 3px");
  const removeRing = await ringOf(remove);
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => ringOf(save)).toBe(removeRing);
  await expectKeepsPlace(page, remove, { cancel: sheet.getByRole("button", { name: "Avbryt" }), window: sheet });
});

test("Köpa a reward", async ({ page, context }) => {
  const bo = await logIn(context, "bo", "child");
  await grant(bo.id, 80);
  await addGlass(bo.id);
  await openButik(page);
  await page.getByRole("button", { name: "Köp Glass för 50 mynt" }).click();
  const sheet = page.getByRole("dialog", { name: "Köpa Glass?" });
  await expectKeepsPlace(page, sheet.getByRole("button", { name: "Köp för 50 mynt" }), {
    cancel: sheet.getByRole("button", { name: "Avbryt" }),
    window: sheet,
  });
});

test("Utseenden's Köp", async ({ page, context }) => {
  const bo = await logIn(context, "bo", "child");
  await grant(bo.id, 200);
  await openButik(page);
  await page.getByRole("button", { name: "Grön ram, 150 mynt" }).click();
  const sheet = page.getByRole("dialog");
  await expectKeepsPlace(page, sheet.getByRole("button", { name: "Köp för 150 mynt" }), {
    cancel: sheet.getByRole("button", { name: "Avbryt" }),
    window: sheet,
  });
});

test("the home's name", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await loaded(page, () => page.goto("/hemmet"));
  const name = page.getByRole("textbox", { name: "Hemmets namn" });
  await name.fill("Villan");
  await expectKeepsPlace(page, page.getByRole("button", { name: "Spara", exact: true }));
  await expect(name).toHaveValue("Villan");
});

test("adding a room", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await loaded(page, () => page.goto("/hemmet"));
  const field = page.getByRole("textbox", { name: "Nytt rum" });
  await field.fill("Förråd");
  await expectKeepsPlace(page, page.getByRole("button", { name: "Lägg till rum" }));
  await expect(field).toHaveValue("Förråd");
});

test("renaming a room", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await seedRooms("Kök");
  await loaded(page, () => page.goto("/hemmet"));
  await page.getByRole("button", { name: "Byt namn på Kök" }).click();
  const field = page.getByRole("textbox", { name: "Nytt namn för Kök" });
  await field.fill("Pentry");
  await expectKeepsPlace(page, page.getByRole("button", { name: "Spara namnet på Kök" }), {
    cancel: page.getByRole("button", { name: "Avbryt" }),
  });
  await expect(field).toHaveValue("Pentry");
});

test("renaming a floor", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await seedRooms("Kök");
  await loaded(page, () => page.goto("/hemmet"));
  await page.getByRole("button", { name: "Lägg till våning" }).click();
  await page.getByRole("button", { name: "Byt namn på Plan 1" }).click();
  const field = page.getByRole("textbox", { name: "Nytt namn för Plan 1" });
  await field.fill("Källaren");
  await expectKeepsPlace(page, page.getByRole("button", { name: "Spara namnet på Plan 1" }), {
    cancel: page.getByRole("button", { name: "Avbryt" }),
  });
  await expect(field).toHaveValue("Källaren");
});

test("adding a routine", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await loaded(page, () => page.goto("/hemmet"));
  const section = page.getByRole("region", { name: "Rutiner" });
  const field = section.getByRole("textbox", { name: "Ny rutin" });
  await field.fill("Storstädning");
  await expectKeepsPlace(page, section.getByRole("button", { name: "Lägg till", exact: true }));
  await expect(field).toHaveValue("Storstädning");
});

test("adding a task to a routine", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await openRoutine(page);
  const field = page.getByRole("textbox", { name: "Ny uppgift" });
  await field.fill("Putsa fönstren");
  await expectKeepsPlace(page, page.getByRole("button", { name: "Lägg till", exact: true }));
  await expect(field).toHaveValue("Putsa fönstren");
});

test("editing a routine's task", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await openRoutine(page);
  await page.getByRole("button", { name: "Ändra Diska" }).click();
  const field = page.getByRole("textbox", { name: "Ändra Diska" });
  await field.fill("Diska allt");
  // Escape is Avbryt's key here, so the field must still be there after it.
  await expectKeepsPlace(page, page.getByRole("button", { name: "Spara" }), {
    cancel: page.getByRole("button", { name: "Avbryt" }),
    window: field,
  });
  await expect(field).toHaveValue("Diska allt");
});
