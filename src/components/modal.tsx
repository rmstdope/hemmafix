"use client";

import { useEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { DialogNotices } from "./notices";

/**
 * Closes a `<dialog>` on Escape from the key itself: the browser's `cancel` event may be refused
 * only once, and a second Escape would then close the dialog behind the app's back.
 */
export function closeOnEscape(onClose: () => void) {
  return (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    onClose();
  };
}

/**
 * A small window over the page, on the browser's own `<dialog>`: Esc and tapping outside close
 * it, and Tab stays inside. Render it only while it is open. `focusRef` is what gets focus (and,
 * for a field, its text selected) first.
 */
export function Modal({
  title,
  onClose,
  focusRef,
  returnFocusTo,
  children,
}: {
  title: string;
  onClose: () => void;
  focusRef?: RefObject<HTMLElement | null>;
  /** The button that opened the window: it gets focus back when the window closes. */
  returnFocusTo: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    const opener = returnFocusTo.current;
    const target = focusRef?.current;
    target?.focus();
    if (target instanceof HTMLInputElement) target.select();
    return () => {
      dialog.close();
      opener?.focus();
    };
  }, [focusRef, returnFocusTo]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="modal-title"
      onKeyDown={closeOnEscape(onClose)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl bg-background p-0 text-foreground shadow-lg backdrop:bg-black/45"
    >
      <div className="p-5">
        <h2 id="modal-title" className="text-lg font-semibold break-words">
          {title}
        </h2>
        {children}
      </div>
      <DialogNotices />
    </dialog>
  );
}
