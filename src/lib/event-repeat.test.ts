import { describe, expect, it } from "vitest";
import {
  alignStart,
  countLess,
  endBefore,
  parseRepeat,
  repeatText,
  ruleFor,
  shiftRule,
  type Repeat,
} from "./event-repeat";

/** A Sunday. */
const SUN = "2026-11-29";
const parse = (rule: string, start = SUN) => parseRepeat([`RRULE:${rule}`], start);
const custom = (over: Partial<Extract<Repeat, { kind: "custom" }>> = {}): Repeat => ({
  kind: "custom",
  interval: 1,
  unit: "week",
  weekdays: ["SU"],
  end: { kind: "never" },
  ...over,
});

describe("which choice a rule is", () => {
  it.each([
    ["daily", "FREQ=DAILY"],
    ["daily", "FREQ=DAILY;INTERVAL=1"],
    ["weekly", "FREQ=WEEKLY"],
    ["weekly", "FREQ=WEEKLY;WKST=SU;BYDAY=SU"],
    ["biweekly", "FREQ=WEEKLY;INTERVAL=2;BYDAY=SU"],
    ["monthly", "FREQ=MONTHLY"],
    ["monthly", "FREQ=MONTHLY;BYMONTHDAY=29"],
    ["monthly", "FREQ=MONTHLY;BYDAY=-1SU"],
    ["yearly", "FREQ=YEARLY"],
    ["yearly", "FREQ=YEARLY;BYMONTH=11;BYMONTHDAY=29"],
  ])("is %s for %s", (kind, rule) => {
    expect(parse(rule)).toEqual({ kind });
  });

  it.each([
    ["FREQ=DAILY;INTERVAL=3", custom({ unit: "day", interval: 3, weekdays: [] })],
    ["FREQ=DAILY;COUNT=10", custom({ unit: "day", weekdays: [], end: { kind: "count", count: 10 } })],
    ["FREQ=WEEKLY;BYDAY=WE,MO", custom({ weekdays: ["MO", "WE"] })],
    ["FREQ=WEEKLY;BYDAY=TU", custom({ weekdays: ["TU"] })],
    ["FREQ=WEEKLY;INTERVAL=2;UNTIL=20270321T225959Z", custom({ interval: 2, end: { kind: "until", date: "2027-03-21" } })],
    ["FREQ=WEEKLY;UNTIL=20270321", custom({ end: { kind: "until", date: "2027-03-21" } })],
    ["FREQ=MONTHLY;INTERVAL=2", custom({ unit: "month", interval: 2, weekdays: [] })],
    ["FREQ=YEARLY;INTERVAL=2", custom({ unit: "year", interval: 2, weekdays: [] })],
  ])("is the person's own for %s", (rule, repeat) => {
    expect(parse(rule)).toEqual(repeat);
  });

  it.each([
    "FREQ=HOURLY",
    "FREQ=DAILY;BYDAY=MO,TU",
    "FREQ=WEEKLY;BYDAY=1MO",
    "FREQ=WEEKLY;BYSETPOS=1",
    "FREQ=WEEKLY;INTERVAL=1000",
    "FREQ=WEEKLY;COUNT=1000",
    "FREQ=WEEKLY;COUNT=2;UNTIL=20270101",
    "FREQ=MONTHLY;BYDAY=SU",
    "FREQ=MONTHLY;BYDAY=-1SU;INTERVAL=2",
    "FREQ=MONTHLY;BYDAY=-1SU;COUNT=3",
    "FREQ=MONTHLY;BYMONTHDAY=1,15",
    "FREQ=MONTHLY;BYMONTHDAY=-1",
    "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1",
    "FREQ=YEARLY;BYDAY=1MO",
    "FREQ=YEARLY;BYMONTH=3",
  ])("is Google's own for %s", (rule) => {
    expect(parse(rule)).toEqual({ kind: "google" });
  });

  it("disregards skipped dates, and is Google's own with added ones or several rules", () => {
    const skipped = "EXDATE;TZID=Europe/Stockholm:20261206T100000";
    expect(parseRepeat([skipped, "RRULE:FREQ=DAILY"], SUN)).toEqual({ kind: "daily" });
    expect(parseRepeat(["RRULE:FREQ=DAILY", "RDATE:20261206T100000Z"], SUN)).toEqual({ kind: "google" });
    expect(parseRepeat(["RRULE:FREQ=DAILY", "RRULE:FREQ=YEARLY"], SUN)).toEqual({ kind: "google" });
    expect(parseRepeat([], SUN)).toEqual({ kind: "google" });
  });
});

describe("the words for a choice", () => {
  it.each<[string, Repeat]>([
    ["Upprepas inte", { kind: "none" }],
    ["Varje dag", { kind: "daily" }],
    ["Varje söndag", { kind: "weekly" }],
    ["Varannan vecka", { kind: "biweekly" }],
    ["Varje månad", { kind: "monthly" }],
    ["Varje år", { kind: "yearly" }],
    ["Återkommande", { kind: "google" }],
    ["Varannan söndag, till 21 mars 2027", custom({ interval: 2, end: { kind: "until", date: "2027-03-21" } })],
    ["Var 3:e dag", custom({ unit: "day", interval: 3 })],
    ["Varannan dag", custom({ unit: "day", interval: 2 })],
    ["Var 21:a dag", custom({ unit: "day", interval: 21 })],
    ["Var 11:e dag", custom({ unit: "day", interval: 11 })],
    ["Varje månad, 10 gånger", custom({ unit: "month", end: { kind: "count", count: 10 } })],
    ["Varje dag, 1 gång", custom({ unit: "day", end: { kind: "count", count: 1 } })],
    ["Varannan månad", custom({ unit: "month", interval: 2 })],
    ["Var 3:e månad", custom({ unit: "month", interval: 3 })],
    ["Vartannat år", custom({ unit: "year", interval: 2 })],
    ["Vart 3:e år", custom({ unit: "year", interval: 3 })],
    ["Varje måndag och onsdag", custom({ weekdays: ["MO", "WE"] })],
    ["Var 3:e måndag, onsdag och fredag", custom({ interval: 3, weekdays: ["MO", "WE", "FR"] })],
  ])("reads %s", (words, repeat) => {
    expect(repeatText(repeat, SUN)).toBe(words);
  });
});

describe("the rule a choice makes", () => {
  it.each<[string[], Repeat]>([
    [[], { kind: "none" }],
    [["RRULE:FREQ=DAILY"], { kind: "daily" }],
    [["RRULE:FREQ=WEEKLY;BYDAY=SU"], { kind: "weekly" }],
    [["RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=SU"], { kind: "biweekly" }],
    [["RRULE:FREQ=MONTHLY"], { kind: "monthly" }],
    [["RRULE:FREQ=YEARLY"], { kind: "yearly" }],
    [["RRULE:FREQ=DAILY;INTERVAL=3;COUNT=4"], custom({ unit: "day", interval: 3, end: { kind: "count", count: 4 } })],
    [["RRULE:FREQ=WEEKLY;BYDAY=MO,SU"], custom({ weekdays: ["SU", "MO"] })],
    [["RRULE:FREQ=MONTHLY;INTERVAL=2"], custom({ unit: "month", interval: 2 })],
  ])("is %j", (lines, repeat) => {
    expect(ruleFor(repeat, SUN, false)).toEqual(lines);
  });

  it("ends at the end of the day named, as a time for a timed event and a date for an all-day one", () => {
    const until = custom({ end: { kind: "until", date: "2027-03-21" } });
    expect(ruleFor(until, SUN, false)).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=20270321T225959Z"]);
    expect(ruleFor(until, SUN, true)).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=20270321"]);
  });
});

describe("a series that is moved", () => {
  const move = (rule: string, to: string, allDay = false) => shiftRule([`RRULE:${rule}`], SUN, to, allDay);

  it("is left as it is when only the clock changes and nothing ends it", () => {
    expect(move("FREQ=WEEKLY;WKST=SU;BYDAY=SU", SUN)).toEqual(["RRULE:FREQ=WEEKLY;WKST=SU;BYDAY=SU"]);
  });

  it("takes its weekdays along", () => {
    expect(move("FREQ=WEEKLY;BYDAY=SU", "2026-11-30")).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=MO"]);
    expect(move("FREQ=WEEKLY;BYDAY=SU,WE", "2026-11-28")).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=TU,SA"]);
  });

  it("follows the new day of the month, or its nth weekday", () => {
    expect(move("FREQ=MONTHLY;BYMONTHDAY=29", "2026-12-01")).toEqual(["RRULE:FREQ=MONTHLY"]);
    // The last Sunday, moved to the second Tuesday of December.
    expect(move("FREQ=MONTHLY;BYDAY=-1SU", "2026-12-08")).toEqual(["RRULE:FREQ=MONTHLY;BYDAY=2TU"]);
    // And to the last Monday.
    expect(move("FREQ=MONTHLY;BYDAY=-1SU", "2026-11-30")).toEqual(["RRULE:FREQ=MONTHLY;BYDAY=-1MO"]);
    expect(move("FREQ=MONTHLY;BYDAY=2SU", "2026-12-29")).toEqual(["RRULE:FREQ=MONTHLY;BYDAY=-1TU"]);
  });

  it("moves the day it ends by as much, in the form the event now needs", () => {
    expect(move("FREQ=DAILY;UNTIL=20270321T225959Z", "2026-11-30")).toEqual([
      "RRULE:FREQ=DAILY;UNTIL=20270322T225959Z",
    ]);
    expect(move("FREQ=DAILY;UNTIL=20270321T225959Z", SUN, true)).toEqual(["RRULE:FREQ=DAILY;UNTIL=20270321"]);
  });

  it("keeps the skipped dates, and a rule only Google can show", () => {
    const lines = ["EXDATE:20261206T090000Z", "RRULE:FREQ=WEEKLY;BYDAY=SU"];
    expect(shiftRule(lines, SUN, "2026-11-30", false)).toEqual(["EXDATE:20261206T090000Z", "RRULE:FREQ=WEEKLY;BYDAY=MO"]);
    expect(move("FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1", "2026-11-30")).toEqual(["RRULE:FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1"]);
  });
});

describe("a series cut in two", () => {
  const lines = ["EXDATE:20261206T090000Z", "RRULE:FREQ=WEEKLY;COUNT=10;BYDAY=SU"];

  it("ends the first part just before the occurrence", () => {
    expect(endBefore(lines, { dateTime: "2026-12-13T10:00:00+01:00" })).toEqual([
      "EXDATE:20261206T090000Z",
      "RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=20261213T085959Z",
    ]);
    expect(endBefore(["RRULE:FREQ=DAILY;UNTIL=20270101"], { date: "2026-12-13" })).toEqual([
      "RRULE:FREQ=DAILY;UNTIL=20261212",
    ]);
  });

  it("ends a rule whose parts come in any order", () => {
    expect(endBefore(["RRULE:COUNT=5;FREQ=WEEKLY"], { date: "2026-12-13" })).toEqual([
      "RRULE:FREQ=WEEKLY;UNTIL=20261212",
    ]);
  });

  it("leaves the rest of a counted series to the second part", () => {
    expect(countLess(lines, 2)).toEqual(["EXDATE:20261206T090000Z", "RRULE:FREQ=WEEKLY;COUNT=8;BYDAY=SU"]);
    expect(countLess(["RRULE:FREQ=DAILY"], 2)).toEqual(["RRULE:FREQ=DAILY"]);
  });
});

describe("where a series with a new rule starts", () => {
  it("is the first day from the earliest allowed that the rule holds, in step with the day edited", () => {
    const edited = "2026-12-13";
    expect(alignStart({ kind: "daily" }, edited, SUN)).toBe(SUN);
    expect(alignStart({ kind: "weekly" }, edited, "2026-11-25")).toBe(SUN);
    expect(alignStart({ kind: "biweekly" }, edited, "2026-11-30")).toBe(edited);
    expect(alignStart(custom({ unit: "day", interval: 3 }), edited, SUN)).toBe("2026-12-01");
    expect(alignStart(custom({ weekdays: ["MO", "WE"] }), edited, edited)).toBe("2026-12-14");
    expect(alignStart({ kind: "monthly" }, edited, SUN)).toBe(edited);
    expect(alignStart({ kind: "monthly" }, edited, "2026-10-01")).toBe("2026-10-13");
    expect(alignStart({ kind: "yearly" }, edited, "2024-01-01")).toBe("2024-12-13");
    expect(alignStart({ kind: "none" }, edited, SUN)).toBe(edited);
  });
});
