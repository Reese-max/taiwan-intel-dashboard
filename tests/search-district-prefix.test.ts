import { describe, expect, it } from "vitest";
import { parseSearchQuery } from "../src/search-query";

describe("句首鄉鎮市區名", () => {
  it("淡水砍人 的詞為 [淡水, 砍人]", () => {
    expect(parseSearchQuery("淡水砍人").terms).toEqual(["淡水", "砍人"]);
  });

  it("淡水區砍人 的詞為 [淡水, 砍人]（區字可省略）", () => {
    expect(parseSearchQuery("淡水區砍人").terms).toEqual(["淡水", "砍人"]);
  });

  it("板橋區車禍 的詞為 [板橋, 車禍]", () => {
    expect(parseSearchQuery("板橋區車禍").terms).toEqual(["板橋", "車禍"]);
  });

  it("新北淡水砍人 的詞為 [新北, 淡水, 砍人]", () => {
    expect(parseSearchQuery("新北淡水砍人").terms).toEqual(["新北", "淡水", "砍人"]);
  });

  it("淡水有人被砍 的詞為 [淡水, 被砍]", () => {
    expect(parseSearchQuery("淡水有人被砍").terms).toEqual(["淡水", "被砍"]);
  });

  it("淡水砍人案 的詞為 [淡水, 砍人]", () => {
    expect(parseSearchQuery("淡水砍人案").terms).toEqual(["淡水", "砍人"]);
  });

  it("觀音有車禍嗎 的詞為 [觀音, 車禍]", () => {
    expect(parseSearchQuery("觀音有車禍嗎").terms).toEqual(["觀音", "車禍"]);
  });

  it("三峽車禍案件 的詞為 [三峽, 車禍]", () => {
    expect(parseSearchQuery("三峽車禍案件").terms).toEqual(["三峽", "車禍"]);
  });

  it("中山高車禍 的詞為 [中山高車禍]（剩下的不是事件詞不拆）", () => {
    expect(parseSearchQuery("中山高車禍").terms).toEqual(["中山高車禍"]);
  });

  it("淡水老街 的詞為 [淡水老街]", () => {
    expect(parseSearchQuery("淡水老街").terms).toEqual(["淡水老街"]);
  });

  it("南港展覽館 的詞為 [南港展覽館]", () => {
    expect(parseSearchQuery("南港展覽館").terms).toEqual(["南港展覽館"]);
  });

  it("大安區域 的詞為 [大安區域]", () => {
    expect(parseSearchQuery("大安區域").terms).toEqual(["大安區域"]);
  });

  it("淡水 的詞為 [淡水]（沒有後續詞不拆）", () => {
    expect(parseSearchQuery("淡水").terms).toEqual(["淡水"]);
  });
});
