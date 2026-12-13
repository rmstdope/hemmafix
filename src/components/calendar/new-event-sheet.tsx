"use client";

import { useRef, useState, type RefObject } from "react";
import { toast } from "sonner";
import { addCalendarEvent } from "@/app/actions";
import { Form } from "@/components/form";
import { PendingButton } from "@/components/pending-button";
import { Sheet } from "@/components/sheet";
import { buttonVariants } from "@/components/ui/button";
import type { CalendarView } from "@/lib/calendar";
import type { EventDraft } from "@/lib/event-draft";
import { changesBetween, endsBeforeStart, isComplete, movedEnd, normalized, type EventForm } from "@/lib/event-form";
import { SAVE_FAILED } from "@/lib/routine-texts";
import { answerOr } from "@/components/attempt";
import { useRegainFocus } from "@/components/refocus";
import type { CalendarWriteResult } from "@/server/calendar-write";
import { DiscardNewBox, PermissionBox } from "./event-boxes";
import { EventFormFields } from "./event-form-fields";
import { allowChangeForNewEvent } from "./new-event";

export type Added = { title: string; eventId: string; firstDay: string; view: CalendarView };

const whole = (form: EventForm) => isComplete(form) && !endsBeforeStart(form);

/** "Ny händelse": the same fields as when changing one. */
export function NewEventSheet({
  draft: { initial, values: startValues },
  loginHint,
  onClose,
  onAdded,
  onNeedsPermission,
  returnFocusTo,
}: {
  draft: EventDraft;
  loginHint?: string;
  onClose: () => void;
  onAdded: (added: Added) => void;
  onNeedsPermission: () => void;
  /** The round +. */
  returnFocusTo: RefObject<HTMLElement | null>;
}) {
  const [values, setValues] = useState(startValues);
  const [box, setBox] = useState<"discard" | "permission" | null>(null);
  const [pending, setPending] = useState(false);
  const [tried, setTried] = useState(false);
  const regainFocus = useRegainFocus(pending);
  const titleRef = useRef<HTMLInputElement>(null);
  /** The last whole time, whose length Slutar keeps when Börjar moves. */
  const kept = useRef<EventForm>(whole(startValues) ? startValues : initial);
  /** What had focus when a box opened, which gets it back. */
  const beforeBox = useRef<HTMLElement | null>(null);

  const ask = (next: "discard" | "permission") => {
    beforeBox.current = document.activeElement as HTMLElement | null;
    setBox(next);
  };

  const change = (changed: Partial<EventForm>) => {
    let next = { ...values, ...changed };
    const startMoved = changed.startDate !== undefined || changed.startTime !== undefined;
    // A date being typed moves nothing until it is whole.
    if (startMoved && isComplete({ ...next, endDate: next.startDate, endTime: next.startTime })) {
      next = { ...next, ...movedEnd(kept.current, next) };
    }
    if (whole(next)) kept.current = next;
    setValues(next);
  };

  const leave = () => {
    if (pending) return;
    if (Object.keys(changesBetween(initial, normalized(values))).length > 0) return ask("discard");
    onClose();
  };

  const failed = () => toast.error(SAVE_FAILED);

  const add = async () => {
    if (pending) return;
    setTried(true);
    const title = values.title.trim();
    if (!title) return titleRef.current?.focus();
    if (!whole(values)) return;
    // Saving disables the fields, which drops focus from the one Enter was pressed in.
    const pressed = document.activeElement;
    setPending(true);
    const { allDay, startDate, startTime, endDate, endTime, repeat, location, notes } = normalized(values);
    // An all-day event's times are not used, and may be half typed.
    const times = allDay ? { startTime: "12:00", endTime: "13:00" } : { startTime, endTime };
    const answer = await answerOr<CalendarWriteResult>(
      () => addCalendarEvent({ title, allDay, startDate, endDate, ...times, repeat, location, notes }),
      { result: "failed" },
    );
    if (answer.result === "failed") regainFocus(pressed);
    setPending(false);
    if (answer.result === "added") return onAdded({ ...answer, title });
    if (answer.result === "needs-permission") {
      onNeedsPermission();
      return ask("permission");
    }
    failed();
  };

  const toGoogle = async () => {
    if (await allowChangeForNewEvent(loginHint, { initial, values })) return;
    setBox(null);
    failed();
  };

  const boxProps = { onClose: () => setBox(null), returnFocusTo: beforeBox };

  return (
    <>
      <Sheet
        title="Ny händelse"
        onClose={leave}
        closeDisabled={pending}
        returnFocusTo={returnFocusTo}
        focusRef={titleRef}
        keepScroll
      >
        <Form
          className="text-[15px] wrap-anywhere"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <fieldset disabled={pending} className="min-w-0">
            <EventFormFields
              value={values}
              firstDay={initial.startDate}
              titleRef={titleRef}
              titleMissing={tried && !values.title.trim()}
              onChange={change}
            />
          </fieldset>
          {/* Stays in view while the form scrolls. */}
          <div className="sticky bottom-0 -mx-4 mt-4 -mb-4 flex justify-end gap-2 border-t bg-background p-4">
            <PendingButton pending={pending} type="button" className={buttonVariants({ variant: "outline", className: "h-11 px-4" })} onClick={leave}>
              Avbryt
            </PendingButton>
            <PendingButton pending={pending} type="submit" className={buttonVariants({ className: "h-11 px-4" })}>
              Lägg till
            </PendingButton>
          </div>
        </Form>
      </Sheet>
      {box === "discard" && <DiscardNewBox {...boxProps} onDiscard={onClose} />}
      {box === "permission" && <PermissionBox {...boxProps} onContinue={toGoogle} />}
    </>
  );
}
