"use client";

import { Plus, X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode, type RefObject, type TouchEvent } from "react";
import { closeOnEscape } from "./modal";
import { DialogNotices } from "./notices";

/** How far the sheet's top has to be dragged down to close it. */
const SWIPE_CLOSE_PX = 80;

/**
 * The round + that floats at the lower right of the list column (in flow at the end of `<main>`,
 * so it never covers a row, and sticky to the column's lower right; on a phone it sits above the
 * bottom bar). `<main>` must be a flex column.
 */
export function FloatingAdd({
  label,
  buttonRef,
  onClick,
}: {
  label: string;
  buttonRef: RefObject<HTMLButtonElement | null>;
  onClick: () => void;
}) {
  return (
    <div className="pointer-events-none sticky bottom-[calc(var(--parts-bar-h)+env(safe-area-inset-bottom)+var(--add-gap))] z-30 mt-auto flex h-(--add-size) justify-end sm:bottom-(--add-gap)">
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        onClick={onClick}
        className="pointer-events-auto flex size-(--add-size) items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Plus className="size-7" aria-hidden />
      </button>
    </div>
  );
}

/**
 * A sheet sliding up from the bottom on a phone, a dialog in the middle on a desktop, on the
 * browser's own `<dialog>`: Esc, a press outside, ✕ and a swipe down close it, and Tab stays
 * inside. Render it only while open, so closing discards what was typed. Focus goes to
 * `focusRef` when given, and back to `returnFocusTo` on close. With `keepScroll` the page behind
 * stays exactly where it was, while the sheet is open and when it closes.
 */
export function Sheet({
  title,
  onClose,
  returnFocusTo,
  focusRef,
  keepScroll = false,
  actions,
  closeDisabled = false,
  children,
}: {
  title: string;
  onClose: () => void;
  returnFocusTo: RefObject<HTMLElement | null>;
  focusRef?: RefObject<HTMLElement | null>;
  keepScroll?: boolean;
  /** Buttons between the title and ✕. */
  actions?: ReactNode;
  closeDisabled?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const dragFrom = useRef<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    const opener = returnFocusTo.current;
    // ✕ unless told otherwise, whatever buttons come before it.
    (focusRef ?? closeRef).current?.focus();
    // Set from here, so that it comes off also when the page is left with the sheet open.
    const page = document.documentElement.style;
    const overflow = page.overflow;
    if (keepScroll) page.overflow = "hidden";
    return () => {
      page.overflow = overflow;
      dialog.close();
      opener?.focus({ preventScroll: keepScroll });
    };
  }, [returnFocusTo, focusRef, keepScroll]);

  const start = (e: TouchEvent) => {
    dragFrom.current = e.touches[0]?.clientY ?? null;
  };
  const move = (e: TouchEvent) => {
    const from = dragFrom.current;
    const y = e.touches[0]?.clientY;
    if (from !== null && y !== undefined && y - from > SWIPE_CLOSE_PX) {
      dragFrom.current = null;
      onClose();
    }
  };

  // A finger on the sheet's top drags the sheet, never the page behind it.
  const dragZone = keepScroll ? "touch-none" : "";

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      data-keep-scroll={keepScroll || undefined}
      onKeyDown={closeOnEscape(onClose)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl bg-background p-0 text-foreground shadow-lg backdrop:bg-black/45 max-sm:mx-0 max-sm:mt-auto max-sm:mb-0 max-sm:max-h-[92dvh] max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none data-keep-scroll:overscroll-contain"
    >
      <div className="p-4">
        <div onTouchStart={start} onTouchMove={move} onTouchEnd={() => (dragFrom.current = null)} className={`-mx-4 -mt-4 px-4 pt-2 sm:hidden ${dragZone}`}>
          <div aria-hidden className="mx-auto h-1 w-10 rounded-full bg-border" />
        </div>
        <div onTouchStart={start} onTouchMove={move} onTouchEnd={() => (dragFrom.current = null)} className={`mb-3 flex items-center justify-between gap-2 ${dragZone}`}>
          <h2 id={titleId} className="mr-auto min-w-0 font-medium wrap-anywhere">
            {title}
          </h2>
          {actions && <div className="flex shrink-0">{actions}</div>}
          <button
            ref={closeRef}
            type="button"
            aria-label="Stäng"
            disabled={closeDisabled}
            onClick={onClose}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>
        {children}
      </div>
      <DialogNotices />
    </dialog>
  );
}
