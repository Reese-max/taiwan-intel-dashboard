import { describe, expect, it } from "vitest";
import { parseSearchQuery } from "../src/search-query";

describe("句尾案件／事件／案子與贅字「發生」", () => {
  it("詐騙案件 的詞為 [詐騙]", () => {
    expect(parseSearchQuery("詐騙案件").terms).toEqual(["詐騙"]);
  });

  it("車禍事件 的詞為 [車禍]", () => {
    expect(parseSearchQuery("車禍事件").terms).toEqual(["車禍"]);
  });

  it("毒品案子 的詞為 [毒品]", () => {
    expect(parseSearchQuery("毒品案子").terms).toEqual(["毒品"]);
  });

  it("台北詐騙案件 的詞為 [台北, 詐騙]", () => {
    expect(parseSearchQuery("台北詐騙案件").terms).toEqual(["台北", "詐騙"]);
  });

  it("桃園槍擊事件 的詞為 [桃園, 槍擊]", () => {
    expect(parseSearchQuery("桃園槍擊事件").terms).toEqual(["桃園", "槍擊"]);
  });

  it("台北發生車禍 的詞為 [台北, 車禍]", () => {
    expect(parseSearchQuery("台北發生車禍").terms).toEqual(["台北", "車禍"]);
  });

  it("高雄發生了車禍 的詞為 [高雄, 車禍]", () => {
    expect(parseSearchQuery("高雄發生了車禍").terms).toEqual(["高雄", "車禍"]);
  });

  it("台北最近有沒有詐騙案件 的詞為 [台北, 詐騙] 且時間窗 7 天", () => {
    const parsed = parseSearchQuery("台北最近有沒有詐騙案件");
    expect(parsed.terms).toEqual(["台北", "詐騙"]);
    expect(parsed.windowDays).toBe(7);
  });

  it("事件 的詞為 [事件]（剩不到兩字不去掉）", () => {
    expect(parseSearchQuery("事件").terms).toEqual(["事件"]);
  });

  it("案件 的詞為 [案件]", () => {
    expect(parseSearchQuery("案件").terms).toEqual(["案件"]);
  });

  it("命案 的詞為 [命案]", () => {
    expect(parseSearchQuery("命案").terms).toEqual(["命案"]);
  });

  it("槍擊案 的詞為 [槍擊]（前面是主題詞才去掉單獨「案」）", () => {
    expect(parseSearchQuery("槍擊案").terms).toEqual(["槍擊"]);
  });

  it("竊盜案 的詞為 [竊盜]", () => {
    expect(parseSearchQuery("竊盜案").terms).toEqual(["竊盜"]);
  });

  it("桃園槍擊案 的詞為 [桃園, 槍擊]", () => {
    expect(parseSearchQuery("桃園槍擊案").terms).toEqual(["桃園", "槍擊"]);
  });

  it("騙子案 的詞為 [騙子]（口語別名也去掉）", () => {
    expect(parseSearchQuery("騙子案").terms).toEqual(["騙子"]);
  });

  it("弊案 的詞為 [弊案]", () => {
    expect(parseSearchQuery("弊案").terms).toEqual(["弊案"]);
  });

  it("竊案 的詞為 [竊案]", () => {
    expect(parseSearchQuery("竊案").terms).toEqual(["竊案"]);
  });

  it("車禍案 的詞為 [車禍案]（車禍不是主題詞，照字面）", () => {
    expect(parseSearchQuery("車禍案").terms).toEqual(["車禍案"]);
  });

  it("詐騙 詐騙案件 的詞為 [詐騙]（去重）", () => {
    expect(parseSearchQuery("詐騙 詐騙案件").terms).toEqual(["詐騙"]);
  });
});
