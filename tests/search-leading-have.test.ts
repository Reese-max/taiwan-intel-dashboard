import { describe, expect, it } from "vitest";
import { parseSearchQuery } from "../src/search-query";

describe("句首單字「有」", () => {
  it("台北有車禍嗎 的詞為 [台北, 車禍]", () => {
    expect(parseSearchQuery("台北有車禍嗎").terms).toEqual(["台北", "車禍"]);
  });

  it("最近有地震嗎 的詞為 [地震] 且時間窗 7 天", () => {
    const parsed = parseSearchQuery("最近有地震嗎");
    expect(parsed.terms).toEqual(["地震"]);
    expect(parsed.windowDays).toBe(7);
  });

  it("有詐騙案嗎 的詞為 [詐騙]", () => {
    expect(parseSearchQuery("有詐騙案嗎").terms).toEqual(["詐騙"]);
  });

  it("桃園有槍擊案嗎 的詞為 [桃園, 槍擊]", () => {
    expect(parseSearchQuery("桃園有槍擊案嗎").terms).toEqual(["桃園", "槍擊"]);
  });

  it("有毒 的詞為 [有毒]（只剩一字照字面保留）", () => {
    expect(parseSearchQuery("有毒").terms).toEqual(["有毒"]);
  });

  it("有 的詞為 [有]", () => {
    expect(parseSearchQuery("有").terms).toEqual(["有"]);
  });

  it("有沒有槍擊 的詞為 [槍擊]（原行為不變）", () => {
    expect(parseSearchQuery("有沒有槍擊").terms).toEqual(["槍擊"]);
  });
});
