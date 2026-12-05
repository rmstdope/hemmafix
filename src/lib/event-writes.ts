// What is sent to Google to change or remove an event. Pure: the server reads the event, asks here
// and carries out the answer (src/server/calendar-write.ts).
import { eventTimes, type CalendarEventTime } from "./calendar";
import { addDays, HOME_TIME_ZONE } from "./dates";
import { originalSeries } from "./event-details";
import type { EventChanges, EventForm, EventWhen } from "./event-form";
import { alignStart, countLess, daysBetween, endBefore, ruleFor, shiftRule } from "./event-repeat";

/** The private property of a series that Hemmafix cut off from another: the first one's id. */
export const ORIGIN_PROPERTY = "hemmafixSeries";

type Time = CalendarEventTime & { timeZone?: string };

/** An event, occurrence or series as Google holds it. */
export type StoredEvent = {
  id: string;
  /** The repeating event this is one occurrence of. */
  seriesId: string | null;
  /** When the series' rule put this occurrence, wherever it is now. */
  originalStart: Time | null;
  start: Time;
  end: Time;
  /** A series' recurrence lines. */
  recurrence: string[];
  originSeriesId: string | null;
  /** The fields a new series takes along, as Google gave them. */
  copy: Record<string, unknown>;
};

/** Which of a repeating event's occurrences a change or a removal is for. */
export const SCOPES = ["this", "following", "all"] as const;
export type Scope = (typeof SCOPES)[number];

export type EventBody = Record<string, unknown>;
export type Removal = { kind: "patch"; id: string; body: EventBody } | { kind: "delete"; id: string };
export type Operation =
  | Removal
  /** A new event, and the series that is then to end where it starts. */
  | { kind: "split"; insert: EventBody; end: { id: string; recurrence: string[] } };
/** What the sheet shows afterwards: an event, or a series' first occurrence from a day. */
export type Show =
  | { kind: "event"; id: string }
  | { kind: "series"; id: string; from: string }
  | { kind: "inserted"; from: string };

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const clock = (total: number) =>
  `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
const DAY = 24 * 60;

/** `start` and `end` as Google takes them, from the home's clock; the other form is cleared. */
function timing({ allDay, startDate, startTime, endDate, endTime }: EventWhen): EventBody {
  const day = (date: string) => ({ date, dateTime: null, timeZone: null });
  const at = (date: string, time: string) => ({ dateTime: `${date}T${time}:00`, timeZone: HOME_TIME_ZONE, date: null });
  return allDay
    ? { start: day(startDate), end: day(addDays(endDate, 1)) }
    : { start: at(startDate, startTime), end: at(endDate, endTime) };
}

/** `when` starting on another day, as long as before. */
function onDay(when: EventWhen, startDate: string): EventWhen {
  return { ...when, startDate, endDate: addDays(startDate, daysBetween(when.startDate, when.endDate)) };
}

/**
 * `base` changed as the occurrence was, which went from `current` to `next`: its day moves as far,
 * its clock only if the occurrence's did, and it gets the new length.
 */
function shifted(base: EventWhen, current: EventWhen, next: EventWhen): EventWhen {
  const startDate = addDays(base.startDate, daysBetween(current.startDate, next.startDate));
  const clockMoved = next.allDay !== current.allDay || next.startTime !== current.startTime;
  const startTime = clockMoved ? next.startTime : base.startTime;
  const days = daysBetween(next.startDate, next.endDate);
  if (next.allDay) return { ...next, startDate, startTime, endDate: addDays(startDate, days) };
  const end = minutes(startTime) + days * DAY + minutes(next.endTime) - minutes(next.startTime);
  return {
    allDay: false,
    startDate,
    startTime,
    endDate: addDays(startDate, Math.floor(end / DAY)),
    endTime: clock(((end % DAY) + DAY) % DAY),
  };
}

/** Where the series' rule put this occurrence, with the series' own length. */
function patternOf(series: StoredEvent, originalStart: Time): { start: Time; end: Time } {
  const { start, end } = series;
  if ("date" in originalStart) {
    const days = "date" in start && "date" in end ? daysBetween(start.date, end.date) : 1;
    return { start: originalStart, end: { date: addDays(originalStart.date, days) } };
  }
  const length = "dateTime" in start && "dateTime" in end ? Date.parse(end.dateTime) - Date.parse(start.dateTime) : 0;
  const timeZone = series.start.timeZone ?? HOME_TIME_ZONE;
  const finish = new Date(Date.parse(originalStart.dateTime) + length).toISOString();
  return { start: { dateTime: originalStart.dateTime, timeZone }, end: { dateTime: finish, timeZone } };
}

const instant = (time: Time) => Date.parse("date" in time ? time.date : time.dateTime);
const isFirst = (series: StoredEvent, originalStart: Time) => instant(originalStart) <= instant(series.start);

const texts = ({ title, location, notes }: EventChanges): EventBody => ({
  ...(title !== undefined && { summary: title }),
  ...(location !== undefined && { location }),
  ...(notes !== undefined && { description: notes }),
});

/** The times and rule for an event that is given `repeat`, from the day the form has. */
function newRule(repeat: NonNullable<EventChanges["repeat"]>, form: EventWhen, times: EventWhen, notBefore: string) {
  // One event left over is the one in the form.
  const when = repeat.kind === "none" ? form : onDay(times, alignStart(repeat, form.startDate, notBefore));
  return { when, recurrence: ruleFor(repeat, when.startDate, when.allDay) };
}

export type ChangeRequest = {
  event: StoredEvent;
  /** The series `event` is an occurrence of. */
  series: StoredEvent | null;
  changes: EventChanges;
  scope?: Scope;
  /** How many of the series' occurrences come before this one. */
  before: number;
};

export function planChange({ event, series, changes, scope, before }: ChangeRequest): { operation: Operation; show: Show } {
  const current = eventTimes(event.start, event.end);
  const next = changes.when ?? current;
  const { repeat } = changes;
  const patch = (id: string, body: EventBody, show: Show) => ({
    operation: { kind: "patch" as const, id, body: { ...texts(changes), ...body } },
    show,
  });

  if (!series) {
    if (!repeat) return patch(event.id, changes.when ? timing(next) : {}, { kind: "event", id: event.id });
    const made = newRule(repeat, next, next, next.startDate);
    return patch(
      event.id,
      { ...timing(made.when), recurrence: made.recurrence },
      { kind: "series", id: event.id, from: made.when.startDate },
    );
  }
  if (!scope || !event.originalStart) throw new Error("A repeating event's change needs to say which times");
  if (scope === "this") {
    if (repeat) throw new Error("One time cannot repeat in its own way");
    return patch(event.id, changes.when ? timing(next) : {}, { kind: "event", id: event.id });
  }

  if (scope === "all" || isFirst(series, event.originalStart)) {
    if (!repeat && !changes.when) return patch(series.id, {}, { kind: "event", id: event.id });
    const base = eventTimes(series.start, series.end);
    const times = changes.when ? shifted(base, current, next) : base;
    if (repeat) {
      const made = newRule(repeat, next, times, times.startDate);
      return patch(
        series.id,
        { ...timing(made.when), recurrence: made.recurrence },
        repeat.kind === "none" ? { kind: "event", id: series.id } : { kind: "series", id: series.id, from: next.startDate },
      );
    }
    return patch(
      series.id,
      { ...timing(times), recurrence: shiftRule(series.recurrence, base.startDate, times.startDate, times.allDay) },
      { kind: "series", id: series.id, from: next.startDate },
    );
  }

  const pattern = patternOf(series, event.originalStart);
  const base = eventTimes(pattern.start, pattern.end);
  const times = changes.when ? shifted(base, current, next) : base;
  let from = times.startDate;
  let part: EventBody;
  if (repeat) {
    const made = newRule(repeat, next, times, times.startDate);
    from = made.when.startDate;
    part = { ...timing(made.when), recurrence: made.recurrence };
  } else {
    const rest = countLess(series.recurrence, before);
    part = changes.when
      ? { ...timing(times), recurrence: shiftRule(rest, base.startDate, times.startDate, times.allDay) }
      : { ...pattern, recurrence: rest };
  }
  const origin = series.originSeriesId ?? originalSeries(series.id);
  const kept = (event.copy.extendedProperties ?? {}) as { private?: object; shared?: object };
  const insert: EventBody = {
    ...event.copy,
    ...texts(changes),
    ...withoutNulls(part),
    extendedProperties: { ...kept, private: { ...kept.private, [ORIGIN_PROPERTY]: origin } },
  };
  return {
    operation: {
      kind: "split",
      insert,
      end: { id: series.id, recurrence: endBefore(series.recurrence, event.originalStart) },
    },
    show: { kind: "inserted", from },
  };
}

/** What is sent to Google for a new event, and the day it first happens. */
export function planNew(form: EventForm): { body: EventBody; firstDay: string; repeats: boolean } {
  const { title, location, notes, repeat, startDate } = form;
  const repeats = repeat.kind !== "none";
  const when = repeats ? onDay(form, alignStart(repeat, startDate, startDate)) : form;
  const body = withoutNulls({
    summary: title,
    ...(location && { location }),
    ...(notes && { description: notes }),
    ...timing(when),
    ...(repeats && { recurrence: ruleFor(repeat, when.startDate, when.allDay) }),
  });
  return { body, firstDay: when.startDate, repeats };
}

/** A new event takes no nulls, which in a change clear what was there. */
function withoutNulls(body: EventBody): EventBody {
  return JSON.parse(JSON.stringify(body, (_, value: unknown) => value ?? undefined)) as EventBody;
}

export function planRemoval({
  event,
  series,
  scope,
}: {
  event: StoredEvent;
  series: StoredEvent | null;
  scope?: Scope;
}): Removal {
  if (!series) return { kind: "delete", id: event.id };
  if (!scope || !event.originalStart) throw new Error("A repeating event's removal needs to say which times");
  if (scope === "this") return { kind: "delete", id: event.id };
  if (scope === "all" || isFirst(series, event.originalStart)) return { kind: "delete", id: series.id };
  return { kind: "patch", id: series.id, body: { recurrence: endBefore(series.recurrence, event.originalStart) } };
}
