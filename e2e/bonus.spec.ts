import type { Page } from "@playwright/test";
import { E2E_BASE_URL } from "./support/env";
import { logIn, logInWithChestTaken, seedChore, seedRooms } from "./support/family";
import { expect, test } from "./support/test";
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
  await expect(page.getByText("Uppgiften är tillagd")).toBeVisible();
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
  await expect(page.getByText('"Plocka ur diskmaskinen" togs bort')).toBeVisible();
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
  await child.goto("/");
  await expect(titles(child)).toHaveText(["Plocka ur diskmaskinen", "Bära ut soporna"]);

  const mine = row(child, "Plocka ur diskmaskinen");
  await mine.getByRole("button", { name: "Plocka ur diskmaskinen: markera som klar" }).click();
  // It stays, sinks to the end and says who did it and when it is back.
  await expect(mine).toContainText(/Kök · Klar av mig · Igen (kl|imorgon) \d\d:\d\d/);
  await expect(titles(child)).toHaveText(["Bära ut soporna", "Plocka ur diskmaskinen"]);
  await expect(mine.getByRole("button", { name: "Plocka ur diskmaskinen: ångra klar" })).toBeVisible();
  await expect(child.getByText(/Klart senaste veckan/)).toHaveCount(0);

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
