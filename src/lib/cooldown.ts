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

/** Doing a bonus chore is not built yet; this is what a tick answers until it is. */
export const BONUS_NOT_YET = "Bonusuppgifter kan inte bockas av ännu.";
export const BONUS_ONLY_IN_APP = "En bonusuppgift kan bara ändras i appen.";
export const bonusOnlyForMessage = (title: string, name: string) => `${title} är bara för ${name}.`;
export const bonusAssignedNotice = (title: string, name: string | null) =>
  `${name ? `Bara ${name}` : "Alla"} kan göra ”${title}”`;

/** The ordinary chores and the bonus chores, each in the order given; bonus chores the viewer cannot do come last. */
export function splitBonus<T extends { cooldown: Cooldown | null; assigneeId: string | null }>(items: T[], userId: string) {
  const bonus = items.filter((t) => t.cooldown !== null);
  return {
    tasks: items.filter((t) => t.cooldown === null),
    bonus: [
      ...bonus.filter((t) => mayDoBonus(userId, t.assigneeId)),
      ...bonus.filter((t) => !mayDoBonus(userId, t.assigneeId)),
    ],
  };
}
