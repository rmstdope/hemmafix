// How a calendar event repeats: Google's recurrence lines (RFC 5545) as the choices the form
// offers, and back. Pure.
import { addDays, todayIso, zonedInstant } from "./dates";

export const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export const WEEKDAY_NAMES: Record<Weekday, string> = {
  MO: "måndag",
  TU: "tisdag",
  WE: "onsdag",
  TH: "torsdag",
  FR: "fredag",
  SA: "lördag",
  SU: "söndag",
};
export const REPEAT_UNITS = ["day", "week", "month", "year"] as const;
export type RepeatUnit = (typeof REPEAT_UNITS)[number];
/** The most a person's own rule counts to, both between repetitions and in all. */
export const MAX_REPEAT = 999;

export type RepeatEnd = { kind: "never" } | { kind: "until"; date: string } | { kind: "count"; count: number };
export type CustomRepeat = {
  kind: "custom";
  interval: number;
  unit: RepeatUnit;
  /** Only for weeks. */
  weekdays: Weekday[];
  end: RepeatEnd;
};
export const PRESETS = ["none", "daily", "weekly", "biweekly", "monthly", "yearly"] as const;
/** `google` is a rule made in Google that the choices cannot show. */
export type Repeat = { kind: (typeof PRESETS)[number] | "google" } | CustomRepeat;

const dateOf = (day: string) => new Date(`${day}T00:00:00Z`);
export const weekdayOf = (day: string): Weekday => WEEKDAYS[(dateOf(day).getUTCDay() + 6) % 7]!;
const inOrder = (days: Weekday[]) => WEEKDAYS.filter((d) => days.includes(d));
export const daysBetween = (from: string, to: string) =>
  Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / 86_400_000);

const UNITS: Record<string, RepeatUnit> = { DAILY: "day", WEEKLY: "week", MONTHLY: "month", YEARLY: "year" };
const FREQUENCIES: Record<RepeatUnit, string> = { day: "DAILY", week: "WEEKLY", month: "MONTHLY", year: "YEARLY" };
const NTH_WEEKDAY = /^(-?[1-5])(MO|TU|WE|TH|FR|SA|SU)$/;
const isRule = (line: string) => line.startsWith("RRULE:");
const partsOf = (line: string) =>
  Object.fromEntries(line.slice("RRULE:".length).split(";").map((part) => part.split("=", 2) as [string, string]));

const counted = (text: string) => {
  const n = /^\d+$/.test(text) ? Number(text) : 0;
  return n >= 1 && n <= MAX_REPEAT ? n : null;
};

/** The day an UNTIL names, in the home's time zone. */
function untilDay(until: string): string | null {
  const found = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z)?$/.exec(until);
  if (!found) return null;
  const [, y, m, d, h, min, s] = found;
  const day = `${y}-${m}-${d}`;
  const at = new Date(`${day}T${h ?? "00"}:${min ?? "00"}:${s ?? "00"}Z`);
  if (Number.isNaN(at.getTime())) return null;
  return h === undefined ? day : todayIso(at);
}

const compact = (day: string) => day.replaceAll("-", "");
const compactInstant = (at: Date) => `${at.toISOString().slice(0, 19).replaceAll(/[-:]/g, "")}Z`;

/** The choice that a series' recurrence lines are, its first occurrence being on `startDate`. */
export function parseRepeat(lines: readonly string[], startDate: string): Repeat {
  const google: Repeat = { kind: "google" };
  const [line, ...more] = lines.filter((l) => !l.startsWith("EXDATE"));
  if (!line || !isRule(line) || more.length > 0) return google;
  const { FREQ = "", INTERVAL = "1", COUNT, UNTIL, ...by } = partsOf(line);
  // Where the week begins changes no choice.
  delete by.WKST;
  const unit = UNITS[FREQ];
  const interval = counted(INTERVAL);
  if (!unit || !interval || (COUNT !== undefined && UNTIL !== undefined)) return google;

  let end: RepeatEnd = { kind: "never" };
  if (COUNT !== undefined) {
    const count = counted(COUNT);
    if (!count) return google;
    end = { kind: "count", count };
  } else if (UNTIL !== undefined) {
    const date = untilDay(UNTIL);
    if (!date) return google;
    end = { kind: "until", date };
  }
  const plain = interval === 1 && end.kind === "never";

  /** Whether the rule narrows by these only, each to the value that its start already says. */
  const only = (allowed: Record<string, (value: string) => boolean>) =>
    Object.entries(by).every(([key, value]) => allowed[key]?.(value));
  const [, month, dom] = startDate.split("-").map(Number);
  let weekdays: Weekday[] = [];
  if (unit === "week") {
    const named = by.BYDAY?.split(",") ?? [weekdayOf(startDate)];
    weekdays = inOrder(named as Weekday[]);
    if (weekdays.length !== named.length || !only({ BYDAY: () => true })) return google;
    if (end.kind === "never" && weekdays.length === 1 && weekdays[0] === weekdayOf(startDate)) {
      if (interval === 1) return { kind: "weekly" };
      if (interval === 2) return { kind: "biweekly" };
    }
  } else {
    if (unit === "month" && plain && Object.keys(by).length === 1 && NTH_WEEKDAY.test(by.BYDAY ?? "")) {
      return { kind: "monthly" };
    }
    const sameDay = (value: string) => Number(value) === dom;
    const fits =
      unit === "day"
        ? only({})
        : unit === "month"
          ? only({ BYMONTHDAY: sameDay })
          : only({ BYMONTH: (value) => Number(value) === month, BYMONTHDAY: sameDay });
    if (!fits) return google;
    if (plain) return { kind: unit === "day" ? "daily" : unit === "month" ? "monthly" : "yearly" };
  }
  return { kind: "custom", interval, unit, weekdays, end };
}

const shortDate = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** "21 mars 2027". */
export const endDateText = (day: string) => shortDate.format(dateOf(day));

const ordinal = (n: number) => `${n}:${(n % 10 === 1 || n % 10 === 2) && n % 100 !== 11 && n % 100 !== 12 ? "a" : "e"}`;
const listed = (words: string[]) =>
  words.length > 1 ? `${words.slice(0, -1).join(", ")} och ${words.at(-1)}` : (words[0] ?? "");

function customText({ interval, unit, weekdays, end }: CustomRepeat, startDate: string): string {
  const year = unit === "year";
  const every =
    interval === 1
      ? "Varje"
      : interval === 2
        ? year ? "Vartannat" : "Varannan"
        : `${year ? "Vart" : "Var"} ${ordinal(interval)}`;
  const days = inOrder(weekdays.length > 0 ? weekdays : [weekdayOf(startDate)]);
  const what =
    unit === "week" ? listed(days.map((d) => WEEKDAY_NAMES[d])) : unit === "day" ? "dag" : unit === "month" ? "månad" : "år";
  const ending =
    end.kind === "until"
      ? `, till ${endDateText(end.date)}`
      : end.kind === "count"
        ? `, ${end.count} ${end.count === 1 ? "gång" : "gånger"}`
        : "";
  return `${every} ${what}${ending}`;
}

/** The choice in plain Swedish, for an event that starts on `startDate`. */
export function repeatText(repeat: Repeat, startDate: string): string {
  switch (repeat.kind) {
    case "none":
      return "Upprepas inte";
    case "daily":
      return "Varje dag";
    case "weekly":
      return `Varje ${WEEKDAY_NAMES[weekdayOf(startDate)]}`;
    case "biweekly":
      return "Varannan vecka";
    case "monthly":
      return "Varje månad";
    case "yearly":
      return "Varje år";
    case "google":
      return "Återkommande";
    case "custom":
      return customText(repeat, startDate);
  }
}

const untilText = (day: string, allDay: boolean) =>
  allDay ? compact(day) : compactInstant(zonedInstant(day, "23:59:59"));

/** The recurrence lines of a choice, for a series whose first occurrence is on `startDate`. */
export function ruleFor(repeat: Repeat, startDate: string, allDay: boolean): string[] {
  const weekly = `FREQ=WEEKLY;BYDAY=${weekdayOf(startDate)}`;
  switch (repeat.kind) {
    case "none":
      return [];
    case "daily":
      return ["RRULE:FREQ=DAILY"];
    case "weekly":
      return [`RRULE:${weekly}`];
    case "biweekly":
      return [`RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=${weekdayOf(startDate)}`];
    case "monthly":
      return ["RRULE:FREQ=MONTHLY"];
    case "yearly":
      return ["RRULE:FREQ=YEARLY"];
    case "google":
      throw new Error("A rule made in Google cannot be written from the choices");
    case "custom": {
      const { interval, unit, weekdays, end } = repeat;
      const parts = [`FREQ=${FREQUENCIES[unit]}`];
      if (interval > 1) parts.push(`INTERVAL=${interval}`);
      if (unit === "week") parts.push(`BYDAY=${inOrder(weekdays).join(",") || weekdayOf(startDate)}`);
      if (end.kind === "count") parts.push(`COUNT=${end.count}`);
      if (end.kind === "until") parts.push(`UNTIL=${untilText(end.date, allDay)}`);
      return [`RRULE:${parts.join(";")}`];
    }
  }
}

/**
 * "2TU", "-1SU": which of the month's weekdays a day is. A day in the month's last week stays "the
 * last" when the rule counted from the end.
 */
function nthWeekdayOf(day: string, fromEnd: boolean): string {
  const [year, month, dom] = day.split("-").map(Number) as [number, number, number];
  const inLastWeek = dom + 7 > new Date(Date.UTC(year, month, 0)).getUTCDate();
  const ahead = Math.ceil(dom / 7);
  // A fifth weekday is not in every month; the last one is.
  const nth = (fromEnd && inLastWeek) || ahead > 4 ? -1 : ahead;
  return `${nth}${weekdayOf(day)}`;
}

/**
 * The lines of a series moved so that what was on `from` is on `to`: its days follow, as in
 * Google. A rule that only Google can show is kept as it is.
 */
export function shiftRule(lines: readonly string[], from: string, to: string, allDay: boolean): string[] {
  const repeat = parseRepeat(lines, from);
  if (repeat.kind === "google") return [...lines];
  const moved = daysBetween(from, to);
  return lines.map((line) => {
    if (!isRule(line)) return line;
    const { UNTIL, BYDAY = "" } = partsOf(line);
    // Nothing in the rule names the old day, or the old form of the end.
    if (moved === 0 && (UNTIL === undefined || UNTIL.includes("T") !== allDay)) return line;
    const nth = NTH_WEEKDAY.exec(BYDAY);
    if (repeat.kind === "monthly" && nth) {
      return `RRULE:FREQ=MONTHLY;BYDAY=${nthWeekdayOf(to, nth[1]!.startsWith("-"))}`;
    }
    if (repeat.kind !== "custom") return ruleFor(repeat, to, allDay)[0]!;
    const turned = repeat.weekdays.map((d) => WEEKDAYS[(((WEEKDAYS.indexOf(d) + moved) % 7) + 7) % 7]!);
    const end: RepeatEnd =
      repeat.end.kind === "until" ? { kind: "until", date: addDays(repeat.end.date, moved) } : repeat.end;
    return ruleFor({ ...repeat, weekdays: turned, end }, to, allDay)[0]!;
  });
}

/** The lines of a series that is to end just before the occurrence that was to start then. */
export function endBefore(lines: readonly string[], start: { date: string } | { dateTime: string }): string[] {
  const until =
    "date" in start
      ? compact(addDays(start.date, -1))
      : compactInstant(new Date(Date.parse(start.dateTime) - 1000));
  return lines.map((line) => {
    if (!isRule(line)) return line;
    const kept = line
      .slice("RRULE:".length)
      .split(";")
      .filter((part) => !/^(COUNT|UNTIL)=/.test(part));
    return `RRULE:${[...kept, `UNTIL=${until}`].join(";")}`;
  });
}

/** The lines of what is left of a counted series after its first `gone` occurrences. */
export function countLess(lines: readonly string[], gone: number): string[] {
  return lines.map((line) =>
    isRule(line) ? line.replace(/(?<=[:;]COUNT=)\d+/, (n) => String(Math.max(1, Number(n) - gone))) : line,
  );
}

const monday = (day: string) => addDays(day, -WEEKDAYS.indexOf(weekdayOf(day)));
const monthNumber = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));

/** Whether a choice repeats on `day`, counting its steps from the occurrence on `anchor`. */
function holds(repeat: Repeat, anchor: string, day: string): boolean {
  const custom = repeat.kind === "custom" ? repeat : null;
  const presets: Partial<Record<Repeat["kind"], RepeatUnit>> = { daily: "day", monthly: "month", yearly: "year" };
  const unit = custom?.unit ?? presets[repeat.kind] ?? "week";
  const interval = custom?.interval ?? (repeat.kind === "biweekly" ? 2 : 1);
  const inStep = (steps: number) => steps % interval === 0;
  switch (unit) {
    case "day":
      return inStep(daysBetween(anchor, day));
    case "week": {
      const weekdays = custom?.weekdays.length ? custom.weekdays : [weekdayOf(anchor)];
      return weekdays.includes(weekdayOf(day)) && inStep(daysBetween(monday(anchor), monday(day)) / 7);
    }
    case "month":
      return day.slice(8) === anchor.slice(8) && inStep(monthNumber(day) - monthNumber(anchor));
    case "year":
      return day.slice(5) === anchor.slice(5) && inStep(Number(day.slice(0, 4)) - Number(anchor.slice(0, 4)));
  }
}

/**
 * Where a series given a new choice starts: the first day, from `notBefore`, that the choice holds,
 * in step with the occurrence being edited. Google counts a series' start as an occurrence whether
 * or not its rule names it.
 */
export function alignStart(repeat: Repeat, anchor: string, notBefore: string): string {
  if (repeat.kind === "none" || repeat.kind === "google") return anchor;
  // Past the anchor only a week list without its weekday looks on, at most one step of weeks.
  const last = addDays(anchor > notBefore ? anchor : notBefore, 7 * (MAX_REPEAT + 1));
  for (let day = notBefore; day <= last; day = addDays(day, 1)) {
    if (holds(repeat, anchor, day)) return day;
  }
  return anchor;
}
