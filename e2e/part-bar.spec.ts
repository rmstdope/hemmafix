// A part's header shrinks into a slim frosted bar that stays at the top while the page scrolls.
import type { Locator, Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { choreInstance, highFive, household } from "../src/db/schema";
import { addDays, todayIso } from "../src/lib/dates";
import { db, grantCalendar, logIn, logInWithChestTaken, seedChore, seedDone, seedList, seedRooms } from "./support/family";
import { filterSelect } from "./support/board";
import { startGoogle, timed } from "./support/google";
import { hydrated, part, wear } from "./support/sky";
import { expect, test as base } from "./support/test";

const test = base.extend<{ google: Awaited<ReturnType<typeof startGoogle>> }>({
  google: async ({}, provide) => {
    const google = await startGoogle();
    await provide(google);
    await google.close();
  },
});

const HOME = "Familjen E2E";

const h1 = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const toTop = (page: Page, name: string) => page.getByRole("button", { name: `${name}, till toppen`, exact: true });
const frost = (page: Page) => page.locator("[data-bar-frost]:visible");
/** The shown page's bar, around its header; Next keeps the pages that were left, hidden. */
const header = (page: Page) => page.locator("main:visible [data-bar-body]");
const under = (page: Page) => page.locator("main:visible [data-bar-under]");
const desktop = () => test.info().project.name === "desktop";

const scrollTo = (page: Page, y: number) => page.evaluate((top) => window.scrollTo(0, top), y);
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);
const toBottom = (page: Page) => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
const box = async (locator: Locator) => (await locator.boundingBox())!;
const style = (locator: Locator, property: string) =>
  locator.evaluate((el, name) => getComputedStyle(el).getPropertyValue(name), property);
/** Where the strip across the top ends: 0 on a phone, which has none. */
const stripBottom = async (page: Page) => (desktop() ? (await box(page.locator("[data-top-strip]:visible"))).height : 0);

/** A family with more chores in Nu and Imorgon than fit on a screen. */
async function longBoard(context: Parameters<typeof logIn>[0]) {
  const anna = await logInWithChestTaken(context, "anna", "adult");
  const rooms = await seedRooms("Kök", "Hall");
  const room = rooms["Kök"]!.id;
  for (let i = 1; i <= 16; i++) await seedChore({ title: `Syssla ${i}`, roomId: room, recurrence: null });
  for (let i = 1; i <= 14; i++) await seedChore({ title: `Senare ${i}`, roomId: room, recurrence: null, dueDate: addDays(todayIso(), 1) });
  return { anna, room };
}

/** Opens Uppgifter and waits for its rows, which stream in after the page. */
async function openBoard(page: Page) {
  await page.goto("/");
  await expect(page.getByText("Syssla 16", { exact: true })).toBeVisible();
}

/** What a slim bar looks like, in any part: at the top, frosted, the small title a button, no home name. */
async function expectSlim(page: Page, name: string) {
  await expect(toTop(page, name)).toBeVisible();
  await expect(h1(page, name)).toHaveCSS("font-size", "16px");
  const strip = await stripBottom(page);
  await expect.poll(async () => (await box(header(page))).y).toBeCloseTo(strip, 0);
  await expect(page.locator("main:visible [data-bar] [data-bar-fold]")).toBeHidden();
  await expect(frost(page)).toHaveCSS("opacity", "1");
  await expect(frost(page)).toHaveCSS("backdrop-filter", "blur(14px)");
  expect((await box(frost(page))).y).toBe(0);
}

/** The header as it is at the top of a page. */
async function expectFull(page: Page, name: string) {
  await expect(h1(page, name)).toHaveCSS("font-size", "20px");
  await expect(toTop(page, name)).toHaveCount(0);
  await expect(page.locator("main:visible [data-bar] [data-bar-fold]")).toBeVisible();
  await expect(frost(page)).toHaveCount(0);
}

test("Listor's header shrinks with the scroll into a slim frosted bar, and grows back", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  for (let i = 1; i <= 16; i++) await seedList(`Lista ${i}`);
  await page.goto("/listor");
  await hydrated(page);
  await expectFull(page, "Listor");
  const full = await box(header(page));
  const first = page.getByRole("link", { name: /^Lista / }).first();
  const firstAt = (await box(first)).y;

  // Halfway: between the two sizes, the name half gone, and the content moved just as far.
  await scrollTo(page, 10);
  await expect.poll(async () => parseFloat(await style(h1(page, "Listor"), "font-size"))).toBeLessThan(20);
  expect(parseFloat(await style(h1(page, "Listor"), "font-size"))).toBeGreaterThan(16);
  const opacity = Number(await style(page.locator("main:visible [data-bar] [data-bar-fold]"), "opacity"));
  expect(opacity).toBeGreaterThan(0);
  expect(opacity).toBeLessThan(1);
  await expect(toTop(page, "Listor")).toHaveCount(0);
  expect((await box(first)).y).toBeCloseTo(firstAt - 10, 0);

  await toBottom(page);
  await expectSlim(page, "Listor");
  await expect(page.getByText(HOME, { exact: true })).toBeHidden();
  const sort = page.getByRole("button", { name: /^Sortera listor/ });
  await expect(sort).toBeInViewport({ ratio: 1 });
  if (!desktop()) await expect(header(page).getByRole("button", { name: "Meny" })).toBeInViewport({ ratio: 1 });
  const slim = await box(header(page));
  expect(slim.height).toBeLessThan(full.height);
  // One row: the title beside the button.
  const title = await box(h1(page, "Listor"));
  const button = await box(sort);
  expect(title.y + title.height / 2).toBeCloseTo(button.y + button.height / 2, -1);
  expect(title.x + title.width).toBeLessThanOrEqual(button.x);

  // The menu opened from the bar lies over it and the rows.
  await sort.click();
  const choice = page.getByRole("menuitemradio").last();
  await expect(choice).toBeInViewport({ ratio: 1 });
  await choice.click({ trial: true });
  await page.keyboard.press("Escape");

  await scrollTo(page, 0);
  await expectFull(page, "Listor");
  expect(await box(header(page))).toEqual(full);
  expect((await box(first)).y).toBeCloseTo(firstAt, 0);
});

test("a page that fits on the screen keeps its full header", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await seedList("Handla");
  await page.goto("/listor");
  await hydrated(page);
  await page.mouse.wheel(0, 600);
  await toBottom(page);
  expect(await scrollY(page)).toBe(0);
  await expectFull(page, "Listor");
});

test("the slim title glides back to the top and keeps focus", async ({ page, context }) => {
  await longBoard(context);
  await openBoard(page);
  await expectFull(page, "Uppgifter");
  await toBottom(page);
  await expectSlim(page, "Uppgifter");

  await toTop(page, "Uppgifter").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => scrollY(page)).toBe(0);
  await expectFull(page, "Uppgifter");
  await expect(h1(page, "Uppgifter")).toBeFocused();
  // Plain text at the top: Tab goes on to the filter button.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Filtrera" })).toBeFocused();

  await toBottom(page);
  await toTop(page, "Uppgifter").click();
  await expect.poll(() => scrollY(page)).toBe(0);
});

test("Uppgifter keeps the day tabs under the slim bar, and another day starts there", async ({ page, context }) => {
  const { anna, room } = await longBoard(context);
  const bo = await logIn(await context.browser()!.newContext(), "bo", "child");
  const done = await seedDone({ title: "Sopor", roomId: room, completedById: anna.id });
  const [instance] = await db.select({ id: choreInstance.id }).from(choreInstance).where(eq(choreInstance.choreId, done.id));
  await db.insert(highFive).values({ instanceId: instance!.id, userId: bo.id });
  await openBoard(page);
  const note = page.getByRole("list", { name: "High fives" });
  await expect(note).toBeVisible();

  await toBottom(page);
  await expectSlim(page, "Uppgifter");
  await expect(note).not.toBeInViewport();
  const tabs = page.getByRole("tablist", { name: "Uppgifter" });
  const bar = await box(header(page));
  await expect.poll(async () => (await box(tabs)).y).toBeCloseTo(bar.y + bar.height, 0);
  const band = await box(frost(page));
  const tabsBox = await box(tabs);
  expect(band.height).toBeGreaterThanOrEqual(tabsBox.y + tabsBox.height);
  await expect(page.getByRole("button", { name: "Filtrera" })).toBeInViewport({ ratio: 1 });

  await page.getByRole("tab", { name: /^Imorgon/ }).click();
  await expectSlim(page, "Uppgifter");
  const firstRow = page.getByRole("tabpanel").getByRole("listitem").first();
  const bottom = (await box(under(page))).y + (await box(under(page))).height;
  await expect.poll(async () => (await box(firstRow)).y).toBeCloseTo(bottom + 6, -1);

  // A live change moves the count, never the bar.
  const before = await box(frost(page));
  await seedChore({ title: "Ny", roomId: room, recurrence: null });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("tab", { name: /^Nu/ })).toContainText("17");
  expect(await box(frost(page))).toEqual(before);
  await expectSlim(page, "Uppgifter");

  // A day with nothing to scroll: the full header again.
  await page.getByRole("tab", { name: /^Senare/ }).click();
  await expectFull(page, "Uppgifter");
});

test("a live update leaves a page scrolled to its very end there", async ({ page, context }) => {
  const { room } = await longBoard(context);
  await openBoard(page);
  await toBottom(page);
  await expectSlim(page, "Uppgifter");
  const end = await scrollY(page);

  for (let i = 1; i <= 3; i++) {
    await seedChore({ title: `Ny ${i}`, roomId: room, recurrence: null, dueDate: addDays(todayIso(), 1) });
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByRole("tab", { name: /^Imorgon/ })).toContainText(`${14 + i}`);
    expect(await scrollY(page)).toBe(end);
  }
});

test("a filter's chips stay in the bar, and the panel opens over it", async ({ page, context }) => {
  await longBoard(context);
  await openBoard(page);
  await toBottom(page);
  await expectSlim(page, "Uppgifter");
  const plain = (await box(frost(page))).height;

  // Opened and walked by keyboard.
  const panel = page.getByRole("group", { name: "Filter" }).getByRole("combobox", { name: "Rum" });
  await page.getByRole("button", { name: "Filtrera" }).focus();
  await page.keyboard.press("Enter");
  await expect(panel).toBeInViewport({ ratio: 1 });
  const at = await scrollY(page);
  // A phone has the picture's controls between the filter button and the panel.
  for (let i = 0; i < 6 && !(await panel.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(panel).toBeFocused();
  // Tabbing into the panel, which lies over the tabs, leaves the page where it is. The bar answers
  // focus a frame later.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(await scrollY(page)).toBe(at);
  await page.keyboard.press("Escape");

  const rooms = await filterSelect(page, "Rum");
  await expect(rooms).toBeInViewport({ ratio: 1 });
  // Nothing covers it.
  await rooms.click({ trial: true });
  await rooms.selectOption({ label: "Kök" });
  await page.keyboard.press("Escape");
  await expect(rooms).toBeHidden();

  const chip = page.getByRole("list", { name: "Filter på" }).getByRole("button", { name: "Ta bort filtret Kök" });
  await expect(chip).toBeInViewport({ ratio: 1 });
  await expectSlim(page, "Uppgifter");
  await expect.poll(async () => (await box(frost(page))).height).toBeGreaterThan(plain + 20);
  await chip.click();
  await expect(chip).toHaveCount(0);
  await expect.poll(async () => (await box(frost(page))).height).toBe(plain);

  // A panel opened at the top scrolls away; the button then shows it under the bar.
  await scrollTo(page, 0);
  await page.getByRole("button", { name: "Filtrera" }).click();
  await toBottom(page);
  await expect(rooms).not.toBeInViewport();
  await page.getByRole("button", { name: "Filtrera" }).click();
  await expect(rooms).toBeInViewport({ ratio: 1 });
  await rooms.click({ trial: true });
  await page.getByRole("button", { name: "Filtrera" }).click();
  await expect(rooms).toBeHidden();
});

test("a list's page keeps back, the name on one line and ⋯", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  const name = "Packlista för sommarstugan i Dalarna med allt vi brukar glömma hemma när vi reser dit";
  const list = await seedList(name, Array.from({ length: 18 }, (_, i) => `Sak ${i + 1}`));
  await page.goto(`/listor/${list.id}`);
  await hydrated(page);
  await expectFull(page, name);
  const fullTitle = (await box(h1(page, name))).height;
  expect(fullTitle).toBeGreaterThan(40);

  await toBottom(page);
  await expectSlim(page, name);
  const title = h1(page, name);
  expect((await box(title)).height).toBe(24);
  await expect(title).toHaveCSS("text-overflow", "ellipsis");
  expect(await title.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await expect(page.getByTestId("list-privacy")).toBeHidden();
  await expect(page.getByRole("button", { name: "Ändra", exact: true })).toBeHidden();
  await expect(page.getByRole("link", { name: "Tillbaka" })).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: `Mer för ${name}` }).click();
  await page.getByRole("menuitem", { name: "Byt namn" }).click({ trial: true });
  await page.keyboard.press("Escape");

  // Back to Listor opens at the top.
  await page.getByRole("link", { name: "Tillbaka" }).click();
  await expect(h1(page, "Listor")).toBeVisible();
  expect(await scrollY(page)).toBe(0);
});

test("Jag keeps the picture and the switch, and coming back opens at the top", async ({ page, context }) => {
  await logIn(context, "anna", "adult");
  await page.setViewportSize({ width: desktop() ? 1280 : 390, height: 500 });
  await page.goto("/jag");
  await hydrated(page);
  await toBottom(page);
  await expectSlim(page, "Jag");
  const toggle = page.getByRole("group", { name: "Visa" });
  await expect(toggle).toBeInViewport({ ratio: 1 });
  const bar = await box(header(page));
  expect((await box(toggle)).y).toBeCloseTo(bar.y + bar.height, 0);

  await toggle.getByRole("button", { name: "Butik" }).click();
  await expectSlim(page, "Jag");
  await expect(toggle.getByRole("button", { name: "Butik" })).toHaveAttribute("aria-pressed", "true");

  await part(page, "Listor").click();
  await expect(h1(page, "Listor")).toBeVisible();
  expect(await scrollY(page)).toBe(0);
  await expectFull(page, "Listor");
  await part(page, "Jag").click();
  await expect(h1(page, "Jag")).toBeVisible();
  expect(await scrollY(page)).toBe(0);
  await expectFull(page, "Jag");
  await expect(toggle.getByRole("button", { name: "Butik" })).toHaveAttribute("aria-pressed", "true");
});

test("Kalender keeps its title, and an event's sheet opens above the bar", async ({ page, context, google }) => {
  google.events = Array.from({ length: 12 }, (_, i) => timed(`Händelse ${i + 1}`, i + 1, "10:00", "11:00"));
  const anna = await logIn(context, "anna", "adult");
  await grantCalendar(anna.id);
  await page.goto("/kalender");
  await expect(page.getByText("Händelse 12")).toBeVisible();
  await expectFull(page, "Kalender");
  await toBottom(page);
  await expectSlim(page, "Kalender");
  await page.getByRole("button", { name: /Händelse 12/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Stäng" }).click({ trial: true });
});

test("on a computer the strip and the slim bar stay as one band", async ({ page, context }) => {
  test.skip(!desktop(), "a phone has no strip");
  await longBoard(context);
  await openBoard(page);
  const strip = page.locator("[data-top-strip]:visible");
  const height = (await box(strip)).height;
  await toBottom(page);
  await expectSlim(page, "Uppgifter");
  expect(await box(strip)).toMatchObject({ y: 0, height });
  const band = await box(frost(page));
  const column = await box(page.locator("main:visible"));
  expect(band.x).toBeCloseTo(column.x, 0);
  expect(band.width).toBeCloseTo(column.width, 0);
  await strip.getByRole("button", { name: "Meny" }).click();
  await page.getByRole("menuitem", { name: "Gjort" }).click();
  await expect(h1(page, "Gjort")).toBeVisible();
  // Not a part: nothing stays there.
  await expect(page.locator("[data-top-strip]:visible")).toHaveCSS("position", "static");
});

test("on a sky the bar is a frost of the sky's dark colour", async ({ page, context }) => {
  const { anna } = await longBoard(context);
  await wear(anna.id, "jul");
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await openBoard(page);
  await expect(page.locator('[data-look-own="jul"]')).toHaveCount(1);
  await toBottom(page);
  await expectSlim(page, "Uppgifter");
  // #0f1f3d at 55 %.
  await expect(frost(page)).toHaveCSS("background-color", /(0\.0588\d* 0\.1215\d* 0\.2392\d* \/ 0\.55|15, 31, 61, 0\.55)/);
  await expect(h1(page, "Uppgifter")).toHaveCSS("color", "rgb(248, 250, 252)");
});

test("an item that gets keyboard focus is never left under the bar", async ({ page, context }) => {
  await longBoard(context);
  await db.update(household).set({ name: HOME });
  await openBoard(page);
  await toBottom(page);
  await expectSlim(page, "Uppgifter");
  await page.getByRole("button", { name: "Ny uppgift" }).focus();
  // Backwards up the list, each focused row's control stays below the bar.
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press("Shift+Tab");
    await expect
      .poll(() =>
        page.evaluate(() => {
          const el = document.activeElement!;
          if (!el.closest('[role="tabpanel"]')) return true;
          const bar = document.querySelector("[data-bar-frost]")!.getBoundingClientRect();
          return getComputedStyle(document.querySelector("[data-bar-frost]")!).visibility === "hidden" || el.getBoundingClientRect().top >= bar.bottom;
        }),
      )
      .toBe(true);
  }
});
