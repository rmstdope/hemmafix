import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * A button of a window that stays open after a failed save: the one that saves, and Avbryt beside it.
 * While the save runs it is `aria-disabled`, never `disabled`: a disabled button drops keyboard focus
 * to the page, and the pressed one must keep it, so that it can be pressed again after a failure.
 * A press does nothing meanwhile, Enter in the form's fields included.
 */
export function PendingButton({ pending, className, onClick, ...props }: ComponentProps<"button"> & { pending: boolean }) {
  return (
    <button
      {...props}
      aria-disabled={pending}
      onClick={(e) => {
        if (pending) e.preventDefault();
        else onClick?.(e);
      }}
      // Last, so that a variant's own ring does not replace the blue one.
      className={cn(className, "outline-none focus-visible:ring-3 focus-visible:ring-ring/50 dark:focus-visible:ring-ring/50 aria-disabled:opacity-50")}
    />
  );
}
