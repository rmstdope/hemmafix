import { cn } from "@/lib/utils";

/**
 * The buttons at the foot of a list window: Avbryt where there is one, and the button that saves.
 * While a save runs they are `aria-disabled`, never `disabled`: a disabled button drops keyboard
 * focus to the page, and the pressed one must keep it, so that it can be pressed again after a failure.
 */
export function SaveFooter({
  pending,
  submitLabel,
  onCancel,
  destructive = false,
}: {
  pending: boolean;
  submitLabel: string;
  /** Present when the window has an Avbryt. */
  onCancel?: () => void;
  destructive?: boolean;
}) {
  return (
    <div className="mt-4 flex justify-end gap-2">
      {onCancel && (
        <button type="button" onClick={() => !pending && onCancel()} aria-disabled={pending} className="h-11 rounded-xl border px-4 font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-disabled:opacity-50">
          Avbryt
        </button>
      )}
      <button
        type="submit"
        aria-disabled={pending}
        className={cn("h-11 rounded-xl px-4 font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-disabled:opacity-50", destructive ? "bg-destructive text-white" : "bg-primary text-primary-foreground")}
      >
        {submitLabel}
      </button>
    </div>
  );
}
