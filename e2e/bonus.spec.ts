import type { Page } from "@playwright/test";
import { E2E_BASE_URL } from "./support/env";
import { db, logIn, logInWithChestTaken, seedChore, seedRooms } from "./support/family";
import { expect, test } from "./support/test";
import { sql } from "drizzle-orm";
import { todayIso } from "../src/lib/dates";

const group = (page: Page) => page.getByRole("list", { name: "Bonusuppgifter" });
const row = (page: Page, title: string) => group(page).getByRole("listitem").filter({ hasText: title });
const heading = (page: Page) => page.getByRole("heading", { name: "Bonusuppgifter" });

async function addBonus(page: Page, title: string) {
  await page.getByRole("button", { name: "Ny uppgift" }).click();
  const form = page.getByRole("form", { name: "Ny uppgift" });
  await form.getByRole("textbox", { name: "Titel" }).fill(title);
  await form.getByRole("combobox", { name: "Rum" }).selectOption({ label: "Kök" });
  await form.getByText("Bonus", { exact: true }).click();
  await expect(form.getByRole("spinbutton", { name: "Kan göras igen efter" })).toHaveValue("1");
  await expect(form.getByRole("combobox", { name: "Enhet" })).toHaveValue("hour");
  await expect(form.getByRole("combobox", { name: "Vem" }).locator("option:checked")).toHaveText("Alla");
  await expect(form.getByLabel("Klart senast")).toHaveCount(0);
  await expect(form.getByLabel("Första gången")).toHaveCount(0);
  await form.getByRole("button", { name: "Lägg till" }).click();
  // The row proves this add: the notice of one made just before may still be showing.
  await expect(row(page, title)).toBeVisible();
  await expect(page.getByText("Uppgiften är tillagd").first()).toBeVisible();
}

test("an adult adds, gives away, changes and removes a bonus chore", async ({ page, context, browser }) => {
  const anna = await logIn(context, "anna", "adult");
  const rooms = await seedRooms("Kök");
  await seedChore({ title: "Dammsuga", roomId: rooms["Kök"]!.id, dueDate: todayIso() });
  const childContext = await browser.newContext({ baseURL: E2E_BASE_URL, locale: "sv-SE" });
  const bo = await logIn(childContext, "bo", "child");
  const child = await childContext.newPage();

  await page.goto("/");
  await expect(heading(page)).toHaveCount(0);
  await addBonus(page, "Plocka ur diskmaskinen");
  const mine = row(page, "Plocka ur diskmaskinen");
  await expect(mine).toContainText("Kök · Alla");
  // Not counted in the tab.
  await expect(page.getByRole("tab", { name: "Nu, 1 uppgift" })).toBeVisible();

  await mine.getByRole("button", { name: "Plocka ur diskmaskinen: mer" }).click();
  await expect(mine.getByRole("button", { name: "Alla gånger" })).toHaveCount(0);
  await expect(mine.getByText("Skjut upp")).toHaveCount(0);
  const who = mine.getByRole("combobox", { name: "Plocka ur diskmaskinen: vem gör den?" });
  await expect(who.locator("option:checked")).toHaveText("Alla");
  const boName = bo.name.split(" ")[0]!;
  const annaName = anna.name.split(" ")[0]!;
  await who.selectOption({ label: boName });
  await expect(page.getByText(`Bara ${boName} kan göra ”Plocka ur diskmaskinen”`)).toBeVisible();
  await expect(mine).toContainText(`Kök · Bara för ${boName}`);
  await mine.getByRole("button", { name: `Plocka ur diskmaskinen är bara för ${boName}.` }).click({ force: true });
  await expect(page.getByText(`Plocka ur diskmaskinen är bara för ${boName}.`)).toBeVisible();

  await child.goto("/");
  await expect(row(child, "Plocka ur diskmaskinen")).toContainText(`Kök · ${boName}`);
  await expect(row(child, "Plocka ur diskmaskinen").getByRole("button", { name: /markera som klar/ })).toBeVisible();
  await expect(row(child, "Plocka ur diskmaskinen").getByRole("button", { name: /: mer/ })).toHaveCount(0);

  // Given to the adult herself: a normal row for her, gone from the child's list.
  await who.selectOption({ label: annaName });
  await expect(mine).toContainText(`Kök · ${annaName}`);
  await expect(mine.getByRole("button", { name: "Plocka ur diskmaskinen: markera som klar" })).toBeVisible();
  await expect(heading(child)).toHaveCount(0);
  await expect(child.getByRole("tabpanel").getByText("Dammsuga")).toBeVisible();

  await who.selectOption({ label: "Alla" });
  await expect(page.getByText("Alla kan göra ”Plocka ur diskmaskinen”")).toBeVisible();
  await expect(row(child, "Plocka ur diskmaskinen")).toContainText("Kök · Alla");

  await mine.getByRole("button", { name: "Ändra" }).click();
  const form = page.getByRole("form", { name: "Ändra Plocka ur diskmaskinen" });
  await expect(form.getByRole("radio", { name: "Bonus" })).toBeChecked();
  await expect(form.getByRole("radio", { name: "Återkommande" })).toBeDisabled();
  await expect(form.getByRole("radio", { name: "En gång" })).toBeDisabled();
  await expect(form.getByLabel("Klart senast")).toHaveCount(0);
  await form.getByRole("spinbutton", { name: "Kan göras igen efter" }).fill("30");
  await form.getByRole("combobox", { name: "Enhet" }).selectOption({ label: "minuter" });
  await form.getByRole("button", { name: "Spara" }).click();
  await expect(page.getByText("Uppgiften är ändrad")).toBeVisible();
  await mine.getByRole("button", { name: "Ändra" }).click();
  await expect(form.getByRole("spinbutton", { name: "Kan göras igen efter" })).toHaveValue("30");
  await expect(form.getByRole("combobox", { name: "Enhet" })).toHaveValue("minute");
  await form.getByRole("button", { name: "Avbryt" }).click();

  await mine.getByRole("button", { name: "Ta bort uppgiften" }).click();
  await expect(page.getByText('”Plocka ur diskmaskinen” togs bort')).toBeVisible();
  await expect(heading(page)).toHaveCount(0);

  await childContext.close();
});

test("an ordinary chore cannot become a bonus chore, and a routine has no Bonus", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  const rooms = await seedRooms("Kök");
  await seedChore({ title: "Dammsuga", roomId: rooms["Kök"]!.id, dueDate: todayIso() });
  await page.goto("/");

  const item = page.getByRole("tabpanel").getByRole("listitem").filter({ hasText: "Dammsuga" });
  await item.getByRole("button", { name: "Mer" }).click();
  await item.getByRole("button", { name: "Ändra" }).click();
  const edit = page.getByRole("form", { name: "Ändra Dammsuga" });
  await expect(edit.getByRole("radio", { name: "Bonus" })).toBeDisabled();
  await expect(edit.getByRole("radio", { name: "Återkommande" })).toBeChecked();

  await page.getByRole("button", { name: "Ny uppgift" }).click();
  const form = page.getByRole("form", { name: "Ny uppgift" });
  await form.getByText("Bonus", { exact: true }).click();
  // A common chore fills in its name and keeps Bonus.
  await form.getByRole("combobox", { name: "Fördefinierad uppgift" }).selectOption({ index: 1 });
  await expect(form.getByRole("radio", { name: "Bonus" })).toBeChecked();
  await form.getByText("En rutin", { exact: true }).click();
  await form.getByRole("combobox", { name: "Rutin" }).selectOption({ index: 1 });
  await expect(form.getByRole("radio", { name: "Bonus" })).toHaveCount(0);
  await expect(form.getByRole("radio", { name: "En gång" })).toBeChecked();
});

test("doing a bonus chore leaves it waiting for everyone until it is undone", async ({ page, context, browser }) => {
  const anna = await logInWithChestTaken(context, "anna", "adult");
  await seedRooms("Kök");
  const childContext = await browser.newContext({ baseURL: E2E_BASE_URL, locale: "sv-SE" });
  const bo = await logInWithChestTaken(childContext, "bo", "child");
  const child = await childContext.newPage();
  const boName = bo.name.split(" ")[0]!;
  const annaName = anna.name.split(" ")[0]!;

  await page.goto("/");
  await addBonus(page, "Plocka ur diskmaskinen");
  await addBonus(page, "Bära ut soporna");
  const titles = (p: Page) => group(p).getByRole("listitem").locator("p.font-medium");
  const pill = child.getByRole("button", { name: /mynt$/ });
  await child.goto("/");
  await expect(pill).toHaveAccessibleName("0 mynt");
  await expect(titles(child)).toHaveText(["Plocka ur diskmaskinen", "Bära ut soporna"]);

  const mine = row(child, "Plocka ur diskmaskinen");
  await mine.getByRole("button", { name: "Plocka ur diskmaskinen: markera som klar" }).click();
  // It stays, sinks to the end and says who did it and when it is back.
  await expect(mine).toContainText(/Kök · Klar av mig · Igen (kl|imorgon) \d\d:\d\d/);
  await expect(titles(child)).toHaveText(["Bära ut soporna", "Plocka ur diskmaskinen"]);
  await expect(mine.getByRole("button", { name: "Plocka ur diskmaskinen: ångra klar" })).toBeVisible();
  await expect(child.getByText(/Klart senaste veckan/)).toHaveCount(0);
  // Read anew: the pill counts a tick up before the server has said what it gave.
  await child.reload();
  await expect(pill).toHaveAccessibleName("10 mynt");

  // The adult sees it at once, without a reload, and may undo it.
  const hers = row(page, "Plocka ur diskmaskinen");
  await expect(hers).toContainText(new RegExp(`Kök · Klar av ${boName} · Igen (kl|imorgon) \\d\\d:\\d\\d`));
  await hers.getByRole("button", { name: "Plocka ur diskmaskinen: ångra klar" }).click();
  await expect(hers).toContainText("Kök · Alla");
  await expect(mine).toContainText("Kök · Alla");
  await expect(titles(child)).toHaveText(["Plocka ur diskmaskinen", "Bära ut soporna"]);

  // Done by the adult, the child sees a lock that only says when it is back.
  await hers.getByRole("button", { name: "Plocka ur diskmaskinen: markera som klar" }).click();
  await expect(mine).toContainText(`Klar av ${annaName}`);
  const lock = mine.getByRole("button", { name: /^Plocka ur diskmaskinen kan bockas av igen (kl|imorgon) \d\d:\d\d\.$/ });
  // Forced: the lock is aria-disabled on purpose, which Playwright would wait out.
  await lock.click({ force: true });
  await expect(child.getByText(/^Plocka ur diskmaskinen kan bockas av igen (kl|imorgon) \d\d:\d\d\.$/)).toBeVisible();
  await expect(mine).toContainText(`Klar av ${annaName}`);

  await childContext.close();
});

/** Moves the ticks back in time on the server, so their one hour has passed there. */
const passWaitOnServer = () => db.execute(sql`update chore_instance set completed_at = completed_at - interval '2 hours' where completed_at is not null`);

test("a bonus chore comes back by itself when its wait ends, and can be done again", async ({ page, context }) => {
  await logInWithChestTaken(context, "anna", "adult");
  await seedRooms("Kök");
  await page.clock.install();
  await page.goto("/");
  await addBonus(page, "Plocka ur diskmaskinen");
  await addBonus(page, "Bära ut soporna");
  const titles = group(page).getByRole("listitem").locator("p.font-medium");
  const dishes = row(page, "Plocka ur diskmaskinen");
  const tick = dishes.getByRole("button", { name: "Plocka ur diskmaskinen: markera som klar" });
  const undo = dishes.getByRole("button", { name: "Plocka ur diskmaskinen: ångra klar" });
  await tick.click();
  await expect(undo).toBeVisible();
  await expect(titles).toHaveText(["Bära ut soporna", "Plocka ur diskmaskinen"]);

  // Only the browser's clock moves on from here: nothing is reloaded or pressed.
  await passWaitOnServer();
  await page.clock.fastForward("01:01:00");
  await expect(dishes).toContainText("Kök · Alla");
  await expect(undo).toHaveCount(0);
  await expect(titles).toHaveText(["Plocka ur diskmaskinen", "Bära ut soporna"]);

  await tick.click();
  await expect(dishes).toContainText(/Kök · Klar av mig · Igen (kl|imorgon) \d\d:\d\d/);
  await expect(titles).toHaveText(["Bära ut soporna", "Plocka ur diskmaskinen"]);

  // Never late: weeks after both were added and one was done, they wait in Nu with no day to miss.
  await db.execute(sql`update chore set created_at = created_at - interval '30 days'`);
  await db.execute(sql`update chore_instance set created_at = created_at - interval '30 days', completed_at = completed_at - interval '30 days'`);
  await page.reload();
  const nu = page.getByRole("tabpanel", { name: /^Nu/ });
  await expect(nu.getByRole("list", { name: "Bonusuppgifter" }).getByRole("listitem")).toHaveText([
    /Plocka ur diskmaskinen.*Kök · Alla/,
    /Bära ut soporna.*Kök · Alla/,
  ]);
  // The line above is the proof; this one guards against a day to miss showing up as late.
  await expect(group(page).locator(".text-destructive")).toHaveCount(0);
});

test("a press on the lock just after the wait ended does the chore", async ({ page, context, browser }) => {
  await logInWithChestTaken(context, "anna", "adult");
  await seedRooms("Kök");
  const childContext = await browser.newContext({ baseURL: E2E_BASE_URL, locale: "sv-SE" });
  await logInWithChestTaken(childContext, "bo", "child");
  const child = await childContext.newPage();
  await child.clock.install();

  await page.goto("/");
  await addBonus(page, "Plocka ur diskmaskinen");
  await row(page, "Plocka ur diskmaskinen").getByRole("button", { name: "Plocka ur diskmaskinen: markera som klar" }).click();
  await expect(row(page, "Plocka ur diskmaskinen").getByRole("button", { name: "Plocka ur diskmaskinen: ångra klar" })).toBeVisible();
  // No live updates, as on a phone that was asleep: a refresh read before the clock is moved but
  // applied after it would set the page's idea of the server's clock two hours back.
  await child.route("**/api/events", (route) => route.abort());
  // The page asks for the events from an effect, so by then it is listening for presses.
  const awake = child.waitForRequest("**/api/events");
  await child.goto("/");
  await awake;
  const theirs = row(child, "Plocka ur diskmaskinen");
  const lock = theirs.getByRole("button", { name: /^Plocka ur diskmaskinen kan bockas av igen/ });
  await expect(lock).toBeVisible();

  // The time moves on without any timer running, as on a phone that has just woken.
  await passWaitOnServer();
  await child.clock.setSystemTime(Date.now() + 2 * 3_600_000);
  await expect(lock).toBeVisible();
  await lock.click({ force: true });

  await expect(theirs).toContainText(/Kök · Klar av mig · Igen (kl|imorgon) \d\d:\d\d/);
  await expect(theirs.getByRole("button", { name: "Plocka ur diskmaskinen: ångra klar" })).toBeVisible();
  await childContext.close();
});
