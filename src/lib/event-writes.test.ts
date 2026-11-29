import { describe, expect, it } from "vitest";
import type { EventWhen } from "./event-form";
import { planChange, planRemoval, type StoredEvent } from "./event-writes";

const stockholm = "Europe/Stockholm";
const at = (day: string, time: string) => ({ dateTime: `${day}T${time}:00+01:00`, timeZone: stockholm });
/** What is sent for a clock time. */
const sent = (day: string, time: string) => ({ dateTime: `${day}T${time}:00`, timeZone: stockholm, date: null });
const sentDay = (date: string) => ({ date, dateTime: null, timeZone: null });
/** The same in a new event, which takes no nulls. */
const created = (day: string, time: string) => ({ dateTime: `${day}T${time}:00`, timeZone: stockholm });

const single: StoredEvent = {
  id: "one",
  seriesId: null,
  originalStart: null,
  start: at("2026-11-29", "10:00"),
  end: at("2026-11-29", "11:00"),
  recurrence: [],
  originSeriesId: null,
  copy: { summary: "Simskola", location: "Badet", attendees: [{ email: "bo@x.se" }] },
};
/** Sundays 10–11 from 15 November. */
const series: StoredEvent = {
  ...single,
  id: "s",
  start: at("2026-11-15", "10:00"),
  end: at("2026-11-15", "11:00"),
  recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU"],
};
/** The third one, 29 November. */
const occurrence: StoredEvent = {
  ...single,
  id: "s_20261129T090000Z",
  seriesId: "s",
  originalStart: at("2026-11-29", "10:00"),
};
const when = (over: Partial<EventWhen> = {}): EventWhen => ({
  allDay: false,
  startDate: "2026-11-29",
  startTime: "10:00",
  endDate: "2026-11-29",
  endTime: "11:00",
  ...over,
});
const later = when({ startTime: "10:30", endTime: "12:00" });
const monday = when({ startDate: "2026-11-30", endDate: "2026-11-30" });

describe("changing a one-off event", () => {
  const change = (changes: Parameters<typeof planChange>[0]["changes"]) =>
    planChange({ event: single, series: null, changes, before: 0 });

  it("sends only what was changed", () => {
    expect(change({ title: "Innebandy", notes: "", location: "Hallen" })).toEqual({
      operation: { kind: "patch", id: "one", body: { summary: "Innebandy", description: "", location: "Hallen" } },
      show: { kind: "event", id: "one" },
    });
  });

  it("sends new times as Stockholm's clock", () => {
    expect(change({ when: later }).operation).toEqual({
      kind: "patch",
      id: "one",
      body: { start: sent("2026-11-29", "10:30"), end: sent("2026-11-29", "12:00") },
    });
  });

  it("sends an all-day event with the day after its last as its end", () => {
    expect(change({ when: when({ allDay: true, endDate: "2026-11-30" }) }).operation).toMatchObject({
      body: { start: sentDay("2026-11-29"), end: sentDay("2026-12-01") },
    });
  });

  it("makes it repeat, from its start, with its times", () => {
    expect(change({ repeat: { kind: "weekly" } })).toEqual({
      operation: {
        kind: "patch",
        id: "one",
        body: {
          start: sent("2026-11-29", "10:00"),
          end: sent("2026-11-29", "11:00"),
          recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU"],
        },
      },
      show: { kind: "series", id: "one", from: "2026-11-29" },
    });
  });
});

describe("changing a repeating event", () => {
  const change = (
    scope: "this" | "following" | "all",
    changes: Parameters<typeof planChange>[0]["changes"],
    over: { event?: StoredEvent; series?: StoredEvent; before?: number } = {},
  ) => planChange({ event: occurrence, series, before: 2, scope, changes, ...over });

  it("this time: changes the occurrence alone", () => {
    expect(change("this", { title: "Prov", when: monday })).toEqual({
      operation: {
        kind: "patch",
        id: occurrence.id,
        body: { summary: "Prov", start: sent("2026-11-30", "10:00"), end: sent("2026-11-30", "11:00") },
      },
      show: { kind: "event", id: occurrence.id },
    });
  });

  it("this time: cannot change Upprepas, and a series needs to be told which times", () => {
    expect(() => change("this", { repeat: { kind: "daily" } })).toThrow();
    expect(() => planChange({ event: occurrence, series, changes: {}, before: 0 })).toThrow();
  });

  it("all times: changes the series, and nothing that was left alone", () => {
    expect(change("all", { title: "Innebandy" })).toEqual({
      operation: { kind: "patch", id: "s", body: { summary: "Innebandy" } },
      show: { kind: "event", id: occurrence.id },
    });
  });

  it("all times: moves the whole series by as much as the occurrence was moved", () => {
    expect(change("all", { when: later }).operation).toEqual({
      kind: "patch",
      id: "s",
      body: {
        start: sent("2026-11-15", "10:30"),
        end: sent("2026-11-15", "12:00"),
        recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU"],
      },
    });
    expect(change("all", { when: monday })).toMatchObject({
      operation: {
        body: {
          start: sent("2026-11-16", "10:00"),
          end: sent("2026-11-16", "11:00"),
          recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO"],
        },
      },
      show: { kind: "series", id: "s", from: "2026-11-30" },
    });
  });

  it("all times: keeps the series' own clock when only the day of a moved occurrence changes", () => {
    const moved = { ...occurrence, start: at("2026-11-29", "15:00"), end: at("2026-11-29", "16:00") };
    const next = when({ startDate: "2026-11-30", endDate: "2026-11-30", startTime: "15:00", endTime: "16:00" });
    expect(change("all", { when: next }, { event: moved }).operation).toMatchObject({
      body: { start: sent("2026-11-16", "10:00"), end: sent("2026-11-16", "11:00") },
    });
  });

  it("all times with a new rule: starts the series in step with the occurrence", () => {
    expect(change("all", { repeat: { kind: "biweekly" } }).operation).toMatchObject({
      id: "s",
      body: {
        start: sent("2026-11-15", "10:00"),
        end: sent("2026-11-15", "11:00"),
        recurrence: ["RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=SU"],
      },
    });
    expect(change("all", { repeat: { kind: "monthly" } })).toMatchObject({
      operation: { body: { start: sent("2026-11-29", "10:00") } },
      show: { kind: "series", id: "s", from: "2026-11-29" },
    });
  });

  it("all times without repeating: leaves one event, as the form has it", () => {
    expect(change("all", { repeat: { kind: "none" } })).toEqual({
      operation: {
        kind: "patch",
        id: "s",
        body: { start: sent("2026-11-29", "10:00"), end: sent("2026-11-29", "11:00"), recurrence: [] },
      },
      show: { kind: "event", id: "s" },
    });
  });

  it("this and the following: ends the series before it and starts a new one with what it had", () => {
    expect(change("following", { title: "Innebandy" })).toEqual({
      operation: {
        kind: "split",
        insert: {
          ...occurrence.copy,
          summary: "Innebandy",
          start: at("2026-11-29", "10:00"),
          end: { dateTime: "2026-11-29T10:00:00.000Z", timeZone: stockholm },
          recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU"],
          extendedProperties: { private: { hemmafixSeries: "s" } },
        },
        end: { id: "s", recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=20261129T085959Z"] },
      },
      show: { kind: "inserted", from: "2026-11-29" },
    });
  });

  it("this and the following: takes the rest of a counted series, moved", () => {
    const counted = { ...series, recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU;COUNT=10"], originSeriesId: "first" };
    expect(change("following", { when: monday }, { series: counted }).operation).toMatchObject({
      insert: {
        start: created("2026-11-30", "10:00"),
        recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=8"],
        extendedProperties: { private: { hemmafixSeries: "first" } },
      },
      end: { recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=20261129T085959Z"] },
    });
  });

  it("this and the following: gives the new series the new rule, or none", () => {
    expect(change("following", { repeat: { kind: "daily" } }).operation).toMatchObject({
      insert: { recurrence: ["RRULE:FREQ=DAILY"], start: created("2026-11-29", "10:00") },
    });
    const once = change("following", { repeat: { kind: "none" } });
    expect(once.operation).toMatchObject({ insert: { recurrence: [], start: created("2026-11-29", "10:00") } });
    expect(once.show).toEqual({ kind: "inserted", from: "2026-11-29" });
  });

  it("this and the following, from the first one: is all times", () => {
    const first = { ...occurrence, originalStart: { dateTime: "2026-11-15T09:00:00Z" } };
    expect(change("following", { title: "Ny" }, { event: first }).operation).toEqual({
      kind: "patch",
      id: "s",
      body: { summary: "Ny" },
    });
  });

  it("this and the following, of an all-day series", () => {
    const days = { ...series, start: { date: "2026-11-15" }, end: { date: "2026-11-16" } };
    const one = {
      ...occurrence,
      originalStart: { date: "2026-11-29" },
      start: { date: "2026-11-29" },
      end: { date: "2026-11-30" },
    };
    expect(change("following", { title: "x" }, { series: days, event: one }).operation).toMatchObject({
      insert: { start: { date: "2026-11-29" }, end: { date: "2026-11-30" } },
      end: { recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=20261128"] },
    });
  });
});

describe("removing", () => {
  const remove = (scope: "this" | "following" | "all", event = occurrence) =>
    planRemoval({ event, series, scope });

  it("removes a one-off event", () => {
    expect(planRemoval({ event: single, series: null })).toEqual({ kind: "delete", id: "one" });
  });

  it("removes this time, or the whole series", () => {
    expect(remove("this")).toEqual({ kind: "delete", id: occurrence.id });
    expect(remove("all")).toEqual({ kind: "delete", id: "s" });
  });

  it("ends the series before this time", () => {
    expect(remove("following")).toEqual({
      kind: "patch",
      id: "s",
      body: { recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=20261129T085959Z"] },
    });
    expect(remove("following", { ...occurrence, originalStart: series.start })).toEqual({ kind: "delete", id: "s" });
  });
});
