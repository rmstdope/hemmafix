// What was typed into a new event, kept by the browser while the person is at Google. Pure.
import { z } from "zod";
import type { EventForm } from "./event-form";
import { PRESETS, REPEAT_UNITS, WEEKDAYS } from "./event-repeat";

/** `initial` is the form as it opened, which tells whether anything was filled in. */
export type EventDraft = { initial: EventForm; values: EventForm };

// Shapes only: a half-typed date is a draft too. The server checks what is added.
const repeat = z.union([
  z.object({ kind: z.enum(PRESETS) }),
  z.object({
    kind: z.literal("custom"),
    interval: z.number(),
    unit: z.enum(REPEAT_UNITS),
    weekdays: z.array(z.enum(WEEKDAYS)),
    end: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("never") }),
      z.object({ kind: z.literal("until"), date: z.string() }),
      z.object({ kind: z.literal("count"), count: z.number() }),
    ]),
  }),
]);
const form = z.object({
  title: z.string(),
  allDay: z.boolean(),
  startDate: z.string(),
  startTime: z.string(),
  endDate: z.string(),
  endTime: z.string(),
  repeat,
  location: z.string(),
  notes: z.string(),
});
const draft = z.object({ initial: form, values: form });

export function readDraft(stored: string | null): EventDraft | null {
  if (!stored) return null;
  try {
    return draft.safeParse(JSON.parse(stored)).data ?? null;
  } catch {
    return null;
  }
}
