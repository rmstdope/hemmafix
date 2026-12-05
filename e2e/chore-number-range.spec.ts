// A number outside its range, or none at all, in a chore form is answered by the server, in Swedish:
// the browser's own bubble would be in the browser's language.
import type { Locator, Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { chore } from "../src/db/schema";
import { todayIso } from "../src/lib/dates";
import { db, logIn, seedChore, seedRooms } from "./support/family";
import { expect, test } from "./support/test";

const REFUSED = [
  ["", "Ange hur ofta"],
  ["0", "Minst 1"],
  ["366", "Högst 365"],
] as const;

const FIELDS = [
  { kind: "Återkommande", field: "Antal" },
  { kind: "Bonus", field: "Kan göras igen efter" },
] as const;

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

async function expectRefused(page: Page, form: Locator, field: string, submit: string) {
  for (const [value, message] of REFUSED) {
    await form.getByRole("spinbutton", { name: field }).fill(value);
    await form.getByRole("button", { name: submit }).click();
    await expectUncovered(page, message);
    await expect(form).toBeVisible();
  }
}

for (const { kind, field } of FIELDS) {
  test(`adding with ${field} empty or outside 1-365 is refused in Swedish`, async ({ page, context }) => {
    await logIn(context, "anna", "adult");
    await seedRooms("Kök");
    await page.goto("/");
    await page.getByRole("button", { name: "Ny uppgift" }).click();
    const form = page.getByRole("form", { name: "Ny uppgift" });
    await form.getByRole("textbox", { name: "Titel" }).fill("Torka bordet");
    await form.getByRole("combobox", { name: "Rum" }).selectOption({ label: "Kök" });
    await form.getByText(kind, { exact: true }).click();

    await expectRefused(page, form, field, "Lägg till");
    expect(await db.select().from(chore)).toHaveLength(0);
  });
}

const EDITED = [
  { field: "Antal", columns: { recurrenceUnit: "week", recurrenceInterval: 2 } },
  { field: "Kan göras igen efter", columns: { recurrenceUnit: null, recurrenceInterval: null, cooldownUnit: "hour", cooldownInterval: 3 } },
] as const;

for (const { field, columns } of EDITED) {
  test(`saving a change with ${field} empty or outside 1-365 is refused in Swedish`, async ({ page, context }) => {
    await logIn(context, "anna", "adult");
    const rooms = await seedRooms("Kök");
    const seeded = await seedChore({ title: "Torka bordet", roomId: rooms["Kök"]!.id, dueDate: todayIso() });
    await db.update(chore).set(columns).where(eq(chore.id, seeded.id));
    const before = await db.select().from(chore);

    await page.goto("/");
    await page.getByRole("button", { name: "Torka bordet: mer" }).click();
    await page.getByRole("button", { name: "Ändra" }).click();
    const form = page.getByRole("form", { name: "Ändra Torka bordet" });

    await expectRefused(page, form, field, "Spara");
    expect(await db.select().from(chore)).toEqual(before);
  });
}

test("a number that is not whole is refused in Swedish", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await seedRooms("Kök");
  await page.goto("/");
  await page.getByRole("button", { name: "Ny uppgift" }).click();
  const form = page.getByRole("form", { name: "Ny uppgift" });
  await form.getByRole("textbox", { name: "Titel" }).fill("Torka bordet");
  await form.getByRole("combobox", { name: "Rum" }).selectOption({ label: "Kök" });
  await form.getByText("Återkommande", { exact: true }).click();
  await form.getByRole("spinbutton", { name: "Antal" }).fill("1.5");
  await form.getByRole("button", { name: "Lägg till" }).click();
  await expectUncovered(page, "Ange ett heltal");
  expect(await db.select().from(chore)).toHaveLength(0);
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
