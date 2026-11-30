import { describe, expect, it } from "vitest";
import { bandBottom, between, hiddenBy, shrinkDistance, shrinkProgress, toTopLabel } from "./part-bar";

describe("shrinkProgress", () => {
  it("is 0 at the top, also when a phone pulls past it", () => {
    expect(shrinkProgress(0, 20)).toBe(0);
    expect(shrinkProgress(-30, 20)).toBe(0);
  });
  it("follows the scroll over the distance and stops at 1", () => {
    expect(shrinkProgress(5, 20)).toBe(0.25);
    expect(shrinkProgress(20, 20)).toBe(1);
    expect(shrinkProgress(900, 20)).toBe(1);
  });
});

describe("shrinkDistance", () => {
  it("is the height the header loses", () => {
    expect(shrinkDistance(100, 60)).toBe(40);
  });
  it("is never shorter than a line, however little the header loses", () => {
    expect(shrinkDistance(64, 60)).toBe(24);
    expect(shrinkDistance(60, 64)).toBe(24);
  });
});

describe("between", () => {
  it("goes from one value to the other", () => {
    expect(between(20, 16, 0)).toBe(20);
    expect(between(20, 16, 0.5)).toBe(18);
    expect(between(20, 16, 1)).toBe(16);
  });
});

describe("bandBottom", () => {
  it("is the header's bottom where nothing stays under it", () => {
    expect(bandBottom(60, null)).toBe(60);
  });
  it("takes in the tabs when they are at or near the header", () => {
    expect(bandBottom(60, { top: 60, bottom: 110 })).toBe(110);
    expect(bandBottom(60, { top: 72, bottom: 122 })).toBe(122);
  });
  it("leaves out tabs that are further down, with content between", () => {
    expect(bandBottom(60, { top: 140, bottom: 190 })).toBe(60);
  });
});

describe("hiddenBy", () => {
  it("is nothing for an item below the bar", () => {
    expect(hiddenBy(200, 100)).toBe(0);
  });
  it("is how far to scroll an item out from under the bar, with room for its focus ring", () => {
    expect(hiddenBy(60, 100)).toBe(-48);
    expect(hiddenBy(104, 100)).toBe(-4);
  });
});

describe("toTopLabel", () => {
  it("names the part or list, then where it goes", () => {
    expect(toTopLabel("Uppgifter")).toBe("Uppgifter, till toppen");
    expect(toTopLabel("Handla")).toBe("Handla, till toppen");
  });
});
