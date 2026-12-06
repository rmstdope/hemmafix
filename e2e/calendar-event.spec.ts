// The sheet that a card in Kalender opens: everything about the event.
import type { Locator, Page } from "@playwright/test";
import { addDays, todayIso } from "../src/lib/dates";
import { grantCalendar, logIn } from "./support/family";
import { allDay, startGoogle, timed, type GoogleEvent } from "./support/google";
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
const sheet = (page: Page) => page.getByRole("dialog");
const close = (page: Page) => sheet(page).getByRole("button", { name: "Stäng" });

const longDate = new Intl.DateTimeFormat("sv-SE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
/** The day `days` from today as the sheet writes it. */
function day(days: number) {
  const iso = addDays(todayIso(), days);
  const year = iso.slice(0, 4);
  return longDate.format(new Date(`${iso}T00:00:00Z`)) + (year === todayIso().slice(0, 4) ? "" : ` ${year}`);
}

const guests = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ email: `gast${i + 1}@exempel.se`, displayName: `Gäst ${i + 1}` }));

function swimming(): GoogleEvent {
  return {
    ...timed("Simskola", 1, "10:00", "11:00", "Valhallabadet, Valhallavägen 145, Stockholm"),
    description: "Ta med badmössa och handduk.<br>Schema: simskolan.se/hosten",
    recurringEventId: "simserien",
    creator: { email: "anna@e2e.test" },
    attendees: [
      { email: "anna@e2e.test", displayName: "Annie", responseStatus: "accepted" },
      { email: "bo@e2e.test", responseStatus: "tentative" },
      { email: "lisa@exempel.se", displayName: "Lisa Berg", responseStatus: "declined" },
      { email: "per.holm@exempel.se", responseStatus: "needsAction" },
    ],
  };
}
const weekly = { id: "simserien", recurrence: ["RRULE:FREQ=WEEKLY"], start: { date: addDays(todayIso(), 1) } };
const weekday = () => day(1).split(" ")[0];

test("a tap on a card shows everything about the event", async ({ page, context, google, isMobile }) => {
  google.events = [swimming()];
  google.series = [weekly];
  await logIn(context, "bo", "child");
  const anna = await logIn(context, "anna", "adult");
  await grantCalendar(anna.id);
  await page.goto("/kalender");
  await expect(sheet(page)).toHaveCount(0);

  await card(page, "Simskola").click();

  await expect(page.getByRole("dialog", { name: "Simskola" })).toBeVisible();
  await expect(close(page)).toBeFocused();
  await expect(sheet(page).getByText(day(1), { exact: true })).toBeVisible();
  await expect(sheet(page).getByText("10:00–11:00", { exact: true })).toBeVisible();

  const place = sheet(page).getByRole("link", { name: "Valhallabadet" });
  const query = encodeURIComponent("Valhallabadet, Valhallavägen 145, Stockholm");
  // The phone project is an Android phone; the computer gets Google Maps in a new tab.
  await expect(place).toHaveAttribute(
    "href",
    isMobile ? `geo:0,0?q=${query}` : `https://www.google.com/maps/search/?api=1&query=${query}`,
  );
  if (!isMobile) await expect(place).toHaveAttribute("target", "_blank");
  await expect(sheet(page).getByText("Valhallavägen 145, Stockholm", { exact: true })).toBeVisible();

  await expect(sheet(page).getByText("Ta med badmössa och handduk.")).toHaveText(
    "Ta med badmössa och handduk.\nSchema: simskolan.se/hosten",
    { useInnerText: true },
  );
  const schedule = sheet(page).getByRole("link", { name: "simskolan.se/hosten" });
  await expect(schedule).toHaveAttribute("href", "https://simskolan.se/hosten");
  await expect(schedule).toHaveAttribute("target", "_blank");

  await expect(sheet(page).getByText(`Varje ${weekday()}`, { exact: true })).toBeVisible();
  await expect(sheet(page).getByText("Inbjudna (4)", { exact: true })).toBeVisible();
  await expect(sheet(page).getByRole("listitem")).toHaveText([
    "AnnaKommer",
    "BoKanske",
    "Lisa BergKommer inte",
    "per.holm@exempel.seHar inte svarat",
  ]);
  await expect(sheet(page).getByText("Skapad av Anna", { exact: true })).toBeVisible();
  // Nothing to type in until ✏️ is pressed. Anna made it, so she has ✏️ and 🗑️ beside ✕.
  await expect(sheet(page).locator("input, textarea, select")).toHaveCount(0);
  await expect(sheet(page).getByRole("button")).toHaveCount(3);

  await page.reload();
  await expect(card(page, "Simskola")).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
});

test("a child sees little to show, a long guest list, and any day of a long event", async ({ page, context, google }) => {
  google.events = [
    allDay("Fjällen", 1, 3),
    { ...allDay("Klassfest", 5), attendees: guests(28), creator: { displayName: "Lisa Berg" } },
    { ...timed(undefined, 6, "12:00", "13:00") },
    { ...timed("Slut", 0, "00:00", "00:01") },
  ];
  const me = await logIn(context, "bo", "child");
  await grantCalendar(me.id);
  await page.goto("/kalender");

  // Every day of an event over several days opens the same sheet.
  for (const nth of [0, 2]) {
    await card(page, "Fjällen").nth(nth).click();
    await expect(sheet(page).getByText(`${day(1)} – ${day(3)}`, { exact: true })).toBeVisible();
    await expect(sheet(page).getByText("Heldag", { exact: true })).toBeVisible();
    await close(page).click();
    await expect(card(page, "Fjällen").nth(nth)).toBeFocused();
  }

  await card(page, "(Ingen titel)").click();
  await expect(page.getByRole("dialog", { name: "(Ingen titel)" })).toBeVisible();
  // Only when: no place, notes, repeat, guests or creator.
  await expect(sheet(page).locator("[data-row]")).toHaveCount(1);
  await close(page).click();

  // A card that is dimmed because it has ended opens too.
  await card(page, "Slut").click();
  await expect(page.getByRole("dialog", { name: "Slut" })).toBeVisible();
  await close(page).click();

  await card(page, "Klassfest").click();
  await expect(sheet(page).getByText("Inbjudna (28)", { exact: true })).toBeVisible();
  await expect(sheet(page).getByText("Skapad av Lisa Berg", { exact: true })).toBeVisible();
  const invited = sheet(page).getByRole("listitem");
  await expect(invited).toHaveCount(5);
  await sheet(page).getByRole("button", { name: "Visa alla 28" }).click();
  await expect(invited).toHaveCount(28);
  await expect(invited.nth(5)).toBeFocused();
  await expect(sheet(page).getByRole("button", { name: /Visa alla/ })).toHaveCount(0);

  // Opened again, it is short again.
  await close(page).click();
  await card(page, "Klassfest").click();
  await expect(invited).toHaveCount(5);
});

const scrolled = (page: Page) => page.evaluate(() => window.scrollY);

test("closing the sheet leaves the list where it was and gives the card focus again", async ({ page, context, google }) => {
  google.events = Array.from({ length: 14 }, (_, i) => timed(`Träning ${i + 1}`, i + 1, "18:00", "19:00"));
  const me = await logIn(context, "anna", "adult");
  await grantCalendar(me.id);
  await page.goto("/kalender");

  const middle = card(page, "Träning 8");
  await middle.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const at = await scrolled(page);
  expect(at).toBeGreaterThan(0);

  const ways: (() => Promise<void>)[] = [
    () => close(page).click(),
    () => page.keyboard.press("Escape"),
    // Outside the sheet: it is in the middle or at the bottom, never at the very top corner.
    () => page.mouse.click(5, 5),
  ];
  for (const leave of ways) {
    await middle.click();
    await expect(sheet(page)).toBeVisible();
    // The page behind stays put.
    await page.mouse.move(5, 5);
    await page.mouse.wheel(0, 600);
    await leave();
    await expect(sheet(page)).toHaveCount(0);
    await expect(middle).toBeFocused();
    expect(await scrolled(page)).toBe(at);
  }
});

test("leaving Kalender with a sheet open leaves nothing of it behind", async ({ page, context, google }) => {
  google.events = Array.from({ length: 14 }, (_, i) => timed(`Träning ${i + 1}`, i + 1, "18:00", "19:00"));
  const me = await logIn(context, "anna", "adult");
  await grantCalendar(me.id);
  await page.goto("/");
  await page.getByRole("navigation", { name: "Delar" }).getByRole("link", { name: "Kalender" }).click();
  await card(page, "Träning 1 18:00").click();
  await expect(sheet(page)).toBeVisible();

  // The browser's own back button, which the sheet cannot cover.
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Uppgifter" })).toBeVisible();
  await expect(page.locator("html")).not.toHaveCSS("overflow", "hidden");
  await page.goForward();
  await expect(card(page, "Träning 14")).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  // Nor is focus moved there without being asked.
  await expect(card(page, "Träning 1 18:00")).not.toBeFocused();
  await page.mouse.wheel(0, 600);
  await expect.poll(() => scrolled(page)).toBeGreaterThan(0);
});

test("the cards and the sheet work from the keyboard", async ({ page, context, google }) => {
  google.events = [
    { ...swimming(), attendees: guests(6) },
    timed("Middag", 2, "17:00", "20:00"),
  ];
  google.series = [weekly];
  const me = await logIn(context, "anna", "adult");
  await grantCalendar(me.id);
  await page.goto("/kalender");

  await card(page, "Simskola").focus();
  await page.keyboard.press("Tab");
  await expect(card(page, "Middag")).toBeFocused();
  await page.keyboard.press("Shift+Tab");

  for (const key of ["Enter", "Space"]) {
    await page.keyboard.press(key);
    await expect(close(page)).toBeFocused();
    for (const next of [
      sheet(page).getByRole("link", { name: "Valhallabadet" }),
      sheet(page).getByRole("link", { name: "simskolan.se/hosten" }),
      sheet(page).getByRole("button", { name: "Visa alla 6" }),
    ]) {
      await page.keyboard.press("Tab");
      await expect(next).toBeFocused();
    }
    // Past the last, Tab never reaches the list behind.
    await page.keyboard.press("Tab");
    await expect(card(page, "Middag")).not.toBeFocused();
    await expect(card(page, "Simskola")).not.toBeFocused();
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(card(page, "Simskola")).toBeFocused();
  }
});

test("a change in Google shows in the open sheet, and so does a deletion", { tag: RUN_ONCE }, async ({ page, context, google }) => {
  const training = timed("Fotboll", 1, "18:00", "19:00", "Planen");
  google.events = [training];
  const me = await logIn(context, "anna", "adult");
  await grantCalendar(me.id);
  await page.clock.install();
  await page.goto("/kalender");
  await card(page, "Fotboll").click();
  await expect(sheet(page).getByText("Planen")).toBeVisible();

  // A Google that does not answer takes nothing from the open sheet.
  google.down = true;
  await afterNextLook(page, () => expect(page.getByRole("main").getByText("Kunde inte hämta kalendern")).toBeVisible({ timeout: 1_000 }));
  await expect(sheet(page).getByText("Planen")).toBeVisible();
  google.down = false;

  // Moved to another day, so the card that opened the sheet is drawn anew: focus goes to it.
  google.events = [{ ...timed("Fotboll", 3, "18:00", "19:00", "Planen"), id: training.id }];
  await afterNextLook(page, () => expect(sheet(page).getByText(day(3), { exact: true })).toBeVisible({ timeout: 1_000 }));
  await close(page).click();
  await expect(card(page, "Fotboll")).toBeFocused();
  await card(page, "Fotboll").click();

  // Moved past the days that are listed, which is a change and no deletion.
  google.events = [{ ...timed("Innebandy", 40, "18:00", "19:00", "Hallen"), id: training.id }];
  await afterNextLook(page, () => expect(page.getByRole("dialog", { name: "Innebandy" })).toBeVisible({ timeout: 1_000 }));
  await expect(sheet(page).getByText(day(40), { exact: true })).toBeVisible();
  await expect(sheet(page).getByText("Hallen")).toBeVisible();

  google.events = [];
  await afterNextLook(page, () => expect(sheet(page).getByText("Händelsen är borttagen", { exact: true })).toBeVisible({ timeout: 1_000 }));
  await expect(page.getByRole("dialog", { name: "Innebandy" })).toBeVisible();
  await expect(sheet(page).getByText("Någon tog bort den i Google Kalender.", { exact: true })).toBeVisible();
  await expect(sheet(page).getByText("Hallen")).toHaveCount(0);
  await sheet(page).locator("button", { hasText: "Stäng" }).click();
  await expect(sheet(page)).toHaveCount(0);
});

/** A finger moving down over `target`, far enough to close a sheet. */
async function swipeDown(page: Page, target: Locator) {
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const touch = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", points: { x: number; y: number }[]) =>
    touch.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  await send("touchStart", [{ x, y }]);
  for (const step of [30, 60, 100, 140]) await send("touchMove", [{ x, y: y + step }]);
  await send("touchEnd", []);
}

test("on a small phone everything wraps, scrolls inside the sheet, and a swipe closes it", { tag: RUN_ONCE }, async ({ page, context, google }) => {
  const word = "EttMycketLångtOrdUtanMellanslagSomMåsteBrytasFörAttRymmas";
  google.events = [
    {
      ...timed(`Kalas ${word}`, 1, "18:00", "22:00", `${word}, ${word}`),
      description: `${word}${word} https://exempel.se/${word}\n${"Rad\n".repeat(40)}`,
      attendees: [{ email: `${word}@exempel.se`, responseStatus: "needsAction" }],
      creator: { email: `${word}@exempel.se` },
    },
  ];
  const me = await logIn(context, "anna", "adult");
  await grantCalendar(me.id);
  await page.setViewportSize({ width: 320, height: 560 });
  await page.goto("/kalender");
  await card(page, "Kalas").click();
  await expect(sheet(page)).toBeVisible();

  const size = await sheet(page).evaluate((el) => ({
    height: el.getBoundingClientRect().height,
    scrolls: el.scrollHeight > el.clientHeight,
    wide: [el, ...el.querySelectorAll("*")].some((n) => n.scrollWidth > n.clientWidth + 1 && n.clientWidth > 0),
  }));
  expect(size.height).toBeLessThanOrEqual(560 * 0.92 + 1);
  expect(size.scrolls).toBe(true);
  expect(size.wide).toBe(false);

  await swipeDown(page, sheet(page).getByRole("heading"));
  await expect(sheet(page)).toHaveCount(0);
  expect(await scrolled(page)).toBe(0);
});
