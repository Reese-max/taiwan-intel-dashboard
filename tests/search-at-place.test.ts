import { describe, expect, it } from "vitest";
import { parseSearchQuery } from "../src/search-query";

describe("句首介系詞「在」與「在哪」", () => {
  it("在台北有車禍嗎 的詞為 [台北, 車禍]", () => {
    expect(parseSearchQuery("在台北有車禍嗎").terms).toEqual(["台北", "車禍"]);
  });

  it("車禍發生在台北 的詞為 [車禍, 台北]", () => {
    expect(parseSearchQuery("車禍發生在台北").terms).toEqual(["車禍", "台北"]);
  });

  it("車禍在哪裡 的詞為 [車禍]", () => {
    expect(parseSearchQuery("車禍在哪裡").terms).toEqual(["車禍"]);
  });

  it("地震在哪 的詞為 [地震]", () => {
    expect(parseSearchQuery("地震在哪").terms).toEqual(["地震"]);
  });

  it("在淡水有人被砍嗎 的詞為 [淡水, 被砍]", () => {
    expect(parseSearchQuery("在淡水有人被砍嗎").terms).toEqual(["淡水", "被砍"]);
  });

  it("在桃園有槍擊案嗎 的詞為 [桃園, 槍擊]", () => {
    expect(parseSearchQuery("在桃園有槍擊案嗎").terms).toEqual(["桃園", "槍擊"]);
  });

  it("在中山車禍 的詞為 [中山, 車禍]", () => {
    expect(parseSearchQuery("在中山車禍").terms).toEqual(["中山", "車禍"]);
  });

  it("車禍 在 台北 的詞為 [車禍, 台北]", () => {
    expect(parseSearchQuery("車禍 在 台北").terms).toEqual(["車禍", "台北"]);
  });

  it("在野黨 的詞為 [在野黨]", () => {
    expect(parseSearchQuery("在野黨").terms).toEqual(["在野黨"]);
  });

  it("在地小吃 的詞為 [在地小吃]", () => {
    expect(parseSearchQuery("在地小吃").terms).toEqual(["在地小吃"]);
  });

  it("現在 的詞為 [現在]", () => {
    expect(parseSearchQuery("現在").terms).toEqual(["現在"]);
  });
});
