"use client";

import { useEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import { toast } from "sonner";
import { changeCalendarEvent, removeCalendarEvent } from "@/app/actions";
import { Form } from "@/components/form";
import { PendingButton } from "@/components/pending-button";
import { Sheet } from "@/components/sheet";
import { Button, buttonVariants } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { calendarLinkRequest, type CalendarAction, type CalendarView } from "@/lib/calendar";
import { mapLink, type EventDetails, type EventGuest, type OpenSheet } from "@/lib/event-details";
import { changesBetween, endsBeforeStart, isComplete, normalized, type EventForm } from "@/lib/event-form";
import type { Scope } from "@/lib/event-writes";
import { SAVE_FAILED } from "@/lib/routine-texts";
import { answerOr } from "@/components/attempt";
import { useRegainFocus } from "@/components/refocus";
import type { CalendarWriteResult } from "@/server/calendar-write";
import { DiscardBox, PermissionBox, RemoveBox, SaveBox } from "./event-boxes";
import { EventFormFields } from "./event-form-fields";

/** How many guests show before "Visa alla". */
const FIRST_GUESTS = 5;

const LINK = "rounded-sm underline underline-offset-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

type Form = { initial: EventForm; values: EventForm };
type Box = "save" | "remove" | "discard" | { permissionFor: CalendarAction };

/**
 * Everything about one event. Its creator can also change it, in the same sheet, or remove it.
 * Rows with nothing in them are left out.
 */
export function EventSheet({
  sheet: { details, deleted },
  mayChange,
  startWith,
  loginHint,
  onBusy,
  onClose,
  onWritten,
  onGone,
  onNeedsPermission,
  returnFocusTo,
}: {
  sheet: OpenSheet;
  /** Whether the person has let Hemmafix change the calendar. */
  mayChange: boolean;
  /** What was about to be done when the person was sent to Google. */
  startWith: CalendarAction | null;
  loginHint?: string;
  /** Told while something is being changed, which a new reading of Google must leave alone. */
  onBusy: (busy: boolean) => void;
  onClose: () => void;
  /** Google has been written to; `eventId` is what the sheet is to show now. */
  onWritten: (view: CalendarView, eventId?: string) => void;
  onGone: () => void;
  onNeedsPermission: () => void;
  /** The card that opened the sheet. */
  returnFocusTo: RefObject<HTMLElement | null>;
}) {
  const allowed = mayChange && details.form !== null && !deleted;
  const [form, setForm] = useState<Form | null>(() =>
    startWith === "edit" && allowed ? { initial: details.form!, values: details.form! } : null,
  );
  const [box, setBox] = useState<Box | null>(() => (startWith === "remove" && allowed ? "remove" : null));
  const [pending, setPending] = useState(false);
  const regainFocus = useRegainFocus(pending);

  const titleRef = useRef<HTMLInputElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  /** What had focus when a box opened, which gets it back. */
  const beforeBox = useRef<HTMLElement | null>(null);
  const ask = (next: Box) => {
    beforeBox.current = document.activeElement as HTMLElement | null;
    setBox(next);
  };

  const editing = form !== null;
  const busy = editing || box !== null || pending;
  useEffect(() => {
    onBusy(busy);
    return () => onBusy(false);
  }, [busy, onBusy]);

  const wasEditing = useRef(false);
  useEffect(() => {
    if (editing) titleRef.current?.focus();
    else if (wasEditing.current) editRef.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  const open = (action: CalendarAction) => {
    if (!mayChange) return ask({ permissionFor: action });
    if (action === "remove") return ask("remove");
    setForm({ initial: details.form!, values: details.form! });
  };

  const changes = form ? changesBetween(form.initial, normalized(form.values)) : {};
  const changed = Object.keys(changes).length > 0;
  const repeats = details.repeats !== null;

  const leave = () => {
    if (pending) return;
    if (!form) return onClose();
    if (changed) return ask("discard");
    setForm(null);
  };

  const failed = () => toast.error(SAVE_FAILED);

  /** Sends a write, and deals with every answer but success, which `done` takes. */
  async function write(
    action: CalendarAction,
    send: () => Promise<CalendarWriteResult>,
    done: (result: Extract<CalendarWriteResult, { result: "saved" | "removed" }>) => void,
  ) {
    // Saving disables the fields, which drops focus from the one Enter was pressed in.
    const pressed = document.activeElement;
    setPending(true);
    const answer = await answerOr<CalendarWriteResult>(send, { result: "failed" });
    if (answer.result === "failed") regainFocus(pressed);
    setPending(false);
    if (answer.result === "saved" || answer.result === "removed") return done(answer);
    if (answer.result === "needs-permission") {
      onNeedsPermission();
      return setBox({ permissionFor: action });
    }
    setBox(null);
    if (answer.result !== "gone") return failed();
    setForm(null);
    onGone();
  }

  const save = (scope?: Scope) =>
    write(
      "edit",
      () => changeCalendarEvent({ eventId: details.id, scope, changes }),
      (answer) => {
        if (answer.result !== "saved") return;
        setBox(null);
        setForm(null);
        onWritten(answer.view, answer.eventId);
        toast.success("Ändringen är sparad");
      },
    );

  const remove = (scope?: Scope) =>
    write(
      "remove",
      () => removeCalendarEvent({ eventId: details.id, scope }),
      (answer) => {
        onWritten(answer.view);
        toast.success(`${details.title} är borttagen`);
        onClose();
      },
    );

  const submit = () => {
    if (!form || pending || !isComplete(form.values) || endsBeforeStart(form.values)) return;
    if (!changed) return setForm(null);
    if (repeats || details.guestMail) return ask("save");
    void save();
  };

  const toGoogle = async (action: CalendarAction) => {
    // On success the browser leaves for Google, and comes back to this sheet.
    const refused = await authClient
      .linkSocial({ ...calendarLinkRequest({ eventId: details.id, action }), loginHint })
      .then((result) => result.error !== null)
      .catch(() => true);
    if (refused) {
      setBox(null);
      failed();
    }
  };

  const closeBox = () => {
    if (!pending) setBox(null);
  };
  const boxProps = { onClose: closeBox, returnFocusTo: beforeBox };

  return (
    <>
      <Sheet
        title={form ? "Ändra händelse" : details.title}
        onClose={leave}
        closeDisabled={pending}
        returnFocusTo={returnFocusTo}
        keepScroll
        actions={
          !form && details.form && !deleted ? (
            <>
              <IconButton ref={editRef} label="Ändra" icon="✏️" disabled={pending} onClick={() => open("edit")} />
              <IconButton label="Ta bort" icon="🗑️" disabled={pending} onClick={() => open("remove")} />
            </>
          ) : undefined
        }
      >
        <div className="text-[15px] wrap-anywhere">
          {deleted ? (
            <Deleted onClose={onClose} />
          ) : form ? (
            <Form
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <fieldset disabled={pending} className="min-w-0">
                <EventFormFields
                  value={form.values}
                  firstDay={form.initial.startDate}
                  titleRef={titleRef}
                  onChange={(next) => setForm({ ...form, values: { ...form.values, ...next } })}
                />
              </fieldset>
              {/* Stays in view while the form scrolls. */}
              <div className="sticky bottom-0 -mx-4 mt-4 -mb-4 flex justify-end gap-2 border-t bg-background p-4">
                <PendingButton pending={pending} type="button" className={buttonVariants({ variant: "outline", className: "h-11 px-4" })} onClick={leave}>
                  Avbryt
                </PendingButton>
                <PendingButton pending={pending} type="submit" className={buttonVariants({ className: "h-11 px-4" })}>
                  Spara
                </PendingButton>
              </div>
            </Form>
          ) : (
            <Rows details={details} />
          )}
        </div>
      </Sheet>
      {box === "save" && (
        <SaveBox
          {...boxProps}
          eventTitle={details.title}
          repeats={repeats}
          newRule={changes.repeat !== undefined}
          guestMail={details.guestMail}
          working={pending}
          onSave={save}
        />
      )}
      {box === "remove" && (
        <RemoveBox
          {...boxProps}
          eventTitle={details.title}
          repeats={repeats}
          guestMail={details.guestMail}
          working={pending}
          onRemove={remove}
        />
      )}
      {box === "discard" && (
        <DiscardBox
          {...boxProps}
          onDiscard={() => {
            setBox(null);
            setForm(null);
          }}
        />
      )}
      {typeof box === "object" && box && <PermissionBox {...boxProps} onContinue={() => toGoogle(box.permissionFor)} />}
    </>
  );
}

function IconButton({
  label,
  icon,
  ...props
}: Omit<ComponentProps<"button">, "children"> & { label: string; icon: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      {...props}
      className="flex size-11 shrink-0 items-center justify-center rounded-lg text-lg outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span aria-hidden>{icon}</span>
    </button>
  );
}

function Rows({ details: { when, place, notes, repeats, guests, creator } }: { details: EventDetails }) {
  return (
    <>
      <Row icon="🕘">
        {when.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </Row>
      {place && (
        <Row icon="📍">
          <Place place={place} />
        </Row>
      )}
      {notes.length > 0 && (
        <Row icon="📝">
          <p className="whitespace-pre-wrap">
            {notes.map((part, i) =>
              part.href ? (
                <a key={i} href={part.href} target="_blank" rel="noopener noreferrer" className={LINK}>
                  {part.text}
                </a>
              ) : (
                part.text
              ),
            )}
          </p>
        </Row>
      )}
      {repeats && (
        <Row icon="🔁">
          <p>{repeats}</p>
        </Row>
      )}
      {guests.length > 0 && (
        <Row icon="👥">
          <Guests guests={guests} />
        </Row>
      )}
      {creator && (
        <Row icon="👤">
          <p>Skapad av {creator}</p>
        </Row>
      )}
    </>
  );
}

function Row({ icon, children }: { icon: string; children: ReactNode }) {
  return (
    <div data-row className="flex gap-3 border-t py-2.5 first:border-t-0">
      <span aria-hidden className="w-6 shrink-0 text-center">
        {icon}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function Place({ place }: { place: NonNullable<EventDetails["place"]> }) {
  // The sheet is only ever drawn in the browser, after a press, so the device is known.
  const { href, newTab } = mapLink(place.full, navigator);
  return (
    <>
      <p>
        <a href={href} {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})} className={LINK}>
          {place.name}
        </a>
      </p>
      {place.rest && <p className="text-muted-foreground">{place.rest}</p>}
    </>
  );
}

function Guests({ guests }: { guests: EventGuest[] }) {
  const [all, setAll] = useState(false);
  /** The first guest that "Visa alla" brings out. */
  const next = useRef<HTMLLIElement>(null);
  // The button goes away, so a keyboard carries on from where the list grew.
  useEffect(() => {
    if (all) next.current?.focus();
  }, [all]);
  const shown = all ? guests : guests.slice(0, FIRST_GUESTS);

  return (
    <>
      <p>Inbjudna ({guests.length})</p>
      <ul aria-label={`Inbjudna (${guests.length})`}>
        {shown.map((guest, i) => (
          <li
            key={i}
            ref={i === FIRST_GUESTS ? next : undefined}
            tabIndex={i === FIRST_GUESTS ? -1 : undefined}
            className="flex justify-between gap-3 rounded-sm pt-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <span className="min-w-0">{guest.name}</span>
            <span className="shrink-0 text-muted-foreground">{guest.answer}</span>
          </li>
        ))}
      </ul>
      {shown.length < guests.length && (
        <Button variant="outline" className="mt-2 h-11 px-4" onClick={() => setAll(true)}>
          Visa alla {guests.length}
        </Button>
      )}
    </>
  );
}

function Deleted({ onClose }: { onClose: () => void }) {
  return (
    <div role="status" className="py-4 text-center">
      <p className="text-4xl" aria-hidden>
        🗑️
      </p>
      <p className="mt-2 mb-1.5 font-semibold">Händelsen är borttagen</p>
      <p className="text-sm text-muted-foreground">Någon tog bort den i Google Kalender.</p>
      <Button variant="outline" className="mt-4 h-11 px-4" onClick={onClose}>
        Stäng
      </Button>
    </div>
  );
}
