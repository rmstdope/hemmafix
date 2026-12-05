"use client";

import { useId, useState, type RefObject } from "react";
import { fieldClass } from "@/components/field-class";
import { Input } from "@/components/ui/input";
import {
  customFrom,
  endsBeforeStart,
  isClock,
  isComplete,
  isDay,
  monthLater,
  type EventForm,
} from "@/lib/event-form";
import {
  endDateText,
  MAX_REPEAT,
  PRESETS,
  repeatText,
  REPEAT_UNITS,
  weekdayOf,
  WEEKDAY_NAMES,
  WEEKDAYS,
  type CustomRepeat,
  type RepeatEnd,
  type RepeatUnit,
} from "@/lib/event-repeat";
import { cn } from "@/lib/utils";

type Change = (changed: Partial<EventForm>) => void;

const input = "h-11 aria-invalid:border-destructive";
const UNIT_WORDS: Record<RepeatUnit, string> = { day: "dagar", week: "veckor", month: "månader", year: "år" };
/** How many times a rule counts to when "Efter" is first picked. */
const FIRST_COUNT = 10;

/** The fields that change an event, in the order the sheet shows them. */
export function EventFormFields({
  value,
  firstDay,
  onChange,
  titleRef,
  titleMissing = false,
}: {
  value: EventForm;
  /** The day the event was on, for the words while the start date is being typed. */
  firstDay: string;
  onChange: Change;
  titleRef: RefObject<HTMLInputElement | null>;
  /** Adding was tried without a title. */
  titleMissing?: boolean;
}) {
  const missing = useId();
  const startDay = isDay(value.startDate) ? value.startDate : firstDay;
  // A date being typed is not yet before anything.
  const backwards = isComplete(value) && endsBeforeStart(value);
  const wrong = useId();
  return (
    <div className="space-y-3">
      <div>
        <Field label="Titel">
          {(id) => (
            <Input
              id={id}
              ref={titleRef}
              value={value.title}
              onChange={(e) => onChange({ title: e.target.value })}
              aria-invalid={titleMissing}
              aria-describedby={titleMissing ? missing : undefined}
              className={input}
            />
          )}
        </Field>
        {titleMissing && (
          <p id={missing} role="alert" className="mt-1 text-sm text-destructive">
            Skriv vad som händer.
          </p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={value.allDay}
        onClick={() => onChange({ allDay: !value.allDay })}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span>Heldag</span>
        <span aria-hidden className={cn("flex h-6 w-10 shrink-0 rounded-full p-0.5", value.allDay ? "justify-end bg-primary" : "bg-input")}>
          <span className="size-5 rounded-full bg-background shadow-sm" />
        </span>
      </button>
      <Moment
        label="Börjar"
        allDay={value.allDay}
        date={value.startDate}
        time={value.startTime}
        onDate={(startDate) => onChange({ startDate })}
        onTime={(startTime) => onChange({ startTime })}
      />
      <div>
        <Moment
          label="Slutar"
          allDay={value.allDay}
          date={value.endDate}
          time={value.endTime}
          wrong={backwards ? wrong : undefined}
          onDate={(endDate) => onChange({ endDate })}
          onTime={(endTime) => onChange({ endTime })}
        />
        {backwards && (
          <p id={wrong} role="alert" className="mt-1 text-sm text-destructive">
            Slutar innan den börjar.
          </p>
        )}
      </div>
      <Repeats value={value} startDay={startDay} onChange={onChange} />
      <Field label="Plats">
        {(id) => (
          <Input id={id} value={value.location} onChange={(e) => onChange({ location: e.target.value })} className={input} />
        )}
      </Field>
      <Field label="Anteckningar">
        {(id) => (
          <textarea
            id={id}
            value={value.notes}
            onChange={(e) => onChange({ notes: e.target.value })}
            rows={3}
            className="field-sizing-content min-h-20 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
          />
        )}
      </Field>
    </div>
  );
}

/** A name over its field. The two are tied by id: a list's choices are no part of its name. */
function Field({ label, children }: { label: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-medium">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

/** A date, and its time unless the event is all day. `wrong` names the line saying what is wrong. */
function Moment({
  label,
  allDay,
  date,
  time,
  wrong,
  onDate,
  onTime,
}: {
  label: string;
  allDay: boolean;
  date: string;
  time: string;
  wrong?: string;
  onDate: (date: string) => void;
  onTime: (time: string) => void;
}) {
  return (
    <fieldset aria-describedby={wrong} className="min-w-0">
      <legend className="mb-1 font-medium">{label}</legend>
      <div className="flex gap-2">
        <Input
          type="date"
          aria-label="Datum"
          aria-invalid={Boolean(wrong) || !isDay(date)}
          value={date}
          onChange={(e) => onDate(e.target.value)}
          className={cn(input, "flex-1")}
        />
        {!allDay && (
          <Input
            type="time"
            aria-label="Tid"
            aria-invalid={Boolean(wrong) || !isClock(time)}
            value={time}
            onChange={(e) => onTime(e.target.value)}
            className={cn(input, "flex-1")}
          />
        )}
      </div>
    </fieldset>
  );
}

function Repeats({ value, startDay, onChange }: { value: EventForm; startDay: string; onChange: Change }) {
  const { repeat } = value;
  if (repeat.kind === "google") {
    return (
      <div className="space-y-1">
        <p className="font-medium">Upprepas</p>
        <p className="flex min-h-11 items-center rounded-lg border border-input bg-muted px-3">Återkommande</p>
        <p className="text-sm text-muted-foreground">Ändras i Google Kalender</p>
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <Field label="Upprepas">
        {(id) => (
          <select
            id={id}
            value={repeat.kind}
            onChange={(e) => {
              const kind = e.target.value as (typeof PRESETS)[number] | "custom";
              onChange({ repeat: kind === "custom" ? customFrom(repeat, startDay) : { kind } });
            }}
            className={fieldClass}
          >
            {PRESETS.map((kind) => (
              <option key={kind} value={kind}>
                {repeatText({ kind }, startDay)}
              </option>
            ))}
            <option value="custom">Anpassad…</option>
          </select>
        )}
      </Field>
      {repeat.kind === "custom" && <Custom rule={repeat} startDay={startDay} onChange={(next) => onChange({ repeat: next })} />}
    </div>
  );
}

/** "Anpassad…": every how many of what, on which weekdays, and when it stops. */
function Custom({ rule, startDay, onChange }: { rule: CustomRepeat; startDay: string; onChange: (rule: CustomRepeat) => void }) {
  const { interval, unit, weekdays, end } = rule;
  const until = end.kind === "until" ? end.date : monthLater(startDay);
  const count = end.kind === "count" ? end.count : FIRST_COUNT;
  const ends: Record<RepeatEnd["kind"], RepeatEnd> = {
    never: { kind: "never" },
    until: { kind: "until", date: until },
    count: { kind: "count", count },
  };
  return (
    <div className="space-y-3 rounded-lg border border-input p-3">
      <div className="flex items-center gap-2">
        <span>Varje</span>
        <Count label="Antal" value={interval} onChange={(next) => onChange({ ...rule, interval: next })} />
        <select
          aria-label="Enhet"
          value={unit}
          onChange={(e) => {
            const next = e.target.value as RepeatUnit;
            const days = next === "week" && weekdays.length === 0 ? [weekdayOf(startDay)] : weekdays;
            onChange({ ...rule, unit: next, weekdays: days });
          }}
          className={cn(fieldClass, "flex-1")}
        >
          {REPEAT_UNITS.map((u) => (
            <option key={u} value={u}>
              {UNIT_WORDS[u]}
            </option>
          ))}
        </select>
      </div>
      {unit === "week" && (
        <div role="group" aria-label="Veckodagar" className="flex flex-wrap gap-1">
          {WEEKDAYS.map((day) => {
            const on = weekdays.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-label={WEEKDAY_NAMES[day]}
                aria-pressed={on}
                onClick={() => {
                  const next = on ? weekdays.filter((d) => d !== day) : [...weekdays, day];
                  // A week with no day would never come.
                  if (next.length > 0) onChange({ ...rule, weekdays: next });
                }}
                className={cn(
                  "h-11 min-w-9 flex-1 rounded-lg border text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  on ? "border-primary bg-primary text-primary-foreground" : "border-input",
                )}
              >
                {WEEKDAY_NAMES[day].charAt(0).toUpperCase()}
              </button>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span>Slutar</span>
        <select
          aria-label="Slutar"
          value={end.kind}
          onChange={(e) => onChange({ ...rule, end: ends[e.target.value as RepeatEnd["kind"]] })}
          className={cn(fieldClass, "w-auto flex-1")}
        >
          <option value="never">Aldrig</option>
          <option value="until">Den {endDateText(until)}</option>
          <option value="count">
            Efter {count} {count === 1 ? "gång" : "gånger"}
          </option>
        </select>
        {end.kind === "until" && (
          <UntilDate value={end.date} min={startDay} onChange={(date) => onChange({ ...rule, end: { kind: "until", date } })} />
        )}
        {end.kind === "count" && (
          <Count label="Gånger" value={count} onChange={(next) => onChange({ ...rule, end: { kind: "count", count: next } })} />
        )}
      </div>
    </div>
  );
}

/** A whole number from 1 to 999. What is typed is kept until the field is left. */
function Count({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Input
      type="text"
      inputMode="numeric"
      aria-label={label}
      value={typed ?? String(value)}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, "").slice(0, String(MAX_REPEAT).length);
        setTyped(digits);
        if (Number(digits) >= 1) onChange(Number(digits));
      }}
      onBlur={() => setTyped(null)}
      className={cn(input, "w-16 text-center")}
    />
  );
}

/** The day a rule ends. Only a whole date is passed on; leaving an unfinished one brings it back. */
function UntilDate({ value, min, onChange }: { value: string; min: string; onChange: (day: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Input
      type="date"
      aria-label="Datum"
      min={min}
      value={typed ?? value}
      onChange={(e) => {
        setTyped(e.target.value);
        if (isDay(e.target.value)) onChange(e.target.value);
      }}
      onBlur={() => {
        setTyped(null);
        if (value < min) onChange(min);
      }}
      className={cn(input, "w-full")}
    />
  );
}
