import type { Locator, Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { chore, choreInstance, reward } from "../src/db/schema";
import { addDays, todayIso } from "../src/lib/dates";
import { db, logIn, seedChore, seedRooms } from "./support/family";
import { expect, test } from "./support/test";

/**
 * Watches for the DOM change that removes `form`, and there and then notes what the page says and
 * presses the button whose label (or text) matches `reopen`. Nothing the test waits for can come in
 * between, so a form that closes before the saved values are on the page is caught every time.
 */
const asItCloses = (form: Locator, reopen?: RegExp) =>
  form.evaluate((element, pattern) => {
    delete (window as { pageAtClose?: string }).pageAtClose;
    const observer = new MutationObserver(() => {
      if (element.isConnected) return;
      observer.disconnect();
      (window as { pageAtClose?: string }).pageAtClose = document.body.textContent ?? "";
      if (!pattern) return;
      const label = (b: Element) => b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "";
      [...document.querySelectorAll("button")].find((b) => new RegExp(pattern).test(label(b)))?.click();
    });
    observer.observe(document.body, { subtree: true, childList: true });
  }, reopen?.source);

/**
 * What the page said as the watched form closed. Waits for that to happen: until then the form is
 * still open, holding what was typed, and would pass for a reopened one.
 */
const pageAtClose = async (page: Page) => {
  const said = await page.waitForFunction(() => (window as { pageAtClose?: string }).pageAtClose);
  return said.jsonValue();
};

test("Ändra pressed the instant a chore is saved opens on the saved values", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  const rooms = await seedRooms("Kök", "Badrum");
  await seedChore({ title: "Diska", roomId: rooms["Kök"]!.id, dueDate: todayIso() });
  await page.goto("/");
  const row = page.getByRole("tabpanel").getByRole("listitem");
  await row.getByRole("button", { name: "Mer" }).click();
  await row.getByRole("button", { name: "Ändra" }).click();
  const form = page.getByRole("form", { name: "Ändra Diska" });
  await form.getByRole("textbox", { name: "Titel" }).fill("Torka bordet");
  // The room is one of the values the form copies when it opens, so it never catches up by itself.
  await form.getByRole("combobox", { name: "Rum" }).selectOption({ label: "Badrum" });

  await asItCloses(form, /^Ändra$/);
  await form.getByRole("button", { name: "Spara" }).click();

  expect(await pageAtClose(page)).toContain("Torka bordet");
  const reopened = page.getByRole("form", { name: /^Ändra / });
  await expect(reopened.getByRole("textbox", { name: "Titel" })).toHaveValue("Torka bordet");
  await expect(reopened.getByRole("combobox", { name: "Rum" })).toHaveValue(rooms["Badrum"]!.id);
  await expect(page.getByText("Uppgiften är ändrad")).toBeVisible();
});

test("a renamed room shows its new name the moment its field closes", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await seedRooms("Kök");
  await page.goto("/hemmet");
  await page.getByRole("button", { name: "Byt namn på Kök" }).click();
  const field = page.getByRole("textbox", { name: "Nytt namn för Kök" });
  await field.fill("Stora köket");
  const form = page.locator("form").filter({ has: field });

  await asItCloses(form);
  await page.getByRole("button", { name: "Spara namnet på Kök" }).click();

  expect(await pageAtClose(page)).toContain("Stora köket");
});

test("a routine and its task, reopened the instant they are saved, hold the saved names", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await page.goto("/hemmet");
  const routines = page.getByRole("region", { name: "Rutiner" });
  await routines.getByRole("textbox", { name: "Ny rutin" }).fill("Kvällsrunda");
  await routines.getByRole("button", { name: "Lägg till", exact: true }).click();
  const newTask = page.getByRole("textbox", { name: "Ny uppgift" });
  await newTask.fill("Diska");
  await newTask.press("Enter");

  await page.getByRole("button", { name: "Ändra Diska" }).click();
  const task = page.getByRole("textbox", { name: "Ändra Diska" });
  await task.fill("Torka bordet");
  await asItCloses(page.locator("form").filter({ has: task }), /^Ändra /);
  await page.getByRole("button", { name: "Spara" }).click();

  expect(await pageAtClose(page)).toContain("Torka bordet");
  await expect(page.getByRole("textbox", { name: /^Ändra / })).toHaveValue("Torka bordet");
  await page.getByRole("button", { name: "Avbryt" }).click();

  await page.getByRole("button", { name: "Byt namn på Kvällsrunda" }).click();
  const name = page.getByRole("textbox", { name: "Nytt namn för Kvällsrunda" });
  await name.fill("Morgonrunda");
  await asItCloses(page.locator("form").filter({ has: name }), /^Byt namn på /);
  await page.getByRole("button", { name: "Spara" }).click();

  expect(await pageAtClose(page)).toContain("Morgonrunda");
  await expect(page.getByRole("textbox", { name: /^Nytt namn för / })).toHaveValue("Morgonrunda");
});

test("a reward reopened the instant it is saved holds the saved name and price", async ({ page, context }) => {
  const anna = await logIn(context, "anna", "adult");
  const home = await db.query.membership.findFirst({ where: (t, { eq }) => eq(t.userId, anna.id) });
  await db.insert(reward).values({ householdId: home!.householdId, name: "Glass", price: 50 });
  await page.goto("/jag");
  await expect(page.locator('[data-hydrated="true"]')).toBeAttached();
  await page.getByRole("group", { name: "Visa" }).getByRole("button", { name: "Butik" }).click();
  await page.getByRole("button", { name: "Glass", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Ändra belöning" });
  await sheet.getByLabel("Namn").fill("Stor glass");
  await sheet.getByLabel("Pris i mynt").fill("60");

  await asItCloses(sheet, /^(Stor glass|Glass)$/);
  await sheet.getByRole("button", { name: "Spara" }).click();

  expect(await pageAtClose(page)).toContain("Stor glass");
  await expect(sheet.getByLabel("Namn")).toHaveValue("Stor glass");
  await expect(sheet.getByLabel("Pris i mynt")).toHaveValue("60");
});

test("an open Ändra keeps what it shows when the task changes elsewhere", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  const rooms = await seedRooms("Kök");
  const chored = await seedChore({ title: "Diska", roomId: rooms["Kök"]!.id, dueDate: todayIso() });
  await page.goto("/");
  const row = page.getByRole("tabpanel").getByRole("listitem");
  await row.getByRole("button", { name: "Mer" }).click();
  await row.getByRole("button", { name: "Ändra" }).click();
  const form = page.getByRole("form", { name: "Ändra Diska" });
  await expect(form.getByLabel("Nästa gång")).toHaveValue(todayIso());

  // Someone else renames it and moves its day; coming back to the page reads the list anew.
  await db.update(chore).set({ title: "Torka" }).where(eq(chore.id, chored.id));
  await db.update(choreInstance).set({ dueDate: addDays(todayIso(), -1) }).where(eq(choreInstance.choreId, chored.id));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

  const open = page.getByRole("form", { name: "Ändra Torka" });
  await expect(open.getByRole("textbox", { name: "Titel" })).toHaveValue("Diska");
  await expect(open.getByLabel("Nästa gång")).toHaveValue(todayIso());
});
