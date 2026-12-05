// The pure rules of adding an event: what the new form holds, what Google is sent, the note
// afterwards, the way back from Google and what may be sent to the server.
import { describe, expect, it } from "vitest";
import { calendarLinkRequest, returnsToNewEvent } from "./calendar";
import { readDraft } from "./event-draft";
import { addedNote, movedEnd, newForm, type EventForm } from "./event-form";
import { planNew } from "./event-writes";
import { calendarEventNew } from "./validation";

/** Saturday 5 December 2026, 14:20 in Stockholm. */
const now = new Date("2026-12-05T13:20:00Z");
const form = newForm(now);

describe("the new event's form", () => {
  it("starts empty, today at the next whole hour, an hour long", () => {
    expect(form).toEqual({
      title: "",
      allDay: false,
      startDate: "2026-12-05",
      startTime: "15:00",
      endDate: "2026-12-05",
      endTime: "16:00",
      repeat: { kind: "none" },
      location: "",
      notes: "",
    });
  });

  it("takes the next hour also on the hour, and tomorrow's midnight late at night", () => {
    expect(newForm(new Date("2026-12-05T14:00:00Z")).startTime).toBe("16:00");
    expect(newForm(new Date("2026-12-05T22:30:00Z"))).toMatchObject({
      startDate: "2026-12-06",
      startTime: "00:00",
      endDate: "2026-12-06",
      endTime: "01:00",
    });
  });
});

describe("moving Börjar", () => {
  it("takes Slutar along, keeping the length", () => {
    expect(movedEnd(form, { ...form, startTime: "23:30" })).toEqual({ endDate: "2026-12-06", endTime: "00:30" });
    expect(movedEnd(form, { ...form, startDate: "2026-12-24" })).toEqual({ endDate: "2026-12-24", endTime: "16:00" });
  });

  it("keeps the number of days of an all-day event, and leaves its times", () => {
    const days = { ...form, allDay: true, endDate: "2026-12-07" };
    expect(movedEnd(days, { ...days, startDate: "2026-12-30" })).toEqual({ endDate: "2027-01-01", endTime: "16:00" });
  });
});

describe("the note after adding", () => {
  it("says only that it is added while the list shows the day", () => {
    expect(addedNote("Fika", "2026-12-19", "2026-12-05")).toBe("Fika är tillagd");
    expect(addedNote("Fika", "2026-12-01", "2026-12-05")).toBe("Fika är tillagd");
  });

  it("says from when it shows when it is further away", () => {
    expect(addedNote("Midsommar", "2027-06-20", "2026-12-05")).toBe("Midsommar är tillagd. Den syns här från 6 juni.");
  });
});

describe("what Google is sent", () => {
  const filled: EventForm = { ...form, title: "Fika" };

  it("is the title and the times, leaving out what is empty", () => {
    expect(planNew(filled)).toEqual({
      body: {
        summary: "Fika",
        start: { dateTime: "2026-12-05T15:00:00", timeZone: "Europe/Stockholm" },
        end: { dateTime: "2026-12-05T16:00:00", timeZone: "Europe/Stockholm" },
      },
      firstDay: "2026-12-05",
      repeats: false,
    });
  });

  it("ends an all-day event the day after its last, and takes place and notes", () => {
    expect(planNew({ ...filled, allDay: true, location: "Badet", notes: "Handduk" }).body).toEqual({
      summary: "Fika",
      location: "Badet",
      description: "Handduk",
      start: { date: "2026-12-05" },
      end: { date: "2026-12-06" },
    });
  });

  it("starts a repeating event on the first day its choice holds", () => {
    const mondays = {
      kind: "custom" as const,
      interval: 1,
      unit: "week" as const,
      weekdays: ["MO" as const],
      end: { kind: "never" as const },
    };
    expect(planNew({ ...filled, repeat: mondays })).toMatchObject({
      body: { recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO"], start: { dateTime: "2026-12-07T15:00:00" } },
      firstDay: "2026-12-07",
      repeats: true,
    });
  });
});

describe("what may be added", () => {
  const input = { ...form, title: "  Fika  " };

  it("trims the title", () => {
    expect(calendarEventNew.parse(input).title).toBe("Fika");
  });

  it.each([
    ["no title", { title: "   " }],
    ["an end before the start", { endTime: "14:00" }],
    ["a rule made in Google", { repeat: { kind: "google" } }],
    ["a title too long", { title: "x".repeat(1025) }],
  ])("refuses %s", (_, over) => {
    expect(calendarEventNew.safeParse({ ...input, ...over }).success).toBe(false);
  });
});

describe("the way to Google and back", () => {
  it("comes back to a new event only after agreeing", () => {
    expect(calendarLinkRequest({ newEvent: true })).toMatchObject({
      callbackURL: "/kalender?ny=ja",
      errorCallbackURL: "/kalender",
    });
    expect(returnsToNewEvent("?ny=ja")).toBe(true);
    expect(returnsToNewEvent("")).toBe(false);
  });

  it("brings back what was typed, and nothing that is not a form", () => {
    const draft = { initial: form, values: { ...form, title: "Fika" } };
    expect(readDraft(JSON.stringify(draft))).toEqual(draft);
    expect(readDraft(null)).toBeNull();
    expect(readDraft("not json")).toBeNull();
    expect(readDraft('{"values":1}')).toBeNull();
  });
});
