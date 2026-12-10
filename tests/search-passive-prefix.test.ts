import { describe, expect, it } from "vitest";
import { parseSearchQuery } from "../src/search-query";
import { SEARCH_TOPICS } from "../src/search-topics";

describe("句首「被／遭」也比對去掉後的詞", () => {
  it("被性侵 的詞為 [被性侵]、組為 [[被性侵, 性侵]]", () => {
    const parsed = parseSearchQuery("被性侵");
    expect(parsed.terms).toEqual(["被性侵"]);
    expect(parsed.groups).toEqual([["被性侵", "性侵"]]);
  });

  it("遭偷拍 的組為 [[遭偷拍, 偷拍]]", () => {
    expect(parseSearchQuery("遭偷拍").groups).toEqual([["遭偷拍", "偷拍"]]);
  });

  it("台中被偷拍 的詞為 [台中, 被偷拍]", () => {
    expect(parseSearchQuery("台中被偷拍").terms).toEqual(["台中", "被偷拍"]);
  });

  it("被害人、被告人 照字面保留", () => {
    expect(parseSearchQuery("被害人").groups).toEqual([["被害人"]]);
    expect(parseSearchQuery("被告人").groups).toEqual([["被告人"]]);
  });

  it("被撞 照字面保留（去掉「被」後不到兩字）", () => {
    expect(parseSearchQuery("被撞").groups).toEqual([["被撞"]]);
  });

  it("被詐騙 沿用既有別名，不走到句首「被」展開", () => {
    expect(parseSearchQuery("被詐騙").groups).toEqual([["被詐騙", "詐騙", ...SEARCH_TOPICS["詐騙"]]]);
  });

  it("遭詐騙 的組含 詐騙 與 詐欺，首詞為 遭詐騙", () => {
    const group = parseSearchQuery("遭詐騙").groups[0];
    expect(group[0]).toBe("遭詐騙");
    expect(group).toContain("詐騙");
    expect(group).toContain("詐欺");
  });
});
