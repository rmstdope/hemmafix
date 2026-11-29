"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { mapLink, type EventDetails, type EventGuest, type OpenSheet } from "@/lib/event-details";

/** How many guests show before "Visa alla". */
const FIRST_GUESTS = 5;

const LINK = "rounded-sm underline underline-offset-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/** Everything about one event, read only. Rows with nothing in them are left out. */
export function EventSheet({
  sheet: { details, deleted },
  onClose,
  returnFocusTo,
}: {
  sheet: OpenSheet;
  onClose: () => void;
  /** The card that opened the sheet. */
  returnFocusTo: RefObject<HTMLElement | null>;
}) {
  return (
    <Sheet title={details.title} onClose={onClose} returnFocusTo={returnFocusTo} keepScroll>
      <div className="text-[15px] wrap-anywhere">
        {deleted ? <Deleted onClose={onClose} /> : <Rows details={details} />}
      </div>
    </Sheet>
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
