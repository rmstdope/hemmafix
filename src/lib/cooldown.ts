import { addDays, formatShortDay, formatTime, todayIso } from "./dates";
import { mayDoBonus } from "./permissions";

/**
 * A bonus chore ("bonusuppgift") has a wait instead of a date: how long after it was done it can
 * be done again. A chore with a wait is a bonus chore.
 */
export const COOLDOWN_UNITS = ["minute", "hour", "day"] as const;
export type CooldownUnit = (typeof COOLDOWN_UNITS)[number];
export type Cooldown = { unit: CooldownUnit; interval: number };

const WORDS: Record<CooldownUnit, { one: string; many: string }> = {
  minute: { one: "minut", many: "minuter" },
  hour: { one: "timme", many: "timmar" },
  day: { one: "dag", many: "dagar" },
};

export const cooldownUnitWord = (unit: CooldownUnit, interval: number) => WORDS[unit][interval === 1 ? "one" : "many"];
export const formatCooldown = ({ unit, interval }: Cooldown) => `${interval} ${cooldownUnitWord(unit, interval)}`;

export const BONUS_ONLY_IN_APP = "En bonusuppgift kan bara ändras i appen.";
export const bonusOnlyForMessage = (title: string, name: string) => `${title} är bara för ${name}.`;
export const bonusAssignedNotice = (title: string, name: string | null) =>
  `${name ? `Bara ${name}` : "Alla"} kan göra ”${title}”`;

const UNIT_MS: Record<CooldownUnit, number> = { minute: 60_000, hour: 3_600_000, day: 86_400_000 };

/** When a bonus chore done at `doneAt` can be done again: on a whole minute, so the time shown is true. */
export function availableAt(doneAt: Date, { unit, interval }: Cooldown): Date {
  return new Date(Math.ceil((doneAt.getTime() + UNIT_MS[unit] * interval) / 60_000) * 60_000);
}

/** "kl 14:30", "imorgon 07:00" or "tor 07:00", in the household's time zone; `today` is YYYY-MM-DD there. */
export function againWhen(until: Date, today: string): string {
  const day = todayIso(until);
  const time = formatTime(until);
  if (day === today) return `kl ${time}`;
  if (day === addDays(today, 1)) return `imorgon ${time}`;
  return `${formatShortDay(day).split(" ")[0]} ${time}`;
}

export const bonusWaitingMessage = (title: string, when: string) => `${title} kan bockas av igen ${when}.`;

/**
 * The ordinary chores and the bonus chores, each in the order given. Among the bonus chores, those
 * the viewer cannot do come after those they can, and those that wait come last, latest done at the end.
 */
export function splitBonus<
  T extends { cooldown: Cooldown | null; assigneeId: string | null; waiting?: { doneAt: Date } | null },
>(items: T[], userId: string) {
  const rank = (t: T) => (t.waiting ? 2 : mayDoBonus(userId, t.assigneeId) ? 0 : 1);
  return {
    tasks: items.filter((t) => t.cooldown === null),
    bonus: items
      .filter((t) => t.cooldown !== null)
      .sort((a, b) => rank(a) - rank(b) || (a.waiting?.doneAt.getTime() ?? 0) - (b.waiting?.doneAt.getTime() ?? 0)),
  };
}

type Waits = { waiting: { until: Date } | null };

/** The items as they stand at `now` (ms): a wait that has ended is no wait. */
export function endWaits<T extends Waits>(items: T[], now: number): T[] {
  return items.map((t) => (t.waiting && t.waiting.until.getTime() <= now ? { ...t, waiting: null } : t));
}

/** When the first wait still running at `now` ends (ms), or null when none is. */
export function nextWaitEnd(items: Waits[], now: number): number | null {
  const ends = items.flatMap((t) => (t.waiting && t.waiting.until.getTime() > now ? [t.waiting.until.getTime()] : []));
  return ends.length > 0 ? Math.min(...ends) : null;
}
