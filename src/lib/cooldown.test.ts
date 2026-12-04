import { describe, expect, it } from "vitest";
import { cooldownUnitWord, formatCooldown, splitBonus } from "./cooldown";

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
  const item = (id: string, cooldown: typeof wait | null, assigneeId: string | null = null) => ({ id, cooldown, assigneeId });

  it("keeps both orders, with the ones the viewer cannot do last among the bonus chores", () => {
    const { tasks, bonus } = splitBonus(
      [item("a", null), item("erik", wait, "erik"), item("all", wait), item("mine", wait, "me"), item("b", null, "erik")],
      "me",
    );
    expect(tasks.map((t) => t.id)).toEqual(["a", "b"]);
    expect(bonus.map((t) => t.id)).toEqual(["all", "mine", "erik"]);
  });
});
