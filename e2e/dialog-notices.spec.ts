// A modal <dialog> covers the whole page, so a message raised while one is open must show inside it,
// at the top of the screen, and go with it when it closes.
import type { Locator, Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { list, membership, reward } from "../src/db/schema";
import { db, logIn } from "./support/family";
import { expect, test } from "./support/test";

const FAILED = "Det gick inte att spara. Försök igen.";

const notice = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });

// toBeVisible() does not see what covers an element: ask the browser what is on top at its middle.
const uncovered = (el: Locator) =>
  el.evaluate((node) => {
    const r = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });

async function expectAtTop(page: Page, message: string) {
  const shown = notice(page, message);
  await expect(shown).toBeVisible();
  // Polled: a notice slides into its place.
  await expect.poll(async () => Math.round((await shown.boundingBox())?.y ?? -1)).toBe(16);
  await expect.poll(() => uncovered(shown)).toBe(true);
}

const refuseSaves = (page: Page, url: string) =>
  page.route(url, (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));

// A keyboard user keeps their place: a button that is disabled while saving drops focus to <body>.
const expectFocusInside = (dialog: Locator) =>
  expect.poll(() => dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);

async function newList(page: Page) {
  await page.goto("/listor");
  await page.getByRole("button", { name: "Ny lista" }).click();
  const dialog = page.getByRole("dialog", { name: "Ny lista" });
  await dialog.getByRole("textbox", { name: "Namn" }).fill("Inköp");
  return dialog;
}

/** A list made through the page, which is then left open on it. */
async function onAList(page: Page) {
  const dialog = await newList(page);
  await dialog.getByRole("button", { name: "Skapa" }).click();
  await expect(page.getByRole("heading", { name: "Inköp", level: 1 })).toBeVisible();
}

test("a failed Ny lista says so at the top, and the message goes with the closed sheet", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  const dialog = await newList(page);
  await refuseSaves(page, "**/listor");
  await dialog.getByRole("button", { name: "Skapa" }).click();
  await expectAtTop(page, FAILED);
  await expect(dialog.getByRole("textbox", { name: "Namn" })).toHaveValue("Inköp");
  await expectFocusInside(dialog);

  // Long enough to have been read over the sheet, far shorter than a notice stays.
  // A real wait: the rule is about time passed, and a faked clock would drive sonner's timers too.
  await page.waitForTimeout(600);
  await dialog.getByRole("button", { name: "Stäng" }).click();
  await expect(dialog).toBeHidden();
  await expect(notice(page, FAILED)).toHaveCount(0, { timeout: 1_000 });
});

test("a failed Byt namn says so above the window", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await onAList(page);
  await page.getByRole("button", { name: "Mer för Inköp" }).click();
  await page.getByRole("menuitem", { name: "Byt namn" }).click();
  const rename = page.getByRole("dialog", { name: "Byt namn" });
  await refuseSaves(page, "**/listor/**");
  await rename.getByRole("textbox", { name: "Namn" }).fill("Matinköp");
  await rename.getByRole("button", { name: "Spara" }).click();
  await expectAtTop(page, FAILED);
  await expect(rename.getByRole("textbox", { name: "Namn" })).toHaveValue("Matinköp");
  await expectFocusInside(rename);
});

test("a failed Ta bort lista says so above the window and leaves it open", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await onAList(page);
  await page.getByRole("button", { name: "Mer för Inköp" }).click();
  await page.getByRole("menuitem", { name: "Ta bort lista" }).click();
  const remove = page.getByRole("dialog", { name: "Ta bort Inköp?" });
  await refuseSaves(page, "**/listor/**");
  await remove.getByRole("button", { name: "Ta bort", exact: true }).click();
  await expectAtTop(page, FAILED);
  await expect(remove).toBeVisible();
  await expectFocusInside(remove);
  await expect(remove.getByRole("button", { name: "Ta bort", exact: true })).not.toHaveAttribute("aria-disabled", "true");
});

test("a refused list sharing says why above the sheet", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await onAList(page);
  // No live refresh, so the sheet is still open on the list that is removed behind it.
  await page.route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.reload();
  await page.getByRole("button", { name: "Ändra", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Vem ser listan?" });
  await expect(sheet).toBeVisible();
  await db.delete(list).where(eq(list.name, "Inköp"));
  await sheet.getByRole("button", { name: "Spara" }).click();
  await expectAtTop(page, "Listan finns inte längre.");
  await expect(sheet).toBeVisible();
  await expectFocusInside(sheet);
});

test("a reward form's refusal says why above the sheet", async ({ page, context }) => {
  const anna = await logIn(context, "anna", "adult");
  await page.route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.goto("/jag");
  await expect(page.locator('[data-hydrated="true"]')).toBeAttached();
  await page.getByRole("group", { name: "Visa" }).getByRole("button", { name: "Butik" }).click();
  await page.getByRole("button", { name: "＋ Ny belöning" }).click();
  const sheet = page.getByRole("dialog", { name: "Ny belöning" });
  await sheet.getByLabel("Namn").fill("Glass");
  await sheet.getByLabel("Pris i mynt").fill("50");
  await db.update(membership).set({ role: "child" }).where(eq(membership.userId, anna.id));
  await sheet.getByRole("button", { name: "Lägg till" }).click();
  await expectAtTop(page, "Det här får bara vuxna göra.");
  expect(await db.select().from(reward)).toHaveLength(0);
});

test("what a window achieved shows on the page, at the bottom", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await onAList(page);
  await page.getByRole("button", { name: "Mer för Inköp" }).click();
  await page.getByRole("menuitem", { name: "Ta bort lista" }).click();
  await page.getByRole("dialog", { name: "Ta bort Inköp?" }).getByRole("button", { name: "Ta bort", exact: true }).click();
  await expect(page).toHaveURL(/\/listor$/);
  const removed = notice(page, "Inköp är borttagen");
  await expect(removed).toBeVisible();
  const height = page.viewportSize()!.height;
  await expect.poll(async () => (await removed.boundingBox())?.y ?? 0).toBeGreaterThan(height / 2);
});
