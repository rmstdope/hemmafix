import { describe, expect, it } from "vitest";
import { openNoticeArea, subscribeNoticeAreas, topNoticeArea } from "./notice-areas";

describe("notice areas", () => {
  it("has no area when nothing is open", () => {
    expect(topNoticeArea()).toBeNull();
  });

  it("puts the area opened last on top, and gives it back to the one below when it closes", () => {
    const closeSheet = openNoticeArea("sheet");
    const closeBox = openNoticeArea("box");
    expect(topNoticeArea()).toBe("box");
    closeBox();
    expect(topNoticeArea()).toBe("sheet");
    closeSheet();
    expect(topNoticeArea()).toBeNull();
  });

  it("keeps the top when an area below it closes first", () => {
    const closeSheet = openNoticeArea("sheet");
    const closeBox = openNoticeArea("box");
    closeSheet();
    expect(topNoticeArea()).toBe("box");
    closeBox();
    closeBox();
    expect(topNoticeArea()).toBeNull();
  });

  it("tells listeners until they unsubscribe", () => {
    const seen: (string | null)[] = [];
    const unsubscribe = subscribeNoticeAreas(() => seen.push(topNoticeArea()));
    openNoticeArea("sheet")();
    unsubscribe();
    openNoticeArea("box")();
    expect(seen).toEqual(["sheet", null]);
  });
});
