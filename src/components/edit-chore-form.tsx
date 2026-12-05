"use client";

import { useActionState, useState } from "react";
import { toast } from "sonner";
import { editChore, type ActionState } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { submitKeepingValues } from "@/components/submit-keeping-values";
import { DEFAULT_COINS } from "@/lib/coins";
import type { Cooldown } from "@/lib/cooldown";
import type { Recurrence, RecurrenceUnit } from "@/lib/recurrence";
import { CoinStepper } from "./coin-stepper";
import { fieldClass } from "./field-class";
import { KindSwitch, type TaskKind } from "./kind-switch";
import { RoomField } from "./room-field";
import { WaitField } from "./wait-field";

type Option = { id: string; name: string };
type Room = Option & { floorId: string };

const UNITS: { value: RecurrenceUnit; one: string; many: string }[] = [
  { value: "day", one: "dag", many: "dagar" },
  { value: "week", one: "vecka", many: "veckor" },
  { value: "month", one: "månad", many: "månader" },
];

/** Edits a task in place: title, room, how often and when it is next due. */
export function EditChoreForm({
  task,
  floors,
  rooms,
  onDone,
}: {
  /** The open instance the form edits from, and its task. */
  task: {
    id: string;
    title: string;
    roomId: string | null;
    recurrence: Recurrence | null;
    cooldown: Cooldown | null;
    dueDate: string | null;
    coins: number | null;
  };
  floors: Option[];
  rooms: Room[];
  onDone: () => void;
}) {
  // A bonus chore stays one, and no other task becomes one.
  const bonus = task.cooldown !== null;
  const [kind, setKind] = useState<TaskKind>(bonus ? "bonus" : task.recurrence ? "recurring" : "once");
  const [waitInterval, setWaitInterval] = useState(String(task.cooldown?.interval ?? 1));
  const [waitUnit, setWaitUnit] = useState(task.cooldown?.unit ?? "hour");
  const [interval, setInterval] = useState(String(task.recurrence?.interval ?? 1));
  const [roomId, setRoomId] = useState(task.roomId ?? "");
  const [coins, setCoins] = useState(task.coins ?? DEFAULT_COINS);
  const [, action, pending] = useActionState<ActionState, FormData>(async (prev, formData) => {
    const result = await editChore(task.id, prev, formData);
    if (result.ok) {
      toast.success("Uppgiften är ändrad");
      onDone();
    } else if (result.error) {
      toast.error(result.error);
    }
    return result;
  }, { ok: false });
  const recurring = kind === "recurring";

  return (
    <form onSubmit={submitKeepingValues(action)} className="w-full space-y-3" aria-label={`Ändra ${task.title}`}>
      <label className="block space-y-1 text-sm">
        <span className="text-muted-foreground">Vad ska göras?</span>
        <Input
          name="title"
          defaultValue={task.title}
          aria-label="Titel"
          autoComplete="off"
          required
          maxLength={200}
          className="h-11 text-base md:text-sm"
        />
      </label>

      <RoomField floors={floors} rooms={rooms} roomId={roomId} onChange={setRoomId} />

      <fieldset className="space-y-2 text-sm">
        <legend className="mb-1 text-muted-foreground">Hur ofta?</legend>
        <KindSwitch
          kinds={["recurring", "once", "bonus"]}
          value={kind}
          disabled={bonus ? ["recurring", "once"] : ["bonus"]}
          onChange={setKind}
        />
        {bonus && <WaitField interval={waitInterval} unit={waitUnit} onInterval={setWaitInterval} onUnit={setWaitUnit} />}
        {recurring && (
          <div className="grid grid-cols-[auto_5rem_1fr] items-center gap-2">
            <span>Var</span>
            <Input
              type="number"
              name="interval"
              aria-label="Antal"
              inputMode="numeric"
              // No min or max: the browser's refusal is in its own language. The server answers instead.
              step="any"
              required
              value={interval}
              onChange={(e) => setInterval(e.target.value)}
              className="h-11 text-base md:text-sm"
            />
            <select name="unit" aria-label="Enhet" defaultValue={task.recurrence?.unit ?? "week"} className={fieldClass}>
              {UNITS.map((u) => (
                <option key={u.value} value={u.value}>
                  {interval === "1" ? u.one : u.many}
                </option>
              ))}
            </select>
          </div>
        )}
      </fieldset>

      {!bonus && (
        <label className="block space-y-1 text-sm">
          <span className="text-muted-foreground">{recurring ? "Nästa gång" : "Klart senast"}</span>
          <input
            type="date"
            name="dueDate"
            aria-label={recurring ? "Nästa gång" : "Klart senast"}
            defaultValue={task.dueDate ?? ""}
            className={fieldClass}
          />
        </label>
      )}

      <CoinStepper name="coins" value={coins} onChange={setCoins} />

      <div className="flex gap-2">
        <Button type="submit" className="h-11 flex-1" disabled={pending}>
          Spara
        </Button>
        <Button type="button" variant="ghost" className="h-11" onClick={onDone}>
          Avbryt
        </Button>
      </div>
    </form>
  );
}
