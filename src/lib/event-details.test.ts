import { describe, expect, it } from "vitest";
import type { CalendarEvent, CalendarView } from "./calendar";
import { eventDetails, mapLink, nextSheet, repeatLabel, type EventDetails } from "./event-details";

/** Sunday 29 November 2026, 12:00 in Stockholm. */
const now = new Date("2026-11-29T11:00:00Z");
const FAMILY = "family0123@group.calendar.google.com";
const members = [
  { name: "Anna Andersson", email: "Anna@Exempel.se" },
  { name: "Ola Andersson", email: "ola@exempel.se" },
];
const details = (event: Partial<CalendarEvent>, viewerEmail = "ola@exempel.se") =>
  eventDetails(
    {
      id: "e",
      title: "Simskola",
      location: null,
      start: { dateTime: "2026-11-29T10:00:00+01:00" },
      end: { dateTime: "2026-11-29T11:00:00+01:00" },
      ...event,
    },
    { now, members, calendarId: FAMILY, viewerEmail },
  );
const timed = (start: string, end: string) => details({ start: { dateTime: start }, end: { dateTime: end } }).when;
/** `end` is exclusive, as Google gives it. */
const allDay = (start: string, end: string) => details({ start: { date: start }, end: { date: end } }).when;

describe("what the sheet of a bare event holds", () => {
  it("is the title, when, and nothing else", () => {
    expect(details({})).toEqual({
      id: "e",
      seriesId: null,
      firstDay: "2026-11-29",
      title: "Simskola",
      when: ["söndag 29 november", "10:00–11:00"],
      place: null,
      notes: [],
      repeats: null,
      guests: [],
      creator: null,
      form: null,
      guestMail: false,
    });
  });

  it("names an event without a title (Ingen titel)", () => {
    expect(details({ title: " " }).title).toBe("(Ingen titel)");
  });
});

describe("when", () => {
  it("reads an all-day event as its day over Heldag", () => {
    expect(allDay("2026-12-01", "2026-12-02")).toEqual(["tisdag 1 december", "Heldag"]);
  });

  it("shows the first and last day of an event over several days", () => {
    expect(allDay("2026-12-04", "2026-12-07")).toEqual(["fredag 4 december – söndag 6 december", "Heldag"]);
  });

  it("shows both ends with their days when a timed event crosses midnight", () => {
    expect(timed("2026-11-29T22:00:00+01:00", "2026-11-30T02:00:00+01:00")).toEqual([
      "söndag 29 november 22:00 – måndag 30 november 02:00",
    ]);
    expect(timed("2026-11-29T22:00:00+01:00", "2026-12-01T00:00:00+01:00")).toEqual([
      "söndag 29 november 22:00 – tisdag 1 december 00:00",
    ]);
  });

  it("keeps one that ends at midnight to its own day", () => {
    expect(timed("2026-11-29T22:00:00+01:00", "2026-11-30T00:00:00+01:00")).toEqual(["söndag 29 november", "22:00–00:00"]);
  });

  it("reads times in Stockholm", () => {
    expect(timed("2026-11-29T09:00:00Z", "2026-11-29T10:00:00Z")).toEqual(["söndag 29 november", "10:00–11:00"]);
  });

  it("carries the year when it is not this year", () => {
    expect(allDay("2027-01-01", "2027-01-02")).toEqual(["fredag 1 januari 2027", "Heldag"]);
    expect(allDay("2026-12-31", "2027-01-02")).toEqual(["torsdag 31 december – fredag 1 januari 2027", "Heldag"]);
    expect(timed("2026-12-31T22:00:00+01:00", "2027-01-01T02:00:00+01:00")).toEqual([
      "torsdag 31 december 22:00 – fredag 1 januari 2027 02:00",
    ]);
  });
});

describe("the place", () => {
  it("is the part before the first comma, and the rest apart", () => {
    expect(details({ location: "Valhallabadet, Valhallavägen 145,\nStockholm" }).place).toEqual({
      name: "Valhallabadet",
      rest: "Valhallavägen 145, Stockholm",
      full: "Valhallabadet, Valhallavägen 145, Stockholm",
    });
  });

  it("has no second part without a comma, or with nothing on one side of it", () => {
    expect(details({ location: "Sälen" }).place).toEqual({ name: "Sälen", rest: null, full: "Sälen" });
    expect(details({ location: "Sälen," }).place).toMatchObject({ name: "Sälen", rest: null });
    expect(details({ location: ", Sälen" }).place).toMatchObject({ name: "Sälen", rest: null });
  });

  it("is left out when blank", () => {
    expect(details({ location: " , " }).place).toBeNull();
  });
});

describe("how often it repeats", () => {
  const sunday = { dateTime: "2026-11-29T10:00:00+01:00" };
  const label = (...lines: string[]) => repeatLabel({ lines, start: sunday });

  it.each([
    ["Varje dag", "FREQ=DAILY"],
    ["Varje söndag", "FREQ=WEEKLY;WKST=MO;BYDAY=SU"],
    ["Varje tisdag", "FREQ=WEEKLY;BYDAY=TU"],
    ["Varannan vecka", "FREQ=WEEKLY;INTERVAL=2;BYDAY=SU"],
    ["Varje månad", "FREQ=MONTHLY;BYDAY=-1SU"],
    ["Varje år", "FREQ=YEARLY;BYMONTH=11;BYMONTHDAY=29"],
    ["Varje dag, 10 gånger", "FREQ=DAILY;INTERVAL=1;COUNT=10"],
    ["Varje tisdag, till 1 januari 2027", "FREQ=WEEKLY;UNTIL=20270101T000000Z;BYDAY=TU"],
    ["Var 3:e söndag", "FREQ=WEEKLY;INTERVAL=3"],
    ["Varje måndag, tisdag, onsdag, torsdag och fredag", "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"],
    ["Återkommande", "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1"],
    ["Återkommande", "FREQ=HOURLY"],
  ])("reads %s for %s", (words, rule) => {
    expect(label(`RRULE:${rule}`)).toBe(words);
  });

  it("takes the weekday from the series' start, in Stockholm, when the rule names none", () => {
    expect(label("RRULE:FREQ=WEEKLY")).toBe("Varje söndag");
    expect(repeatLabel({ lines: ["RRULE:FREQ=WEEKLY"], start: { date: "2026-12-04" } })).toBe("Varje fredag");
    expect(repeatLabel({ lines: ["RRULE:FREQ=WEEKLY"], start: { dateTime: "2026-11-29T23:30:00Z" } })).toBe("Varje måndag");
  });

  it("disregards skipped dates, and is only Återkommande with added ones or several rules", () => {
    expect(label("EXDATE;TZID=Europe/Stockholm:20261206T100000", "RRULE:FREQ=DAILY")).toBe("Varje dag");
    expect(label("RRULE:FREQ=DAILY", "RDATE:20261206T100000Z")).toBe("Återkommande");
    expect(label("RRULE:FREQ=DAILY", "RRULE:FREQ=YEARLY")).toBe("Återkommande");
    expect(label()).toBe("Återkommande");
  });

  it("is on a repeating event's sheet, whether or not its rule is known", () => {
    expect(details({ seriesId: "s" }).repeats).toBe("Återkommande");
    expect(details({ seriesId: "s", rule: { lines: ["RRULE:FREQ=DAILY"], start: sunday } })).toMatchObject({
      seriesId: "s",
      repeats: "Varje dag",
    });
  });
});

describe("who is invited, and who made it", () => {
  it("goes by the Hemmafix first name at home, else Google's name, else the address", () => {
    const event = details({
      guests: [
        { email: "anna@exempel.se", name: "Annie A", answer: "accepted" },
        { email: "OLA@exempel.se", name: null, answer: "tentative" },
        { email: "lisa@gmail.com", name: "Lisa Berg", answer: "needsAction" },
        { email: "per.holm@gmail.com", name: " ", answer: "declined" },
        { email: null, name: "Utan adress", answer: null },
        { email: null, name: null, answer: "accepted" },
        { email: "rum@resource.calendar.google.com", name: "Rum", answer: "accepted", resource: true },
        { email: FAMILY, name: "Familjen", answer: "accepted" },
        { email: FAMILY.toUpperCase(), name: "Familjen", answer: "declined" },
        { email: null, name: "Familjen Kurelid", answer: "declined", self: true },
      ],
    });
    expect(event.guests).toEqual([
      { name: "Anna", answer: "Kommer" },
      { name: "Ola", answer: "Kanske" },
      { name: "Lisa Berg", answer: "Har inte svarat" },
      { name: "per.holm@gmail.com", answer: "Kommer inte" },
      { name: "Utan adress", answer: "Har inte svarat" },
    ]);
  });

  it("names the creator the same way", () => {
    expect(details({ creator: { email: "anna@exempel.se", name: null } }).creator).toBe("Anna");
    expect(details({ creator: { email: "lisa@gmail.com", name: "Lisa Berg" } }).creator).toBe("Lisa Berg");
    expect(details({ creator: { email: "lisa@gmail.com", name: null } }).creator).toBe("lisa@gmail.com");
    expect(details({ creator: { email: null, name: null } }).creator).toBeNull();
  });
});

describe("what its creator may change", () => {
  const creator = { email: "Ola@Exempel.se", name: null };

  it("comes with the form's values, for the creator alone", () => {
    expect(details({ creator }).form).toMatchObject({ title: "Simskola", startTime: "10:00" });
    expect(details({ creator }, "anna@exempel.se").form).toBeNull();
    expect(details({ creator: { email: null, name: "Ola Andersson" } }).form).toBeNull();
    expect(details({}, "").form).toBeNull();
  });

  it("says whether anyone else is invited, and so gets a mail", () => {
    const guest = (email: string, over = {}) => ({ email, name: null, answer: null, ...over });
    const mail = (...guests: ReturnType<typeof guest>[]) => details({ creator, guests }).guestMail;
    expect(mail()).toBe(false);
    expect(mail(guest("ola@exempel.se"), guest(FAMILY), guest("rum@x.se", { resource: true }))).toBe(false);
    expect(mail(guest(FAMILY.toUpperCase()), guest("familjen@x.se", { self: true }))).toBe(false);
    expect(mail(guest("ola@exempel.se"), guest("anna@exempel.se"))).toBe(true);
  });

  it("goes by the first series for one that Hemmafix cut off from it", () => {
    expect(details({ seriesId: "new", originSeriesId: "old" }).seriesId).toBe("old");
  });
});

describe("the map a place opens", () => {
  const place = "Bad & Co, Gatan 1";
  const query = "Bad%20%26%20Co%2C%20Gatan%201";

  it("is the phone's own map app", () => {
    expect(mapLink(place, { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7)", maxTouchPoints: 5 })).toEqual({
      href: `geo:0,0?q=${query}`,
      newTab: false,
    });
    expect(mapLink(place, { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", maxTouchPoints: 5 })).toEqual({
      href: `https://maps.apple.com/?q=${query}`,
      newTab: true,
    });
    // An iPad says it is a Mac, but has fingers.
    expect(mapLink(place, { userAgent: "Mozilla/5.0 (Macintosh)", maxTouchPoints: 5 }).href).toContain("maps.apple.com");
  });

  it("is Google Maps in a new tab on a computer", () => {
    for (const userAgent of ["Mozilla/5.0 (Macintosh)", "Mozilla/5.0 (Windows NT 10.0)"]) {
      expect(mapLink(place, { userAgent, maxTouchPoints: 0 })).toEqual({
        href: `https://www.google.com/maps/search/?api=1&query=${query}`,
        newTab: true,
      });
    }
  });
});

describe("an open sheet after a new reading", () => {
  const open = details({ id: "s_1", seriesId: "s" });
  const sheet = { details: open, deleted: false };
  const ok = (...events: EventDetails[]): CalendarView => ({
    state: "ok",
    days: [],
    details: Object.fromEntries(events.map((e) => [e.id, e])),
    mayChange: true,
  });

  it("shows what is there now", () => {
    const changed = { ...open, title: "Innebandy" };
    expect(nextSheet(sheet, ok(changed), "s_1")).toEqual({ details: changed, deleted: false });
  });

  it("follows the occurrence on the same day when the series got new ids", () => {
    const moved = details({ id: "s_2", seriesId: "s" });
    const later = { ...details({ id: "s_3", seriesId: "s" }), firstDay: "2026-12-06" };
    expect(nextSheet(sheet, ok(later, moved), "s_1")).toEqual({ details: moved, deleted: false });
    expect(nextSheet(sheet, ok(later), "s_1")).toEqual({ details: open, deleted: true });
  });

  it("follows it into the new series that an edit of this and the following ones makes", () => {
    const split = details({ id: "s_R20261129T090000_2", seriesId: "s_R20261129T090000" });
    expect(nextSheet(sheet, ok(split), "s_1")).toEqual({ details: split, deleted: false });
    // And from one such series into the next.
    const again = details({ id: "s_R20261129T100000_3", seriesId: "s_R20261129T100000" });
    expect(nextSheet({ details: split, deleted: false }, ok(again), split.id)).toEqual({ details: again, deleted: false });
  });

  it("does not mistake another one-off event on the day for it", () => {
    const single = { details: details({}), deleted: false };
    expect(nextSheet(single, ok(details({ id: "other" })), "e")).toEqual({ ...single, deleted: true });
  });

  it("says deleted only when the reading looked for this event, keeping what was last read", () => {
    expect(nextSheet(sheet, ok(), "s_1")).toEqual({ details: open, deleted: true });
    expect(nextSheet(sheet, ok(), undefined)).toBe(sheet);
    expect(nextSheet(sheet, ok(), "other")).toBe(sheet);
  });

  it("shows it again if it comes back", () => {
    expect(nextSheet({ details: open, deleted: true }, ok(open), "s_1")).toEqual({ details: open, deleted: false });
  });

  it("stays as it was while Google cannot be read", () => {
    expect(nextSheet(sheet, { state: "unreachable" }, "s_1")).toBe(sheet);
  });

  it("closes when there is no calendar to read any more", () => {
    expect(nextSheet(sheet, { state: "needs-access" }, "s_1")).toBeNull();
    expect(nextSheet(sheet, { state: "no-calendar", mayChange: true }, "s_1")).toBeNull();
  });
});
