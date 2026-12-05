// The form that changes an event: its values as Google's event gives them, and what was changed.
// Pure.
import { CALENDAR_DAYS, eventTimes, type CalendarEvent, type CalendarEventTime } from "./calendar";
import { addDays, formatTime, todayIso } from "./dates";
import { noteParts } from "./event-notes";
import { daysBetween, parseRepeat, ruleFor, weekdayOf, type CustomRepeat, type Repeat, type RepeatUnit } from "./event-repeat";

/** When an event is. An all-day one ends on its last day; its times are kept but not used. */
export type EventWhen = { allDay: boolean; startDate: string; startTime: string; endDate: string; endTime: string };
export type EventForm = EventWhen & { title: string; location: string; notes: string; repeat: Repeat };
/** Only what the person changed, so that what others changed meanwhile stays. */
export type EventChanges = {
  title?: string;
  when?: EventWhen;
  repeat?: Repeat;
  location?: string;
  notes?: string;
};

const address = (text: string) => text.replace(/^https?:\/\//i, "").replace(/\/$/, "");

/** Notes as text to type in. A link whose words are not its address gets the address after them. */
function plainNotes(description: string | null | undefined): string {
  return noteParts(description)
    .map(({ text, href }) => (href && address(href) !== address(text) ? `${text} (${href})` : text))
    .join("");
}

export function formFrom(event: CalendarEvent): EventForm {
  const when = eventTimes(event.start, event.end);
  const ruleDay = (start: CalendarEventTime) => eventTimes(start, start).startDate;
  return {
    title: event.title ?? "",
    ...when,
    repeat: !event.seriesId
      ? { kind: "none" }
      : event.rule
        ? parseRepeat(event.rule.lines, ruleDay(event.rule.start))
        : { kind: "google" },
    location: event.location ?? "",
    notes: plainNotes(event.description),
  };
}

export const endsBeforeStart = ({ allDay, startDate, startTime, endDate, endTime }: EventWhen) =>
  allDay ? endDate < startDate : `${endDate}T${endTime}` < `${startDate}T${startTime}`;

/** A year being typed passes through 0002 on its way to 2026. */
export const isDay = (day: string) => /^(19|[2-9]\d)\d\d-\d\d-\d\d$/.test(day);
export const isClock = (time: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

export const isComplete = ({ allDay, startDate, startTime, endDate, endTime }: EventWhen) =>
  isDay(startDate) && isDay(endDate) && (allDay || (isClock(startTime) && isClock(endTime)));

/** Whether two choices of Upprepas say the same, for an event that starts on `startDate`. */
export function sameRepeat(a: Repeat, b: Repeat, startDate: string): boolean {
  if (a.kind === "google" || b.kind === "google") return a.kind === b.kind;
  return ruleFor(a, startDate, false).join() === ruleFor(b, startDate, false).join();
}

export function changesBetween(initial: EventForm, form: EventForm): EventChanges {
  const changes: EventChanges = {};
  if (form.title !== initial.title) changes.title = form.title;
  const { allDay, startDate, startTime, endDate, endTime } = form;
  const moved =
    allDay !== initial.allDay ||
    startDate !== initial.startDate ||
    endDate !== initial.endDate ||
    (!allDay && (startTime !== initial.startTime || endTime !== initial.endTime));
  if (moved) changes.when = { allDay, startDate, startTime, endDate, endTime };
  if (!sameRepeat(initial.repeat, form.repeat, initial.startDate)) changes.repeat = form.repeat;
  if (form.location !== initial.location) changes.location = form.location;
  if (form.notes !== initial.notes) changes.notes = form.notes;
  return changes;
}

/** An own rule that starts out saying what the current choice says. */
export function customFrom(repeat: Repeat, startDate: string): CustomRepeat {
  if (repeat.kind === "custom") return repeat;
  const units: Partial<Record<Repeat["kind"], RepeatUnit>> = { daily: "day", monthly: "month", yearly: "year" };
  const unit = units[repeat.kind] ?? "week";
  return {
    kind: "custom",
    interval: repeat.kind === "biweekly" ? 2 : 1,
    unit,
    weekdays: [weekdayOf(startDate)],
    end: { kind: "never" },
  };
}

/** The same day a month on, or the last day of a month that is shorter. */
export function monthLater(day: string): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  const length = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date, length))).toISOString().slice(0, 10);
}

/** The form as it is saved: a rule never ends before the event starts. */
export function normalized(form: EventForm): EventForm {
  const { repeat, startDate } = form;
  if (repeat.kind !== "custom" || repeat.end.kind !== "until" || repeat.end.date >= startDate) return form;
  return { ...form, repeat: { ...repeat, end: { kind: "until", date: startDate } } };
}

const DAY_MINUTES = 24 * 60;
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const clock = (total: number) =>
  `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;

/**
 * Where Slutar goes when Börjar is moved to `next`'s start: as long after it as in `kept`, the last
 * whole time that did not end before it started. An all-day event keeps its number of days.
 */
export function movedEnd(kept: EventWhen, next: EventWhen): Pick<EventWhen, "endDate" | "endTime"> {
  const days = daysBetween(kept.startDate, kept.endDate);
  if (next.allDay) return { endDate: addDays(next.startDate, days), endTime: next.endTime };
  const end = minutes(next.startTime) + days * DAY_MINUTES + minutes(kept.endTime) - minutes(kept.startTime);
  return {
    endDate: addDays(next.startDate, Math.floor(end / DAY_MINUTES)),
    endTime: clock(((end % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES),
  };
}

/** The form a new event starts from: today at the next whole hour, an hour long. */
export function newForm(now: Date): EventForm {
  const hour = Number(formatTime(now).slice(0, 2)) + 1;
  const startDate = addDays(todayIso(now), Math.floor(hour / 24));
  const startTime = clock((hour % 24) * 60);
  const start = { allDay: false, startDate, startTime, endDate: startDate, endTime: startTime };
  const anHour = { ...start, startTime: "00:00", endTime: "01:00" };
  return { title: "", ...start, ...movedEnd(anHour, start), repeat: { kind: "none" }, location: "", notes: "" };
}

const monthDay = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "long", timeZone: "UTC" });

/** The note after adding; one beyond the list says from when it shows there. */
export function addedNote(title: string, firstDay: string, today: string): string {
  const added = `${title} är tillagd`;
  if (firstDay <= addDays(today, CALENDAR_DAYS)) return added;
  const from = monthDay.format(new Date(`${addDays(firstDay, -CALENDAR_DAYS)}T00:00:00Z`));
  return `${added}. Den syns här från ${from}.`;
}
