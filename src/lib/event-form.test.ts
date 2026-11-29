import { describe, expect, it } from "vitest";
import type { CalendarEvent } from "./calendar";
import { changesBetween, customFrom, endsBeforeStart, formFrom, isComplete, monthLater, normalized } from "./event-form";

const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: "e",
  title: "Simskola",
  location: "Badet, Gatan 1",
  start: { dateTime: "2026-11-29T09:00:00Z" },
  end: { dateTime: "2026-11-29T10:00:00Z" },
  ...over,
});

describe("the form of an event", () => {
  it("is filled in with what Google holds, in Stockholm's time", () => {
    expect(formFrom(event({ description: "Ta med handduk" }))).toEqual({
      title: "Simskola",
      allDay: false,
      startDate: "2026-11-29",
      startTime: "10:00",
      endDate: "2026-11-29",
      endTime: "11:00",
      repeat: { kind: "none" },
      location: "Badet, Gatan 1",
      notes: "Ta med handduk",
    });
  });

  it("leaves what is missing empty", () => {
    expect(formFrom(event({ title: null, location: null }))).toMatchObject({ title: "", location: "", notes: "" });
  });

  it("shows an all-day event's last day, and offers times for when Heldag is switched off", () => {
    expect(formFrom(event({ start: { date: "2026-12-04" }, end: { date: "2026-12-07" } }))).toMatchObject({
      allDay: true,
      startDate: "2026-12-04",
      endDate: "2026-12-06",
      startTime: "12:00",
      endTime: "13:00",
    });
  });

  it("shows formatted notes as text, with a link's address where the words hide it", () => {
    const description =
      '<p>Ta med<br>handduk</p><a href="https://simskolan.se/h">Schemat</a> <a href="https://badet.se">badet.se</a>';
    expect(formFrom(event({ description })).notes).toBe(
      "Ta med\nhandduk\nSchemat (https://simskolan.se/h) badet.se",
    );
    expect(formFrom(event({ description: "Se simskolan.se/h." })).notes).toBe("Se simskolan.se/h.");
  });

  it("names the series' choice, or Google's own when the rule is unknown", () => {
    const start = { dateTime: "2026-11-01T10:00:00+01:00" };
    const rule = { lines: ["RRULE:FREQ=WEEKLY"], start };
    expect(formFrom(event({ seriesId: "s", rule })).repeat).toEqual({ kind: "weekly" });
    expect(formFrom(event({ seriesId: "s" })).repeat).toEqual({ kind: "google" });
  });
});

describe("whether the form can be saved", () => {
  const form = formFrom(event());

  it("ends before it starts", () => {
    expect(endsBeforeStart(form)).toBe(false);
    expect(endsBeforeStart({ ...form, endTime: "10:00" })).toBe(false);
    expect(endsBeforeStart({ ...form, endTime: "09:59" })).toBe(true);
    expect(endsBeforeStart({ ...form, endDate: "2026-11-28", endTime: "23:00" })).toBe(true);
    expect(endsBeforeStart({ ...form, allDay: true, endTime: "00:00" })).toBe(false);
    expect(endsBeforeStart({ ...form, allDay: true, endDate: "2026-11-28" })).toBe(true);
  });

  it("needs its dates, and its times unless it is all day", () => {
    expect(isComplete(form)).toBe(true);
    expect(isComplete({ ...form, startDate: "" })).toBe(false);
    expect(isComplete({ ...form, endTime: "" })).toBe(false);
    expect(isComplete({ ...form, allDay: true, endTime: "" })).toBe(true);
    // A date that is not finished typing.
    expect(isComplete({ ...form, endDate: "0002-11-29" })).toBe(false);
  });
});

describe("what was changed", () => {
  const form = formFrom(event());

  it("is nothing for an untouched form", () => {
    expect(changesBetween(form, { ...form })).toEqual({});
    // The hidden times of an all-day event, and an own rule that says what the choice said.
    const day = { ...form, allDay: true };
    expect(changesBetween(day, { ...day, startTime: "08:00" })).toEqual({});
    const weekly = { ...form, repeat: { kind: "weekly" as const } };
    expect(changesBetween(weekly, { ...weekly, repeat: customFrom(weekly.repeat, weekly.startDate) })).toEqual({});
  });

  it("is only the fields touched, the times as one", () => {
    expect(changesBetween(form, { ...form, title: "Innebandy", location: "" })).toEqual({
      title: "Innebandy",
      location: "",
    });
    expect(changesBetween(form, { ...form, endTime: "11:30", notes: "x" })).toEqual({
      when: { allDay: false, startDate: "2026-11-29", startTime: "10:00", endDate: "2026-11-29", endTime: "11:30" },
      notes: "x",
    });
    expect(changesBetween(form, { ...form, repeat: { kind: "daily" } })).toEqual({ repeat: { kind: "daily" } });
  });

  it("is not Upprepas when only the date of a weekly event moves", () => {
    const weekly = { ...form, repeat: { kind: "weekly" as const } };
    expect(changesBetween(weekly, { ...weekly, startDate: "2026-11-30", endDate: "2026-11-30" })).not.toHaveProperty(
      "repeat",
    );
  });
});

describe("an own rule to start from", () => {
  const never = { kind: "never" as const };

  it("says what the current choice says", () => {
    expect(customFrom({ kind: "biweekly" }, "2026-11-29")).toEqual({
      kind: "custom",
      interval: 2,
      unit: "week",
      weekdays: ["SU"],
      end: never,
    });
    expect(customFrom({ kind: "daily" }, "2026-11-29")).toMatchObject({ interval: 1, unit: "day" });
    expect(customFrom({ kind: "monthly" }, "2026-11-29")).toMatchObject({ interval: 1, unit: "month" });
    expect(customFrom({ kind: "yearly" }, "2026-11-29")).toMatchObject({ interval: 1, unit: "year" });
  });

  it("is every week on the start's weekday for an event that did not repeat", () => {
    expect(customFrom({ kind: "none" }, "2026-11-30")).toMatchObject({ interval: 1, unit: "week", weekdays: ["MO"] });
  });
});

describe("what an own rule is saved with", () => {
  const form = formFrom(event());

  it("does not end before the event starts", () => {
    const repeat = { ...customFrom({ kind: "weekly" }, form.startDate), end: { kind: "until" as const, date: "2026-11-01" } };
    expect(normalized({ ...form, repeat }).repeat).toMatchObject({ end: { kind: "until", date: "2026-11-29" } });
    expect(normalized(form)).toEqual(form);
  });

  it("ends, to begin with, a month after the start", () => {
    expect(monthLater("2026-11-29")).toBe("2026-12-29");
    expect(monthLater("2026-12-31")).toBe("2027-01-31");
    expect(monthLater("2027-01-31")).toBe("2027-02-28");
  });
});
