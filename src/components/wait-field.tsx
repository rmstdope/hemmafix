import { COOLDOWN_UNITS, cooldownUnitWord, type CooldownUnit } from "@/lib/cooldown";
import { fieldClass } from "./field-class";
import { NumberField } from "./number-field";

/** "Kan göras igen efter": how long a bonus chore waits after it was done. */
export function WaitField({
  interval,
  unit,
  onInterval,
  onUnit,
}: {
  /** What the number field holds. */
  interval: string;
  unit: CooldownUnit;
  onInterval: (value: string) => void;
  onUnit: (unit: CooldownUnit) => void;
}) {
  return (
    <div className="space-y-1">
      <p className="text-muted-foreground">Kan göras igen efter</p>
      <div className="grid grid-cols-[5rem_1fr] items-center gap-2">
        <NumberField name="waitInterval" label="Kan göras igen efter" value={interval} onChange={onInterval} />
        <select
          name="waitUnit"
          aria-label="Enhet"
          value={unit}
          onChange={(e) => onUnit(e.target.value as CooldownUnit)}
          className={fieldClass}
        >
          {COOLDOWN_UNITS.map((u) => (
            <option key={u} value={u}>
              {cooldownUnitWord(u, Number(interval))}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
