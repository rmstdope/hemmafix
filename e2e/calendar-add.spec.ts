// Anyone at home adds an event to the family calendar from Kalender. Google is the stand-in of
// e2e/support/google.ts.
import type { BrowserContext, Page } from "@playwright/test";
import { addDays, todayIso } from "../src/lib/dates";
import { addedNote } from "../src/lib/event-form";
import { allowCalendarChange, grantCalendar, logIn } from "./support/family";
import { startGoogle, timed } from "./support/google";
import { afterNextLook } from "./support/look";
import { RUN_ONCE } from "./support/tags";
import { expect, test as base } from "./support/test";

const test = base.extend<{ google: Awaited<ReturnType<typeof startGoogle>> }>({
  google: async ({}, provide) => {
    const google = await startGoogle();
    google.me = { email: "anna@e2e.test" };
    await provide(google);
    await google.close();
  },
});

const card = (page: Page, title: string) => page.getByRole("main").getByRole("button", { name: title });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const form = (page: Page) => page.getByRole("dialog", { name: "Ny händelse", exact: true });
const field = (page: Page, name: string) => form(page).getByLabel(name, { exact: true });
const part = (page: Page, group: "Börjar" | "Slutar", name: "Datum" | "Tid") =>
  form(page).getByRole("group", { name: group, exact: true }).getByLabel(name);
const box = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const note = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const plus = (page: Page) => button(page, "Ny händelse");

async function openAsAnna({ page, context }: { page: Page; context: BrowserContext }, { change = true } = {}) {
  const anna = await logIn(context, "anna", "adult");
  await grantCalendar(anna.id, { change });
  await page.goto("/kalender");
  return anna;
}

test("an event is added from the round +, and every open Kalender shows it", async ({ page, context, google, browser }) => {
  google.events = [timed("Simskola", 1, "10:00", "11:00")];
  await page.clock.install();
  await openAsAnna({ page, context });
  const other = await browser.newContext();
  const bo = await logIn(other, "bo", "child");
  await grantCalendar(bo.id);
  const theirs = await other.newPage();
  await theirs.clock.install();
  await theirs.goto(new URL("/kalender", page.url()).href);
  await expect(plus(theirs)).toBeVisible();

  // After the last event in Tab order.
  await card(page, "Simskola").focus();
  await page.keyboard.press("Tab");
  await expect(plus(page)).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(field(page, "Titel")).toBeFocused();
  await expect(field(page, "Titel")).toHaveValue("");
  await expect(form(page).getByRole("switch", { name: "Heldag" })).not.toBeChecked();
  await expect(field(page, "Upprepas")).toHaveValue("none");
  await expect(field(page, "Plats")).toHaveValue("");
  await expect(field(page, "Anteckningar")).toHaveValue("");
  const from = await part(page, "Börjar", "Tid").inputValue();
  expect(from).toMatch(/^\d\d:00$/);
  const later = (hours: number) => `${String((Number(from.slice(0, 2)) + hours) % 24).padStart(2, "0")}:00`;
  await expect(part(page, "Slutar", "Tid")).toHaveValue(later(1));

  // Slutar follows Börjar, keeping the length.
  await part(page, "Börjar", "Datum").fill(addDays(todayIso(), 2));
  await part(page, "Börjar", "Tid").fill("10:00");
  await expect(part(page, "Slutar", "Datum")).toHaveValue(addDays(todayIso(), 2));
  await expect(part(page, "Slutar", "Tid")).toHaveValue("11:00");
  await form(page).getByRole("switch", { name: "Heldag" }).click();
  await expect(form(page).getByLabel("Tid")).toHaveCount(0);
  await form(page).getByRole("switch", { name: "Heldag" }).click();

  // A title is needed.
  await button(page, "Lägg till").click();
  await expect(form(page).getByText("Skriv vad som händer.")).toBeVisible();
  await expect(field(page, "Titel")).toHaveAttribute("aria-invalid", "true");
  await expect(field(page, "Titel")).toBeFocused();
  await field(page, "Titel").fill("Fika med farmor");
  await expect(form(page).getByText("Skriv vad som händer.")).toHaveCount(0);

  await part(page, "Slutar", "Tid").fill("09:00");
  await expect(form(page).getByText("Slutar innan den börjar.")).toBeVisible();
  await button(page, "Lägg till").click();
  await expect(form(page)).toBeVisible();
  expect(google.writes).toEqual([]);
  await part(page, "Slutar", "Tid").fill("11:00");

  let release = () => {};
  google.hold = new Promise<void>((resolve) => (release = resolve));
  await button(page, "Lägg till").click();
  await expect(button(page, "Lägger till…")).toBeDisabled();
  await expect(button(page, "Avbryt")).toBeDisabled();
  await expect(button(page, "Stäng")).toBeDisabled();
  await expect(field(page, "Titel")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(form(page)).toBeVisible();
  release();

  await expect(note(page, "Fika med farmor är tillagd")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(plus(page)).toBeFocused();
  const made = page.getByRole("main").locator("li", { hasText: "Fika med farmor" });
  await expect(made).toContainText("10:00–11:00");
  await expect(made).toHaveAttribute("data-added", "true");
  // The outline goes after a few seconds, which the clock is moved past.
  await page.clock.fastForward(3_000);
  await expect(made).not.toHaveAttribute("data-added");
  expect(google.writes).toMatchObject([{ method: "POST", body: { summary: "Fika med farmor" } }]);
  await afterNextLook(theirs, () => expect(card(theirs, "Fika med farmor")).toBeVisible({ timeout: 1_000 }));

  // Its creator can change and remove it at once.
  await card(page, "Fika med farmor").click();
  await expect(button(page, "Ändra")).toBeVisible();
  await expect(button(page, "Ta bort")).toBeVisible();
  await other.close();
});

test("a repeating event far away says from when it shows", { tag: RUN_ONCE }, async ({ page, context, google }) => {
  await openAsAnna({ page, context });
  await expect(page.getByRole("heading", { name: "Inget i kalendern" })).toBeVisible();
  await plus(page).click();
  const day = addDays(todayIso(), 60);
  await field(page, "Titel").fill("Midsommar");
  await part(page, "Börjar", "Datum").fill(day);
  await field(page, "Upprepas").selectOption("yearly");
  await button(page, "Lägg till").click();

  await expect(note(page, addedNote("Midsommar", day, todayIso()))).toContainText("Den syns här från");
  await expect(page.getByRole("heading", { name: "Inget i kalendern" })).toBeVisible();
  expect(google.writes).toMatchObject([{ method: "POST", body: { recurrence: ["RRULE:FREQ=YEARLY"] } }]);
});

test("leaving a filled-in form asks first, and a failure keeps it", async ({ page, context, google }) => {
  await openAsAnna({ page, context });
  for (const leave of [() => button(page, "Avbryt").click(), () => page.keyboard.press("Escape")]) {
    await plus(page).click();
    await leave();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(plus(page)).toBeFocused();
  }

  await plus(page).click();
  await field(page, "Titel").fill("Fika");
  google.refusesWrites = true;
  await button(page, "Lägg till").click();
  await expect(note(page, "Det gick inte att spara. Försök igen.")).toBeVisible();
  await expect(field(page, "Titel")).toHaveValue("Fika");

  const asked = box(page, "Släng händelsen?");
  for (const leave of [
    () => button(page, "Stäng").click(),
    () => button(page, "Avbryt").click(),
    () => page.keyboard.press("Escape"),
    () => page.mouse.click(5, 5),
  ]) {
    await leave();
    await expect(asked).toContainText("Det du har fyllt i sparas inte.");
    await expect(button(page, "Fortsätt fylla i")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(asked).toHaveCount(0);
    await expect(field(page, "Titel")).toHaveValue("Fika");
  }
  await page.keyboard.press("Escape");
  await button(page, "Släng").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(plus(page)).toBeFocused();
  expect(google.writes).toEqual([]);
});

/** Google's page stands in for itself: the person declines or agrees. */
async function standInForConsent(page: Page, userId: string) {
  const origin = new URL(page.url()).origin;
  const consent = { agree: false };
  let back = { callbackURL: "", errorCallbackURL: "" };
  page.on("request", (request) => {
    if (request.url().endsWith("/api/auth/link-social")) back = request.postDataJSON() as typeof back;
  });
  await page.route("https://accounts.google.com/**", async (route) => {
    if (consent.agree) await allowCalendarChange(userId);
    const to = new URL(consent.agree ? back.callbackURL : `${back.errorCallbackURL}?error=access_denied`, origin);
    await route.fulfill({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(to.href)})</script>` });
  });
  return consent;
}

test("someone who only reads is asked when pressing +", async ({ page, context, google }) => {
  google.events = [timed("Simskola", 1, "10:00", "11:00")];
  const anna = await openAsAnna({ page, context }, { change: false });
  await expect(page.getByRole("heading", { name: "Lägg till och ändra händelser här" })).toBeVisible();
  const consent = await standInForConsent(page, anna.id);

  await plus(page).click();
  const asked = box(page, "Ge Hemmafix rätt att ändra");
  await expect(asked).toContainText(
    "För att lägga till, ändra eller ta bort händelser behöver Hemmafix få ändra i familjekalendern. Du godkänner det hos Google.",
  );
  await expect(button(page, "Avbryt")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(plus(page)).toBeFocused();

  await plus(page).click();
  await button(page, "Fortsätt till Google").click();
  await page.waitForURL(/\/kalender\?error/);
  await expect(card(page, "Simskola")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  consent.agree = true;
  await plus(page).click();
  await button(page, "Fortsätt till Google").click();
  await expect(form(page)).toBeVisible();
  await expect(field(page, "Titel")).toHaveValue("");
  await expect(field(page, "Titel")).toBeFocused();
  await expect(page).toHaveURL(/\/kalender$/);

  // A reload shows the list, with no sheet open.
  await page.reload();
  await expect(card(page, "Simskola")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a right withdrawn while filling in is asked for again, keeping what was typed", async ({ page, context, google }) => {
  const anna = await openAsAnna({ page, context });
  await plus(page).click();
  await field(page, "Titel").fill("Fika");
  await field(page, "Plats").fill("Hemma");
  google.changeWithdrawn = true;
  await button(page, "Lägg till").click();
  const asked = box(page, "Ge Hemmafix rätt att ändra");
  await expect(asked).toBeVisible();

  const consent = await standInForConsent(page, anna.id);
  consent.agree = true;
  google.changeWithdrawn = false;
  await button(page, "Fortsätt till Google").click();
  await expect(field(page, "Titel")).toHaveValue("Fika");
  await expect(field(page, "Plats")).toHaveValue("Hemma");
  await button(page, "Lägg till").click();
  await expect(note(page, "Fika är tillagd")).toBeVisible();
});

test("there is no + without a family calendar", { tag: RUN_ONCE }, async ({ page, context, google }) => {
  google.hasFamilyCalendar = false;
  await openAsAnna({ page, context });
  await expect(page.getByRole("heading", { name: "Ingen familjekalender hittades" })).toBeVisible();
  await expect(plus(page)).toHaveCount(0);
});

test("at 320px the form fits, with its buttons in view", { tag: RUN_ONCE }, async ({ page, context, google }) => {
  google.events = [];
  const long = "EttMycketLångtOrdUtanMellanslagSomMåsteBrytasEllerRullas";
  await page.setViewportSize({ width: 320, height: 560 });
  await openAsAnna({ page, context });
  await plus(page).click();
  await field(page, "Titel").fill(long);
  await field(page, "Upprepas").selectOption("custom");
  await expect(button(page, "Lägg till")).toBeInViewport();
  await expect(button(page, "Avbryt")).toBeInViewport();
  expect(await form(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button(page, "Lägg till").click();
  await expect(note(page, `${long} är tillagd`)).toBeVisible();
  expect(await note(page, long).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("the + stays at the lower right also when the calendar is empty", async ({ page, context, google }) => {
  google.events = [];
  await openAsAnna({ page, context });
  await expect(page.getByRole("heading", { name: "Inget i kalendern" })).toBeVisible();
  const button = (await plus(page).boundingBox())!;
  const column = (await page.getByRole("main").boundingBox())!;
  const bar = await page.getByRole("navigation", { name: "Delar" }).boundingBox();
  const height = page.viewportSize()!.height;
  // On a phone the parts are a bar along the bottom, which the + sits above.
  const floor = bar && bar.y > height / 2 ? bar.y : height;
  expect(floor - (button.y + button.height)).toBeLessThanOrEqual(24);
  expect(button.y + button.height).toBeLessThanOrEqual(floor);
  expect(column.x + column.width - (button.x + button.width)).toBeLessThanOrEqual(24);
});

for (const [state, title] of [
  ["down", "Kunde inte hämta kalendern"],
  ["withdrawn", "Se familjens kalender här"],
] as const) {
  test(`there is no + under "${title}"`, { tag: RUN_ONCE }, async ({ page, context, google }) => {
    google[state] = true;
    await openAsAnna({ page, context });
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(plus(page)).toHaveCount(0);
  });
}

for (const [where, days, from] of [
  ["above", 0, "bottom"],
  ["below", 9, "top"],
  // The last card: the page ends below it.
  ["after all of", 13, "top"],
] as const) {
  test(`a new event ${where} what is shown is scrolled fully into view`, async ({ page, context, google }) => {
    google.events = Array.from({ length: 12 }, (_, i) => timed(`Träning ${i + 1}`, i + 1, "10:00", "11:00"));
    await openAsAnna({ page, context });
    await expect(card(page, "Träning 12")).toBeVisible();
    if (from === "bottom") {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(page.getByRole("button", { name: "Kalender, till toppen" })).toBeVisible();
    }
    await plus(page).click();
    await field(page, "Titel").fill("Fika med farmor");
    // Today keeps the default time.
    if (days) await part(page, "Börjar", "Datum").fill(addDays(todayIso(), days));
    await button(page, "Lägg till").click();

    const made = page.getByRole("main").locator("li[data-added]");
    await expect(made).toContainText("Fika med farmor");
    // The header's foot, and the top of what lies along the bottom: the +.
    await expect(async () => {
      const header = (await page.locator("[data-bar-body]").boundingBox())!;
      const foot = (await plus(page).boundingBox())!;
      const box = (await made.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(header.y + header.height);
      expect(box.y + box.height).toBeLessThanOrEqual(foot.y);
    }).toPass({ timeout: 2_000 });

    // Nor does the note, once it has slid in, lie over the card.
    const shown = note(page, "Fika med farmor");
    await shown.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const over = (await shown.boundingBox())!;
    const box = (await made.boundingBox())!;
    expect(box.y + box.height <= over.y || box.y >= over.y + over.height).toBe(true);
  });
}
