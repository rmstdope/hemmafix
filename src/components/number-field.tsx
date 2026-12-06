import { Input } from "@/components/ui/input";

/** The number of a chore form's "how often": what is typed goes to the server as it is. */
export function NumberField({
  name,
  label,
  value,
  onChange,
}: {
  name: string;
  /** The field's accessible name. */
  label: string;
  /** What the field holds. */
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      type="number"
      name={name}
      aria-label={label}
      inputMode="numeric"
      // No required, min or max: the browser's refusal is in its own language. The server answers instead.
      step="any"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-11 text-base md:text-sm"
    />
  );
}
