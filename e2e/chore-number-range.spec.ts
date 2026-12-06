// A refused number in a chore form is answered by the server, in Swedish: the browser's own bubble
// would be in the browser's language. One value per form; validation.test.ts pins them all.
import type { Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { chore } from "../src/db/schema";
import { todayIso } from "../src/lib/dates";
import { db, logIn, seedChore, seedRooms } from "./support/family";
import { expect, test } from "./support/test";

// toBeVisible() does not see what covers an element, and the add form's dialog covers the whole
// page's notices: ask the browser what is on top at the middle of the notice.
async function expectUncovered(page: Page, message: string) {
  const notice = page.locator("[data-sonner-toast]").filter({ hasText: message }).last();
  await expect(notice).toBeVisible();
  await expect
    .poll(() =>
      notice.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }),
    )
    .toBe(true);
}

test("a number below 1 when adding is refused in Swedish", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await seedRooms("Kök");
  await page.goto("/");
  await page.getByRole("button", { name: "Ny uppgift" }).click();
  const form = page.getByRole("form", { name: "Ny uppgift" });
  await form.getByRole("textbox", { name: "Titel" }).fill("Torka bordet");
  await form.getByRole("combobox", { name: "Rum" }).selectOption({ label: "Kök" });
  await form.getByText("Återkommande", { exact: true }).click();
  await form.getByRole("spinbutton", { name: "Antal" }).fill("0");
  await form.getByRole("button", { name: "Lägg till" }).click();
  await expectUncovered(page, "Minst 1");
  await expect(form).toBeVisible();
  expect(await db.select().from(chore)).toHaveLength(0);
});

test("a number above 365 when saving a change is refused in Swedish", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  const rooms = await seedRooms("Kök");
  const seeded = await seedChore({ title: "Torka bordet", roomId: rooms["Kök"]!.id, dueDate: todayIso() });
  await db
    .update(chore)
    .set({ recurrenceUnit: null, recurrenceInterval: null, cooldownUnit: "hour", cooldownInterval: 3 })
    .where(eq(chore.id, seeded.id));
  const before = await db.select().from(chore);

  await page.goto("/");
  await page.getByRole("button", { name: "Torka bordet: mer" }).click();
  await page.getByRole("button", { name: "Ändra" }).click();
  const form = page.getByRole("form", { name: "Ändra Torka bordet" });
  await form.getByRole("spinbutton", { name: "Kan göras igen efter" }).fill("366");
  await form.getByRole("button", { name: "Spara" }).click();
  await expectUncovered(page, "Högst 365");
  await expect(form).toBeVisible();
  expect(await db.select().from(chore)).toEqual(before);
});

test("adding a routine with Antal empty is refused in Swedish", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await seedRooms("Kök");
  await page.goto("/");
  await page.getByRole("button", { name: "Ny uppgift" }).click();
  const form = page.getByRole("form", { name: "Ny uppgift" });
  await form.getByText("En rutin", { exact: true }).click();
  await form.getByRole("combobox", { name: "Rutin" }).selectOption({ label: "Städa badrum" });
  await form.getByRole("combobox", { name: "Rum" }).selectOption({ label: "Kök" });
  await form.getByText("Återkommande", { exact: true }).click();
  await form.getByRole("spinbutton", { name: "Antal" }).fill("");
  await form.getByRole("button", { name: "Lägg till 5 uppgifter" }).click();
  await expectUncovered(page, "Ange hur ofta");
  await expect(form).toBeVisible();
  expect(await db.select().from(chore)).toHaveLength(0);
});
