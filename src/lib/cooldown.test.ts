import { describe, expect, it } from "vitest";
import { againWhen, availableAt, bonusWaitingMessage, cooldownUnitWord, formatCooldown, splitBonus } from "./cooldown";

describe("the words of a wait", () => {
  it("has one and many of each unit", () => {
    expect([cooldownUnitWord("minute", 1), cooldownUnitWord("hour", 1), cooldownUnitWord("day", 1)]).toEqual([
      "minut",
      "timme",
      "dag",
    ]);
    expect([cooldownUnitWord("minute", 2), cooldownUnitWord("hour", 2), cooldownUnitWord("day", 2)]).toEqual([
      "minuter",
      "timmar",
      "dagar",
    ]);
    expect(formatCooldown({ unit: "hour", interval: 1 })).toBe("1 timme");
    expect(formatCooldown({ unit: "minute", interval: 30 })).toBe("30 minuter");
  });
});

describe("splitting off the bonus chores", () => {
  const wait = { unit: "hour" as const, interval: 1 };
  const item = (id: string, cooldown: typeof wait | null, assigneeId: string | null = null, doneAt?: string) => ({
    id,
    cooldown,
    assigneeId,
    waiting: doneAt ? { doneAt: new Date(doneAt) } : null,
  });

  it("keeps both orders, with the ones the viewer cannot do last among the bonus chores", () => {
    const { tasks, bonus } = splitBonus(
      [item("a", null), item("erik", wait, "erik"), item("all", wait), item("mine", wait, "me"), item("b", null, "erik")],
      "me",
    );
    expect(tasks.map((t) => t.id)).toEqual(["a", "b"]);
    expect(bonus.map((t) => t.id)).toEqual(["all", "mine", "erik"]);
  });

  it("puts the ones that wait last, the one done latest at the very end", () => {
    const { bonus } = splitBonus(
      [
        item("late", wait, null, "2026-12-04T12:00:00Z"),
        item("erik", wait, "erik"),
        item("early", wait, "me", "2026-12-04T11:00:00Z"),
        item("free", wait),
      ],
      "me",
    );
    expect(bonus.map((t) => t.id)).toEqual(["free", "erik", "early", "late"]);
  });
});

describe("when a bonus chore can be done again", () => {
  const done = new Date("2026-12-04T12:29:30Z");

  it("is the wait after it was done, up to the next whole minute", () => {
    expect(availableAt(done, { unit: "minute", interval: 30 }).toISOString()).toBe("2026-12-04T13:00:00.000Z");
    expect(availableAt(done, { unit: "hour", interval: 2 }).toISOString()).toBe("2026-12-04T14:30:00.000Z");
    expect(availableAt(done, { unit: "day", interval: 1 }).toISOString()).toBe("2026-12-05T12:30:00.000Z");
    expect(availableAt(new Date("2026-12-04T12:00:00Z"), { unit: "hour", interval: 1 }).toISOString()).toBe(
      "2026-12-04T13:00:00.000Z",
    );
  });

  it("is said as a clock time in Sweden, with imorgon or the weekday when it is not today", () => {
    const today = "2026-12-04"; // a Friday
    expect(againWhen(new Date("2026-12-04T13:30:00Z"), today)).toBe("kl 14:30");
    expect(againWhen(new Date("2026-12-05T06:00:00Z"), today)).toBe("imorgon 07:00");
    expect(againWhen(new Date("2026-12-10T06:00:00Z"), today)).toBe("tor 07:00");
    expect(bonusWaitingMessage("Diska", "kl 14:30")).toBe("Diska kan bockas av igen kl 14:30.");
  });
});
