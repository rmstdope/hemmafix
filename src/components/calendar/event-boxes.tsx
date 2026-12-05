"use client";

import { useRef, useState, type ReactNode, type RefObject } from "react";
import { Modal } from "@/components/modal";
import { Button } from "@/components/ui/button";
import type { Scope } from "@/lib/event-writes";

/** What a box asks about an event, over its sheet. Each starts on the button that changes nothing. */
type Box = { onClose: () => void; returnFocusTo: RefObject<HTMLElement | null> };

const SCOPE_WORDS: Record<Scope, string> = {
  this: "Den här gången",
  following: "Den här och alla som kommer efter",
  all: "Alla gånger",
};

function Question({
  title,
  safe = "Avbryt",
  action,
  working = false,
  danger = false,
  onAction,
  onClose,
  returnFocusTo,
  children,
}: Box & {
  title: string;
  safe?: string;
  action: string;
  working?: boolean;
  danger?: boolean;
  onAction: () => void;
  children?: ReactNode;
}) {
  const safeRef = useRef<HTMLButtonElement>(null);
  return (
    <Modal title={title} onClose={onClose} focusRef={safeRef} returnFocusTo={returnFocusTo}>
      <div className="mt-2 space-y-3 text-sm wrap-anywhere text-muted-foreground">{children}</div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button ref={safeRef} variant="outline" className="h-11 px-4" disabled={working} onClick={onClose}>
          {safe}
        </Button>
        <Button
          className={danger ? "h-11 bg-destructive px-4 text-white hover:bg-destructive/90" : "h-11 px-4"}
          disabled={working}
          onClick={onAction}
        >
          {action}
        </Button>
      </div>
    </Modal>
  );
}

export function PermissionBox({ onContinue, ...box }: Box & { onContinue: () => void }) {
  return (
    <Question {...box} title="Ge Hemmafix rätt att ändra" action="Fortsätt till Google" onAction={onContinue}>
      <p>
        För att lägga till, ändra eller ta bort händelser behöver Hemmafix få ändra i familjekalendern. Du godkänner
        det hos Google.
      </p>
    </Question>
  );
}

function Scopes({
  offered,
  value,
  onChange,
  disabled,
}: {
  offered: readonly Scope[];
  value: Scope;
  onChange: (scope: Scope) => void;
  disabled: boolean;
}) {
  return (
    <fieldset disabled={disabled} aria-label="Vilka gånger" className="space-y-1.5 text-foreground">
      {offered.map((scope) => (
        <label key={scope} className="flex min-h-11 items-center gap-2.5 rounded-lg border px-3">
          <input
            type="radio"
            name="scope"
            checked={value === scope}
            onChange={() => onChange(scope)}
            className="size-4 shrink-0 accent-primary"
          />
          {SCOPE_WORDS[scope]}
        </label>
      ))}
    </fieldset>
  );
}

export function SaveBox({
  eventTitle,
  repeats,
  newRule,
  guestMail,
  working,
  onSave,
  ...box
}: Box & {
  eventTitle: string;
  repeats: boolean;
  /** Upprepas was changed, which cannot be done to one time alone. */
  newRule: boolean;
  guestMail: boolean;
  working: boolean;
  onSave: (scope: Scope | undefined) => void;
}) {
  const [scope, setScope] = useState<Scope>(newRule ? "following" : "this");
  return (
    <Question
      {...box}
      title="Spara ändringen?"
      action={working ? "Sparar…" : "Spara"}
      working={working}
      onAction={() => onSave(repeats ? scope : undefined)}
    >
      {repeats && (
        <>
          <p>{eventTitle} upprepas.</p>
          <Scopes
            offered={newRule ? ["following", "all"] : ["this", "following", "all"]}
            value={scope}
            onChange={setScope}
            disabled={working}
          />
        </>
      )}
      {guestMail && <p>Gästerna får ett mejl från Google om ändringen.</p>}
    </Question>
  );
}

export function RemoveBox({
  eventTitle,
  repeats,
  guestMail,
  working,
  onRemove,
  ...box
}: Box & {
  eventTitle: string;
  repeats: boolean;
  guestMail: boolean;
  working: boolean;
  onRemove: (scope: Scope | undefined) => void;
}) {
  const [scope, setScope] = useState<Scope>("this");
  return (
    <Question
      {...box}
      title={`Ta bort ${eventTitle}?`}
      action={working ? "Tar bort…" : "Ta bort"}
      working={working}
      danger
      onAction={() => onRemove(repeats ? scope : undefined)}
    >
      <p>Händelsen tas bort ur familjekalendern i Google, för hela familjen.</p>
      {repeats && <Scopes offered={["this", "following", "all"]} value={scope} onChange={setScope} disabled={working} />}
      {guestMail && <p>Gästerna får ett mejl från Google om det.</p>}
    </Question>
  );
}

export function DiscardBox({ onDiscard, ...box }: Box & { onDiscard: () => void }) {
  return (
    <Question {...box} title="Släng ändringarna?" safe="Fortsätt ändra" action="Släng" danger onAction={onDiscard}>
      <p>Det du har ändrat sparas inte.</p>
    </Question>
  );
}

export function DiscardNewBox({ onDiscard, ...box }: Box & { onDiscard: () => void }) {
  return (
    <Question {...box} title="Släng händelsen?" safe="Fortsätt fylla i" action="Släng" danger onAction={onDiscard}>
      <p>Det du har fyllt i sparas inte.</p>
    </Question>
  );
}
