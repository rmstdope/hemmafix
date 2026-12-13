import { PendingButton } from "@/components/pending-button";
import { cn } from "@/lib/utils";

/** The buttons at the foot of a list window: Avbryt where there is one, and the button that saves. */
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
        <PendingButton pending={pending} type="button" onClick={onCancel} className="h-11 rounded-xl border px-4 font-semibold">
          Avbryt
        </PendingButton>
      )}
      <PendingButton
        pending={pending}
        type="submit"
        className={cn("h-11 rounded-xl px-4 font-semibold", destructive ? "bg-destructive text-white" : "bg-primary text-primary-foreground")}
      >
        {submitLabel}
      </PendingButton>
    </div>
  );
}
