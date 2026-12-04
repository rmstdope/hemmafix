import { cn } from "@/lib/utils";

export type TaskKind = "recurring" | "once" | "bonus";

const LABELS: Record<TaskKind, string> = { recurring: "Återkommande", once: "En gång", bonus: "Bonus" };

/** The choices under "Hur ofta?". A disabled one is greyed out and pressing it does nothing. */
export function KindSwitch({
  kinds,
  value,
  disabled = [],
  onChange,
}: {
  kinds: TaskKind[];
  value: TaskKind;
  disabled?: TaskKind[];
  onChange: (kind: TaskKind) => void;
}) {
  return (
    <div className={cn("grid gap-1 rounded-lg bg-muted p-1", kinds.length === 3 ? "grid-cols-[1.5fr_1fr_1fr]" : "grid-cols-2")}>
      {kinds.map((kind) => (
        <label
          key={kind}
          className={cn(
            "flex h-9 items-center justify-center rounded-md text-center has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
            disabled.includes(kind) ? "text-muted-foreground/40" : "cursor-pointer",
            value === kind ? "bg-background font-medium shadow-sm" : !disabled.includes(kind) && "text-muted-foreground",
          )}
        >
          <input
            type="radio"
            name="kind"
            value={kind}
            checked={value === kind}
            disabled={disabled.includes(kind)}
            onChange={() => onChange(kind)}
            className="sr-only"
          />
          {LABELS[kind]}
        </label>
      ))}
    </div>
  );
}
