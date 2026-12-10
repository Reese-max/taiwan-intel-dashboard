import { describe, expect, it } from "vitest";
import { fold, parseSearchQuery } from "../src/search-query";

describe("自然語句搜尋解析", () => {
  it("解析時間、填充詞並擴充電信主題", () => {
    const parsed = parseSearchQuery("最近的電信新聞");
    expect(parsed.raw).toBe("最近的電信新聞");
    expect(parsed.windowDays).toBe(7);
    expect(parsed.terms).toEqual(["電信"]);
    expect(parsed.expanded).toEqual(expect.arrayContaining(["電信", "中華電信", "5G"]));
    expect(new Set(parsed.expanded).size).toBe(parsed.expanded.length);
  });

  it.each([
    ["近3天 毒品", 3], ["颱風", null], ["今天地震", 1], ["今日地震", 1],
    ["昨天火災", 2], ["近期資安", 7], ["這幾天交通", 7], ["本週交通", 7],
    ["這週交通", 7], ["這禮拜交通", 7], ["本月停電", 30], ["這個月食安", 30],
    ["5天內疫情", 5], ["近99天國防", 30], ["近0天國防", 1],
  ])("%s 的時間窗為 %s", (query, days) => {
    expect(parseSearchQuery(query).windowDays).toBe(days);
  });

  it("切開標點、空白與語句填充詞，保留一般關鍵字", () => {
    expect(parseSearchQuery("幫我查一下 電信、資安 有哪些相關消息？").terms).toEqual(["電信", "資安"]);
    expect(parseSearchQuery("查獲毒品").terms).toEqual(["查獲毒品"]);
    expect(parseSearchQuery(" ").expanded).toEqual([]);
  });

  it("移除問句贅字，整句發問拆出關鍵字", () => {
    expect(parseSearchQuery("最近有沒有槍擊").terms).toEqual(["槍擊"]);
    expect(parseSearchQuery("請問台北有沒有車禍").terms).toEqual(["台北", "車禍"]);
    expect(parseSearchQuery("高雄哪裡有車禍呢").terms).toEqual(["高雄", "車禍"]);
    expect(parseSearchQuery("是否有地震").terms).toEqual(["地震"]);
    expect(parseSearchQuery("是不是有詐騙").terms).toEqual(["詐騙"]);
    expect(parseSearchQuery("最近有沒有槍擊").windowDays).toBe(7);
  });

  it("移除請求語與句尾泛稱，拆出真正關鍵字", () => {
    expect(parseSearchQuery("我想知道台北的車禍").terms).toEqual(["台北", "車禍"]);
    expect(parseSearchQuery("地震狀況").terms).toEqual(["地震"]);
  });

  it("沒空格的縣市＋關鍵詞拆成兩個詞", () => {
    expect(parseSearchQuery("高雄車禍").terms).toEqual(["高雄", "車禍"]);
    expect(parseSearchQuery("臺中詐騙").terms).toEqual(["臺中", "詐騙"]);
    expect(parseSearchQuery("高雄市車禍").terms).toEqual(["高雄市", "車禍"]);
    expect(parseSearchQuery("最近高雄車禍").terms).toEqual(["高雄", "車禍"]);
    expect(parseSearchQuery("最近高雄車禍").windowDays).toBe(7);
    expect(parseSearchQuery("台中市").terms).toEqual(["台中市"]);
    expect(parseSearchQuery("高雄港").terms).toEqual(["高雄港"]);
    expect(parseSearchQuery("高雄").terms).toEqual(["高雄"]);
    expect(parseSearchQuery("車禍高雄").terms).toEqual(["車禍高雄"]);
    expect(parseSearchQuery("高雄交通").expanded).toEqual(expect.arrayContaining(["車禍"]));
  });

  it("去掉句尾問多寡與趨勢的說法", () => {
    expect(parseSearchQuery("最近詐騙很多嗎").terms).toEqual(["詐騙"]);
    expect(parseSearchQuery("詐騙有沒有變多").terms).toEqual(["詐騙"]);
    expect(parseSearchQuery("台北車禍多不多").terms).toEqual(["台北", "車禍"]);
    expect(parseSearchQuery("哪裡車禍最多").terms).toEqual(["車禍"]);
    expect(parseSearchQuery("車禍多嗎").terms).toEqual(["車禍"]);
    expect(parseSearchQuery("三峽車禍多嗎").terms).toEqual(["三峽", "車禍"]);
    expect(parseSearchQuery("槍擊案很多嗎").terms).toEqual(["槍擊"]);
    expect(parseSearchQuery("地震變多了").terms).toEqual(["地震"]);
    expect(parseSearchQuery("偷拍很多").terms).toEqual(["偷拍"]);
    expect(parseSearchQuery("厄瓜多").terms).toEqual(["厄瓜多"]);
    expect(parseSearchQuery("許多").terms).toEqual(["許多"]);
    expect(parseSearchQuery("嚴重車禍").terms).toEqual(["嚴重車禍"]);
  });

  it("國內範圍詞（台灣／全台／國內／全國）不當成關鍵字", () => {
    expect(parseSearchQuery("台灣有地震嗎").terms).toEqual(["地震"]);
    expect(parseSearchQuery("台灣 地震").terms).toEqual(["地震"]);
    expect(parseSearchQuery("臺灣的地震").terms).toEqual(["地震"]);
    expect(parseSearchQuery("全台詐騙案").terms).toEqual(["詐騙"]);
    expect(parseSearchQuery("在台灣有車禍嗎").terms).toEqual(["車禍"]);
    expect(parseSearchQuery("國內有沒有槍擊案").terms).toEqual(["槍擊"]);
    expect(parseSearchQuery("台灣有人被騙嗎").terms).toEqual(["被騙"]);
    expect(parseSearchQuery("台灣大哥大").terms).toEqual(["台灣大哥大"]);
    expect(parseSearchQuery("台灣大學").terms).toEqual(["台灣大學"]);
    expect(parseSearchQuery("國內線").terms).toEqual(["國內線"]);
    expect(parseSearchQuery("台灣").terms).toEqual(["台灣"]);
    expect(parseSearchQuery("台灣最近有地震嗎").windowDays).toBe(7);
  });

  it("媒體名稱裡的時間詞與填充詞不被拆掉", () => {
    expect(parseSearchQuery("今日新聞")).toMatchObject({ terms: ["今日新聞"], windowDays: null });
    expect(parseSearchQuery("NOWnews今日新聞 毒品")).toMatchObject({ terms: ["NOWnews今日新聞", "毒品"], windowDays: null });
    expect(parseSearchQuery("今日 毒品").windowDays).toBe(1);
  });

  it("異體字視為同字", () => {
    expect(fold("貪汙")).toBe(fold("貪污"));
    expect(fold("祕密")).toBe("秘密");
    expect(fold("啓動")).toBe("啟動");
    expect(fold("這裏")).toBe("這裡");
    expect(fold("臺北")).toBe("台北");
    expect(fold("ABC")).toBe("abc");
  });
});
