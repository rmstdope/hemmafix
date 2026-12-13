// The creator changes or removes an event from its sheet in Kalender, and is first asked for the
// right to. Google is the stand-in of e2e/support/google.ts.
import type { BrowserContext, Page, Request } from "@playwright/test";
import { addDays, todayIso } from "../src/lib/dates";
import { standInForConsent } from "./support/consent";
import { grantCalendar, logIn } from "./support/family";
import { startGoogle, timed, type GoogleEvent } from "./support/google";
import { afterNextLook } from "./support/look";
import { RUN_ONCE } from "./support/tags";
import { expect, test as base } from "./support/test";

const test = base.extend<{ google: Awaited<ReturnType<typeof startGoogle>> }>({
  google: async ({}, provide) => {
    const google = await startGoogle();
    await provide(google);
    await google.close();
  },
});

const card = (page: Page, title: string) => page.getByRole("main").getByRole("button", { name: title });
const sheet = (page: Page) => page.getByRole("dialog").first();
const box = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const field = (page: Page, name: string) => sheet(page).getByLabel(name, { exact: true });
const part = (page: Page, group: "Börjar" | "Slutar", name: "Datum" | "Tid") =>
  sheet(page).getByRole("group", { name: group, exact: true }).getByLabel(name);
const note = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const dot = (page: Page) => page.getByRole("navigation", { name: "Delar" }).locator("[data-calendar-dot]");
const invitation = (page: Page) => page.getByRole("heading", { name: "Lägg till och ändra händelser här" });

/** An event Anna created. */
const mine = (title = "Simskola", from = "10:00", to = "11:00"): GoogleEvent => ({
  ...timed(title, 1, from, to, "Badet"),
  creator: { email: "anna@e2e.test" },
});

/** The next change or removal the page sends to the server. */
const sentWrite = (page: Page) =>
  page.waitForRequest((request) => request.method() === "POST" && request.headers()["next-action"] !== undefined);

/** Sends the same server call again, as whoever is logged in on `from`, and gives the answer. */
async function callAs(from: Page, sent: Request) {
  const headers = await sent.allHeaders();
  const answer = await from.context().request.post(sent.url(), {
    headers: Object.fromEntries(
      ["accept", "content-type", "next-action", "next-router-state-tree", "origin"].flatMap((name) =>
        headers[name] ? [[name, headers[name]]] : [],
      ),
    ),
    data: sent.postData()!,
  });
  return answer.text();
}

/** Sundays or whatever weekday tomorrow is, with a guest. */
function weekly() {
  // An id of its own: the app keeps a series' rule for minutes, past the test that gave it.
  const id = `serie${crypto.randomUUID().replaceAll("-", "")}`;
  const event: GoogleEvent = {
    ...mine(),
    id: `${id}_1`,
    recurringEventId: id,
    attendees: [{ email: "lisa@exempel.se", displayName: "Lisa" }],
  };
  event.originalStartTime = event.start;
  const first = { dateTime: `${addDays(todayIso(), -13)}T10:00:00+01:00` };
  const series = { id, recurrence: ["RRULE:FREQ=WEEKLY"], start: first, end: first, creator: event.creator };
  return { event, series };
}

async function openAsAnna({ page, context }: { page: Page; context: BrowserContext }, { change = true } = {}) {
  const anna = await logIn(context, "anna", "adult");
  await grantCalendar(anna.id, { change });
  await page.goto("/kalender");
  return anna;
}

test("only the creator gets ✏️ and 🗑️, between the title and ✕", async ({ page, context, google }) => {
  google.events = [mine(), { ...timed("Middag", 1, "17:00", "18:00"), creator: { email: "bo@e2e.test" } }];
  await openAsAnna({ page, context });

  await card(page, "Middag").click();
  await expect(sheet(page).getByRole("button")).toHaveCount(1);
  await button(page, "Stäng").click();

  await card(page, "Simskola").click();
  await expect(button(page, "Stäng")).toBeFocused();
  await expect(sheet(page).getByRole("button")).toHaveCount(3);
  await page.keyboard.press("Shift+Tab");
  await expect(button(page, "Ta bort")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(button(page, "Ändra")).toBeFocused();
  await expect(invitation(page)).toHaveCount(0);
  await expect(dot(page)).toHaveCount(0);
});

test("someone who only reads is asked, and Ändra is there on the way back", async ({ page, context, google }) => {
  google.events = [mine()];
  const anna = await openAsAnna({ page, context }, { change: false });
  await expect(invitation(page)).toBeVisible();
  await expect(
    page.getByText(
      "Ge Hemmafix rätt att ändra i familjekalendern, så kan du lägga till händelser och ändra eller ta bort det du själv har skapat.",
    ),
  ).toBeVisible();
  await expect(button(page, "Ge tillgång med Google")).toBeVisible();
  await expect(dot(page)).toBeVisible();
  // The list works underneath.
  await card(page, "Simskola").click();

  await button(page, "Ändra").click();
  const asked = box(page, "Ge Hemmafix rätt att ändra");
  await expect(asked).toContainText(
    "För att lägga till, ändra eller ta bort händelser behöver Hemmafix få ändra i familjekalendern. Du godkänner det hos Google.",
  );
  await expect(button(page, "Avbryt")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(asked).toHaveCount(0);
  await expect(button(page, "Ändra")).toBeFocused();
  await expect(sheet(page)).toContainText("Badet");

  // First the person declines at Google, then agrees.
  const origin = new URL(page.url()).origin;
  const consent = await standInForConsent(page, anna.id);
  await button(page, "Ändra").click();
  await button(page, "Fortsätt till Google").click();
  await page.waitForURL(`${origin}/kalender`);
  await expect(page.getByRole("dialog", { name: "Simskola" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(invitation(page)).toBeVisible();

  consent.agree = true;
  await button(page, "Ändra").click();
  await button(page, "Fortsätt till Google").click();
  await expect(page.getByRole("dialog", { name: "Ändra händelse" })).toBeVisible();
  await expect(field(page, "Titel")).toHaveValue("Simskola");
  await expect(field(page, "Titel")).toBeFocused();
  await expect(page).toHaveURL(`${origin}/kalender`);
  await expect(invitation(page)).toHaveCount(0);
  await expect(dot(page)).toHaveCount(0);

  // A reload shows the list, with no sheet open.
  await page.reload();
  await expect(card(page, "Simskola")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

// The rest of the round trip is the one above; only what opens after agreeing differs.
test("after agreeing, Ta bort comes back to its question", async ({ page, context, google }) => {
  google.events = [mine()];
  const anna = await openAsAnna({ page, context }, { change: false });
  await card(page, "Simskola").click();
  const consent = await standInForConsent(page, anna.id);
  consent.agree = true;

  await button(page, "Ta bort").click();
  await button(page, "Fortsätt till Google").click();
  await expect(box(page, "Ta bort Simskola?")).toBeVisible();
  await expect(button(page, "Avbryt")).toBeFocused();
  await expect(page).toHaveURL(/\/kalender$/);
});

test("an event is changed in the sheet, and every open Kalender shows it", { tag: RUN_ONCE }, async ({ page, context, google, browser }) => {
  google.events = [mine()];
  await openAsAnna({ page, context });
  const other = await browser.newContext();
  const bo = await logIn(other, "bo", "child");
  await grantCalendar(bo.id);
  const theirs = await other.newPage();
  await theirs.clock.install();
  await theirs.goto(new URL("/kalender", page.url()).href);
  await expect(card(theirs, "Simskola")).toBeVisible();

  await card(page, "Simskola").click();
  await button(page, "Ändra").click();
  await expect(page.getByRole("dialog", { name: "Ändra händelse" })).toBeVisible();
  await expect(field(page, "Titel")).toBeFocused();
  await expect(field(page, "Titel")).toHaveValue("Simskola");
  await expect(part(page, "Börjar", "Datum")).toHaveValue(addDays(todayIso(), 1));
  await expect(part(page, "Börjar", "Tid")).toHaveValue("10:00");
  await expect(part(page, "Slutar", "Tid")).toHaveValue("11:00");
  await expect(field(page, "Upprepas")).toHaveValue("none");
  await expect(field(page, "Plats")).toHaveValue("Badet");
  await expect(field(page, "Anteckningar")).toHaveValue("");
  await expect(button(page, "Ändra")).toHaveCount(0);

  await sheet(page).getByRole("switch", { name: "Heldag" }).click();
  await expect(sheet(page).getByLabel("Tid")).toHaveCount(0);
  await sheet(page).getByRole("switch", { name: "Heldag" }).click();

  // Ends before it starts.
  await part(page, "Slutar", "Tid").fill("09:00");
  await expect(sheet(page).getByText("Slutar innan den börjar.")).toBeVisible();
  await expect(part(page, "Slutar", "Tid")).toHaveAttribute("aria-invalid", "true");
  await button(page, "Spara").click();
  await expect(page.getByRole("dialog", { name: "Ändra händelse" })).toBeVisible();
  expect(google.writes).toEqual([]);
  await part(page, "Slutar", "Tid").fill("12:00");

  await field(page, "Titel").fill("Innebandy");
  // Google is slow: nothing can be pressed meanwhile.
  let release = () => {};
  google.hold = new Promise<void>((resolve) => (release = resolve));
  const sent = sentWrite(page);
  await button(page, "Spara").click();
  await expect(button(page, "Spara")).toBeDisabled();
  await expect(button(page, "Spara")).toBeFocused();
  await expect(button(page, "Avbryt")).toBeDisabled();
  await expect(button(page, "Stäng")).toBeDisabled();
  await expect(field(page, "Titel")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  release();

  await expect(note(page, "Ändringen är sparad")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Innebandy" })).toContainText("10:00–12:00");
  await expect(button(page, "Ändra")).toBeFocused();
  expect(google.writes).toMatchObject([{ method: "PATCH", sendUpdates: "all", body: { summary: "Innebandy" } }]);
  await button(page, "Stäng").click();
  await expect(card(page, "Innebandy")).toContainText("10:00–12:00");
  await afterNextLook(theirs, () => expect(card(theirs, "Innebandy")).toBeVisible({ timeout: 1_000 }));

  // Bo did not create it: Anna's very call, sent as him, changes nothing.
  expect(await callAs(theirs, await sent)).toContain('"result":"failed"');
  expect(google.writes).toHaveLength(1);
  await other.close();
});

test("a repeating event asks which times, and tells that the guests get a mail", async ({ page, context, google }) => {
  const { event, series } = weekly();
  google.events = [event];
  google.series = [series];
  await openAsAnna({ page, context });
  await card(page, "Simskola").click();
  await button(page, "Ändra").click();
  await expect(field(page, "Upprepas")).toHaveValue("weekly");
  await field(page, "Titel").fill("Innebandy");
  await button(page, "Spara").click();

  const asked = box(page, "Spara ändringen?");
  await expect(asked).toContainText("Simskola upprepas.");
  await expect(asked).toContainText("Gästerna får ett mejl från Google om ändringen.");
  await expect(asked.getByRole("radio")).toHaveCount(3);
  await expect(asked.getByRole("radio", { name: "Den här gången" })).toBeChecked();
  await expect(button(page, "Avbryt").last()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(asked).toHaveCount(0);
  await expect(field(page, "Titel")).toHaveValue("Innebandy");

  // A new rule cannot be given to one time alone.
  await field(page, "Upprepas").selectOption({ label: "Varje dag" });
  await button(page, "Spara").click();
  await expect(asked.getByRole("radio")).toHaveCount(2);
  await expect(asked.getByRole("radio", { name: "Den här och alla som kommer efter" })).toBeChecked();
  await asked.getByRole("radio", { name: "Alla gånger" }).check();
  // Refused: the box closes, and the sheet's Spara has the focus, to press again.
  let release = () => {};
  google.hold = new Promise<void>((resolve) => (release = resolve));
  google.refusesWrites = true;
  await asked.getByRole("button", { name: "Spara" }).click();
  await expect(asked.getByRole("button", { name: "Spara" })).toBeDisabled();
  release();
  await expect(note(page, "Det gick inte att spara. Försök igen.")).toBeVisible();
  await expect(asked).toHaveCount(0);
  await expect(button(page, "Spara")).toBeFocused();

  google.refusesWrites = false;
  await page.keyboard.press("Enter");
  await asked.getByRole("radio", { name: "Alla gånger" }).check();
  await asked.getByRole("button", { name: "Spara" }).click();

  await expect(note(page, "Ändringen är sparad")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Innebandy" })).toContainText("Varje dag");
  expect(google.writes).toMatchObject([
    { method: "PATCH", id: series.id, body: { summary: "Innebandy", recurrence: ["RRULE:FREQ=DAILY"] } },
  ]);
});

test("an own rule is set with Anpassad…, and read back in words", async ({ page, context, google }) => {
  google.events = [mine()];
  await openAsAnna({ page, context });
  await card(page, "Simskola").click();
  await button(page, "Ändra").click();

  await field(page, "Upprepas").selectOption({ label: "Anpassad…" });
  await field(page, "Antal").fill("2");
  await expect(field(page, "Enhet")).toHaveValue("week");
  const days = sheet(page).getByRole("group", { name: "Veckodagar" });
  await expect(days.getByRole("button")).toHaveText(["M", "T", "O", "T", "F", "L", "S"]);
  await expect(days.getByRole("button", { pressed: true })).toHaveCount(1);
  // The only chosen day stays.
  await days.getByRole("button", { pressed: true }).click();
  await expect(days.getByRole("button", { pressed: true })).toHaveCount(1);
  const ends = sheet(page).getByRole("combobox", { name: "Slutar" });
  await ends.selectOption("count");
  await expect(ends.locator("option:checked")).toHaveText("Efter 10 gånger");
  await field(page, "Gånger").fill("3");
  await button(page, "Spara").click();

  const weekday = new Intl.DateTimeFormat("sv-SE", { weekday: "long", timeZone: "UTC" }).format(
    new Date(`${addDays(todayIso(), 1)}T00:00:00Z`),
  );
  await expect(note(page, "Ändringen är sparad")).toBeVisible();
  await expect(sheet(page)).toContainText(`Varannan ${weekday}, 3 gånger`);
});

test("a rule the form cannot show is left as it is", async ({ page, context, google }) => {
  const { event, series } = weekly();
  google.events = [event];
  google.series = [{ ...series, recurrence: ["RRULE:FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1"] }];
  await openAsAnna({ page, context });
  await card(page, "Simskola").click();
  await button(page, "Ändra").click();

  await expect(sheet(page).getByText("Återkommande", { exact: true })).toBeVisible();
  await expect(sheet(page).getByText("Ändras i Google Kalender", { exact: true })).toBeVisible();
  await expect(sheet(page).getByRole("combobox")).toHaveCount(0);
});

test("leaving the form asks only when something was changed", async ({ page, context, google }) => {
  google.events = [mine()];
  await openAsAnna({ page, context });
  await card(page, "Simskola").click();

  await button(page, "Ändra").click();
  await button(page, "Avbryt").click();
  await expect(page.getByRole("dialog", { name: "Simskola" })).toBeVisible();
  await expect(button(page, "Ändra")).toBeFocused();

  await button(page, "Ändra").click();
  await field(page, "Titel").fill("Annat");
  const ways: (() => Promise<void>)[] = [
    () => button(page, "Stäng").click(),
    () => button(page, "Avbryt").click(),
    () => page.keyboard.press("Escape"),
    () => page.mouse.click(5, 5),
  ];
  const asked = box(page, "Släng ändringarna?");
  for (const leave of ways) {
    await leave();
    await expect(asked).toContainText("Det du har ändrat sparas inte.");
    await expect(button(page, "Fortsätt ändra")).toBeFocused();
    // Esc is "Fortsätt ändra", also when pressed again and again.
    await page.keyboard.press("Escape");
    await expect(asked).toHaveCount(0);
    await expect(field(page, "Titel")).toHaveValue("Annat");
  }

  await page.keyboard.press("Escape");
  await button(page, "Släng").click();
  await expect(page.getByRole("dialog", { name: "Simskola" })).toBeVisible();
  await expect(button(page, "Ändra")).toBeFocused();
  expect(google.writes).toEqual([]);
});

test("a save that fails keeps what was typed; a deleted event says so", async ({ page, context, google }) => {
  google.events = [mine()];
  await openAsAnna({ page, context });
  await card(page, "Simskola").click();
  await button(page, "Ändra").click();
  await field(page, "Titel").fill("Innebandy");

  google.refusesWrites = true;
  await button(page, "Spara").click();
  await expect(note(page, "Det gick inte att spara. Försök igen.")).toBeVisible();
  await expect(field(page, "Titel")).toHaveValue("Innebandy");
  await expect(button(page, "Spara")).toBeFocused();
  await expect(button(page, "Spara")).toBeEnabled();

  google.refusesWrites = false;
  google.events = [];
  await button(page, "Spara").click();
  await expect(sheet(page).getByText("Händelsen är borttagen")).toBeVisible();
  await expect(button(page, "Ändra")).toHaveCount(0);
});

test("a save or removal confirmed in a box that fails gives the opening button focus again", async ({ page, context, google }) => {
  const { event, series } = weekly();
  google.events = [event];
  google.series = [series];
  google.refusesWrites = true;
  await openAsAnna({ page, context });
  await card(page, "Simskola").click();

  await button(page, "Ta bort").click();
  await box(page, "Ta bort Simskola?").getByRole("button", { name: "Ta bort" }).click();
  await expect(note(page, "Det gick inte att spara. Försök igen.")).toBeVisible();
  await expect(button(page, "Ta bort")).toBeFocused();

  await button(page, "Ändra").click();
  await field(page, "Titel").fill("Innebandy");
  await button(page, "Spara").click();
  const asked = box(page, "Spara ändringen?");
  await asked.getByRole("button", { name: "Spara" }).click();
  await expect(asked).toHaveCount(0);
  await expect(button(page, "Spara")).toBeFocused();
  await expect(field(page, "Titel")).toHaveValue("Innebandy");
});

test("a right to change that was withdrawn is asked for again", async ({ page, context, google }) => {
  google.events = [mine()];
  await openAsAnna({ page, context });
  await card(page, "Simskola").click();
  await button(page, "Ändra").click();
  await field(page, "Titel").fill("Innebandy");

  // The token in hand is good for minutes yet: it is the write that Google refuses.
  google.changeWithdrawn = true;
  await button(page, "Spara").click();

  await expect(box(page, "Ge Hemmafix rätt att ändra")).toBeVisible();
  await button(page, "Avbryt").last().click();
  await expect(field(page, "Titel")).toHaveValue("Innebandy");
  await expect(invitation(page)).toBeVisible();
  await expect(dot(page)).toBeVisible();
  expect(google.writes).toEqual([]);
});

test("removing asks first, and takes the event away everywhere", async ({ page, context, google, browser }) => {
  const { event, series } = weekly();
  const dinner = mine("Middag", "17:00", "18:00");
  google.events = [event, dinner];
  google.series = [series];
  await openAsAnna({ page, context });

  await card(page, "Simskola").click();
  await button(page, "Ta bort").click();
  const asked = box(page, "Ta bort Simskola?");
  await expect(asked).toContainText("Händelsen tas bort ur familjekalendern i Google, för hela familjen.");
  await expect(asked).toContainText("Gästerna får ett mejl från Google om det.");
  await expect(asked.getByRole("radio")).toHaveCount(3);
  await expect(asked.getByRole("radio", { name: "Den här gången" })).toBeChecked();
  await expect(button(page, "Avbryt")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button(page, "Ta bort")).toBeFocused();
  expect(google.writes).toEqual([]);
  await button(page, "Stäng").click();

  await card(page, "Middag").click();
  await button(page, "Ta bort").click();
  const one = box(page, "Ta bort Middag?");
  await expect(one.getByRole("radio")).toHaveCount(0);
  await expect(one).not.toContainText("Gästerna");
  let release = () => {};
  google.hold = new Promise<void>((resolve) => (release = resolve));
  const sent = sentWrite(page);
  await one.getByRole("button", { name: "Ta bort" }).click();
  await expect(one.getByRole("button", { name: "Tar bort…" })).toBeDisabled();
  await expect(one.getByRole("button", { name: "Avbryt" })).toBeDisabled();
  release();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(note(page, "Middag är borttagen")).toBeVisible();
  await expect(card(page, "Middag")).toHaveCount(0);
  await expect(card(page, "Simskola")).toBeVisible();
  expect(google.writes).toMatchObject([{ method: "DELETE", sendUpdates: "all" }]);

  // Bo did not create it: with the event there again, Anna's very call, sent as him, removes nothing.
  google.events = [event, dinner];
  const other = await browser.newContext();
  const bo = await logIn(other, "bo", "child");
  await grantCalendar(bo.id);
  expect(await callAs(await other.newPage(), await sent)).toContain('"result":"failed"');
  expect(google.writes).toHaveLength(1);
  await other.close();
});

test("at 320px a long event's form fits, with its buttons in view", { tag: RUN_ONCE }, async ({ page, context, google }) => {
  const long = "EttMycketLångtOrdUtanMellanslagSomMåsteBrytasEllerRullas";
  google.events = [{ ...mine(`Farmor fyller 70 ${long}`), location: long, description: `${long}\n`.repeat(20) }];
  await page.setViewportSize({ width: 320, height: 560 });
  await openAsAnna({ page, context });
  await card(page, "Farmor").click();
  await button(page, "Ändra").click();
  await field(page, "Upprepas").selectOption("custom");

  await expect(button(page, "Spara")).toBeInViewport();
  await expect(button(page, "Avbryt")).toBeInViewport();
  const fits = () => sheet(page).evaluate((el) => el.scrollWidth <= el.clientWidth);
  expect(await fits()).toBe(true);
  // Each date and time pair sits side by side.
  const date = await part(page, "Börjar", "Datum").boundingBox();
  const time = await part(page, "Börjar", "Tid").boundingBox();
  expect(time!.y).toBe(date!.y);
  await field(page, "Anteckningar").scrollIntoViewIfNeeded();
  await expect(button(page, "Spara")).toBeInViewport();

  await field(page, "Titel").fill(`Ny ${long}`);
  await button(page, "Stäng").click();
  await button(page, "Släng").click();
  await button(page, "Ta bort").click();
  const asked = page.getByRole("dialog").last();
  expect(await asked.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});
