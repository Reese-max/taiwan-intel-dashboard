import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// @ts-expect-error — JS ESM module without types
import {
  mapCgaEvents,
  fetchAgriculturePrices,
  fetchCdcInfluenza,
  fetchEconomicIndicators,
  fetchEducationSnapshot,
  fetchFinanceDerivatives,
  fetchFireStatistics,
  fetchHealthcareFacilities,
  fetchLaborStatistics,
  fetchMndActivity,
  fetchParkingHsinchu,
  fetchParkingTaoyuan,
  fetchSocialPopulation,
  fetchTfdaNoncompliant,
  mapCdcInfluenzaEvent,
  mapMndActivityEvent,
  mapTaipowerSupplyEvent,
  mapTfdaEvents,
  mapTwcertEvents,
  mapWraRiverLevelEvents,
  mapWraReservoirEvents,
  officialDateIso,
  parseCdcWeeklyReports,
  parseCgaNewsLinks,
  parseMndActivityLinks,
  parseTwcertRss,
  parseWraReservoirRows,
} from "../scripts/lib/fetch-official.mjs";
import { validateEventContract } from "../scripts/lib/event-contract.mjs";
// @ts-expect-error — JS ESM module without types
import { fetchDirectOfficialSources } from "../scripts/lib/direct-official-sources.mjs";

const FETCHED_AT = "2026-07-16T02:00:00.000Z";
const FIXTURES = join("tests", "fixtures");
const fixtureResponse = (name: string) =>
  async () => new Response(readFileSync(join(FIXTURES, name)), { status: 200 });

describe("臺北市消防統計", () => {
  it("排除行政區=總計列，不重複加總官方總數", async () => {
    const [event] = await fetchFireStatistics({ fetchImpl: fixtureResponse("official-fire-134922.csv") });
    expect(event.summary).toContain("共 99612 件受理案件，其中火災 690 件、救護 97669 件；涵蓋 13 個行政區");
  });
});

describe("農產品價格有界查詢", () => {
  const now = new Date("2026-11-05T01:00:00Z");
  const row = { YEAR: "2026", MONTH: "11", PERIOD: "04", PRODUCTNAME: "柳橙", AVGPRICE: "23.3" };
  const json = (rows: unknown) => new Response(JSON.stringify(rows), { status: 200 });

  it("以臺灣當月查詢且不截斷筆數，保留每日與旬報的完整最新數字", async () => {
    const rows = [row, { ...row, PERIOD: "上旬", PRODUCTNAME: "甘藍" }, { ...row, PERIOD: "10", PRODUCTNAME: "香蕉" }];
    const fetchImpl = vi.fn(async (_url: string) => json(rows));
    const events = await fetchAgriculturePrices({ fetchImpl, now: new Date("2026-11-10T01:00:00Z") });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(url.searchParams.get("YEAR")).toBe("2026");
    expect(url.searchParams.get("MONTH")).toBe("11");
    expect(url.searchParams.has("$top")).toBe(false);
    expect(events[0].summary).toContain("可用 2 筆");
  });

  it("跨年使用臺灣日期，當月空時退回全量而保留前月統計", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(json([])).mockResolvedValueOnce(json([row, { ...row, PRODUCTNAME: "甘藍" }]));
    const events = await fetchAgriculturePrices({ fetchImpl, now: new Date("2026-12-31T16:30:00Z") });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const first = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(first.searchParams.get("YEAR")).toBe("2027");
    expect(first.searchParams.get("MONTH")).toBe("01");
    expect(new URL(String(fetchImpl.mock.calls[1][0])).searchParams.has("YEAR")).toBe(false);
    expect(events[0].summary).toContain("可用 2 筆");
  });

  it.each([
    ["過期", [{ ...row, PERIOD: "01" }], new Date("2026-11-20T01:00:00Z")],
    ["月份不符", [{ ...row, MONTH: "10" }], now],
    ["價格損壞", [{ ...row, AVGPRICE: "invalid" }], now],
    ["非陣列", {}, now],
    ["達到服務筆數上限", Array.from({ length: 9999 }, () => row), now],
  ] as const)("%s 回應退回全量，不靜默縮小數字", async (_label, partial, at) => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(json(partial)).mockResolvedValueOnce(json([row, { ...row, PRODUCTNAME: "甘藍" }]));
    const events = await fetchAgriculturePrices({ fetchImpl, now: at });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(events[0].summary).toContain("可用 2 筆");
  });

  it("當月夾雜休市無價格列時仍用當月結果，不退回全量", async () => {
    const fetchImpl = vi.fn(async (_url: string) => json([row, { ...row, PRODUCTNAME: "甘藍" }, { ...row, PERIOD: "01", PRODUCTNAME: "休市", AVGPRICE: "-" }]));
    const events = await fetchAgriculturePrices({ fetchImpl, now });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(events[0].summary).toContain("可用 2 筆");
  });

  it("範圍請求失敗可退回全量，全量也不足則必須失敗", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response("blocked", { status: 403 })).mockResolvedValueOnce(json([]));
    await expect(fetchAgriculturePrices({ fetchImpl, now })).rejects.toThrow("有效資料列陣列");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("官方來源 mapper", () => {
  it("解析國防部空軍每日臺海動態並映射完整事件", () => {
    const links = parseMndActivityLinks(`
      <a href="/TW/News/News_Detail.aspx?CID=213&amp;ID=59083">
        中共解放軍臺海周邊海、空域動態（115年7月15日） 2026/07/15
      </a>
    `);
    expect(links).toEqual([{
      id: "59083",
      title: "中共解放軍臺海周邊海、空域動態（115年7月15日）",
      date: "2026/07/15",
      url: "https://air.mnd.gov.tw/TW/News/News_Detail.aspx?CID=213&ID=59083",
    }]);

    const event = mapMndActivityEvent({
      ...links[0],
      detailText: "迄0600時止，偵獲共機6架次（進入東部空域1架次）、共艦7艘及公務船3艘，持續在臺海周邊活動。",
    }, { fetchedAt: FETCHED_AT });
    expect(event).toMatchObject({
      category: "國防",
      scope: "domestic",
      region: "臺灣周邊海空域",
      riskLevel: "medium",
      source: { datasetId: "mnd-pla-activity", fetchedAt: FETCHED_AT },
    });
    expect(event.summary).toContain("共機6架次");
    expect(validateEventContract([event]).invalid).toEqual([]);
  });

  it("MND 單篇明細失敗時仍保留其他成功文章", async () => {
    const list = `
      <a href="/TW/News/News_Detail.aspx?CID=213&amp;ID=1">臺海動態一 2026/07/15</a>
      <a href="/TW/News/News_Detail.aspx?CID=213&amp;ID=2">臺海動態二 2026/07/14</a>
    `;
    const fetchImpl = async (url: string) => {
      if (url.includes("News_List")) return new Response(list, { status: 200 });
      if (url.includes("ID=1")) return new Response("暫時失敗", { status: 500 });
      return new Response("迄今日0600時止，偵獲共機1架、共艦5艘次，持續在臺海周邊活動。", { status: 200 });
    };
    const events = await fetchMndActivity({ limit: 2, fetchImpl });
    expect(events).toHaveLength(1);
    expect(events[0].summary).toContain("共機1架");
    expect(events[0].riskLevel).toBe("medium");
  });

  it("把 CDC 最新兩週類流感急診資料彙成一筆全國趨勢", () => {
    const rows = [
      { 年: "2026", 週: "26", 年齡別: "0-4", 縣市: "臺北市", 類流感急診就診人次: "100" },
      { 年: "2026", 週: "26", 年齡別: "0-4", 縣市: "新北市", 類流感急診就診人次: "100" },
      { 年: "2026", 週: "27", 年齡別: "0-4", 縣市: "臺北市", 類流感急診就診人次: "130" },
      { 年: "2026", 週: "27", 年齡別: "0-4", 縣市: "新北市", 類流感急診就診人次: "130" },
    ];
    const event = mapCdcInfluenzaEvent(rows, { fetchedAt: FETCHED_AT });
    expect(event).toMatchObject({
      category: "衛生",
      region: "全國",
      riskLevel: "medium",
      source: { datasetId: "cdc-rods-influenza", cadence: "daily", maxAgeHours: 48 },
    });
    expect(event.summary).toContain("260");
    expect(event.summary).toContain("30%");
    expect(validateEventContract([event]).invalid).toEqual([]);
  });

  it("CDC 官方端暫時性連線失敗時有限重試，成功後仍通過契約", async () => {
    const rows = [
      { 年: "2026", 週: "26", 類流感急診就診人次: "100" },
      { 年: "2026", 週: "27", 類流感急診就診人次: "120" },
    ];
    let attempts = 0;
    const fetchImpl = async () => {
      attempts += 1;
      if (attempts === 1) {
        const cause = Object.assign(new Error("socket reset"), { code: "ECONNRESET" });
        throw new TypeError("fetch failed", { cause });
      }
      return new Response(JSON.stringify(rows), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const events = await fetchCdcInfluenza({ fetchImpl, retryDelayMs: 0 });
    expect(attempts).toBe(2);
    expect(events).toHaveLength(1);
    expect(validateEventContract(events).invalid).toEqual([]);
  });

  it("RODS 主機持續連線失敗時改用 CDC 官方疫情監測週報，且不冒充就診數", async () => {
    const weeklyHtml = `
      <table><tbody><tr>
        <td headers="weeks">27</td>
        <td headers="date">2026/7/5-2026/7/11</td>
        <td headers="link"><a href="/File/Get/report-27">例行記者會疫情監測週報_2026年第27週.pdf</a></td>
      </tr></tbody></table>
    `;
    expect(parseCdcWeeklyReports(weeklyHtml)).toEqual([{
      year: 2026,
      week: 27,
      dateRange: "2026/7/5-2026/7/11",
      url: "https://www.cdc.gov.tw/File/Get/report-27",
      title: "例行記者會疫情監測週報_2026年第27週.pdf",
    }]);

    let rodsAttempts = 0;
    const fetchImpl = async (url: string) => {
      if (url.includes("od.cdc.gov.tw")) {
        rodsAttempts += 1;
        const cause = Object.assign(new Error("Connect Timeout Error"), { code: "UND_ERR_CONNECT_TIMEOUT" });
        throw new TypeError("fetch failed", { cause });
      }
      return new Response(weeklyHtml, { status: 200, headers: { "content-type": "text/html" } });
    };

    const events = await fetchCdcInfluenza({ fetchImpl, retryDelayMs: 0 });
    expect(rodsAttempts).toBe(3);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      category: "衛生",
      region: "全國",
      riskLevel: "low",
      source: {
        datasetId: "cdc-weekly-surveillance-report",
        fallbackFrom: "cdc-rods-influenza",
        url: "https://www.cdc.gov.tw/File/Get/report-27",
      },
    });
    expect(events[0].summary).not.toMatch(/就診人次\s*\d/);
    expect(validateEventContract(events).invalid).toEqual([]);
  });

  it("只收 TFDA 最近期間的不合格食品邊境查驗", () => {
    const duplicate = { 產地: "日本", 主旨: "冷凍草莓", 原因: "農藥殘留不符規定", 進口商名稱: "甲公司", 處置情形: "退運或銷毀", 發布日期: "2026/07/14", 附圖: "https://example.test/a" };
    const events = mapTfdaEvents([
      duplicate,
      { ...duplicate },
      { 產地: "美國", 主旨: "舊資料", 原因: "不符規定", 進口商名稱: "乙公司", 處置情形: "退運", 發布日期: "2025/01/01" },
    ], { fetchedAt: FETCHED_AT, now: Date.parse(FETCHED_AT), retentionDays: 30 });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      category: "食安",
      region: "全國",
      riskLevel: "medium",
      source: { datasetId: "tfda-noncompliant-food" },
    });
    expect(events[0].summary).toContain("日本");
    expect(validateEventContract(events).invalid).toEqual([]);
  });

  it("TFDA 回應 schema 漂移時拒絕標成成功 0 筆", async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ error: "changed" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
    await expect(fetchTfdaNoncompliant({ fetchImpl })).rejects.toThrow("TFDA 回應不是有效資料列陣列");
  });

  it("第二波四個官方來源皆映射為可驗證事件，且排除水庫計畫性空庫", () => {
    const cga = mapCgaEvents(parseCgaNewsLinks(`
      <a href="ct?xItem=168424&amp;ctNode=650&amp;mp=999">
        115/07/14 颱風甫過中國海警隨即襲擾金門 海巡強勢驅離
      </a>
    `), { fetchedAt: FETCHED_AT, now: Date.parse(FETCHED_AT) });
    const twcert = mapTwcertEvents(parseTwcertRss(`
      <item><title><![CDATA[範例系統 - SQL Injection]]></title>
      <link>https://www.twcert.org.tw/tw/cp-132-11035-test-1.html</link>
      <pubDate>Wed, 15 Jul 2026 07:11:00 GMT</pubDate></item>
    `), { fetchedAt: FETCHED_AT, now: Date.parse(FETCHED_AT) });
    const taipower = mapTaipowerSupplyEvent({ records: [
      { curr_load: "3727.4", curr_util_rate: "74" },
      { fore_peak_dema_load: "4050.0", fore_peak_resv_capacity: "324", fore_peak_resv_rate: "8.0", fore_peak_resv_indicator: "Y", publish_time: "115.07.16(四)09:20" },
    ] }, { fetchedAt: FETCHED_AT });
    const wra = mapWraReservoirEvents(parseWraReservoirRows(`
      <table><tr><th>水庫</th><th>有效蓄水量</th><th>水位</th><th>蓄水率</th><th>記錄時間</th></tr>
      <tr><td>石門水庫</td><td>5000</td><td>220</td><td>95%</td><td>115-07-16 09:00</td></tr>
      <tr><td>阿公店水庫 每年6/1至9/10為空庫防淤期不蓄水</td><td>64</td><td>30.47</td><td>4.32%</td><td>115-07-16 08:00</td></tr></table>
    `), { fetchedAt: FETCHED_AT });

    expect(cga[0]).toMatchObject({ category: "海事", region: "金門縣", source: { datasetId: "cga-maritime-news" } });
    expect(twcert[0]).toMatchObject({ category: "資安", region: "全國", source: { datasetId: "twcert-tvn-rss" } });
    expect(taipower).toMatchObject({
      category: "能源",
      timestamp: "2026-07-16T01:20:00.000Z",
      riskLevel: "high",
      source: { datasetId: "taipower-supply-demand", cadence: "10min", maxAgeHours: 6 },
    });
    expect(wra).toHaveLength(1);
    expect(wra[0]).toMatchObject({ category: "水情", region: "桃園市", riskLevel: "low", source: { datasetId: "wra-reservoir-levels" } });
    expect(validateEventContract([...cga, ...twcert, taipower, ...wra]).invalid).toEqual([]);
  });

  it("即時河川水位依測站地址彙成縣市級官方水情", () => {
    const events = mapWraRiverLevelEvents([
      { stationid: "1010H006", checkresult: "true", datetime: "2026-07-16T09:20:00", waterlevel: "7.1" },
      { stationid: "1010H007", checkresult: "true", datetime: "2026-07-16T09:30:00", waterlevel: "2.3" },
      { stationid: "1010H008", checkresult: "false", datetime: "2026-07-16T09:30:00", waterlevel: "99" },
    ], [
      { basinidentifier: "1010H006", observatoryname: "甲站", rivername: "基隆河", locationaddress: "新北市汐止區", alertlevel1: "9", alertlevel2: "8", alertlevel3: "6" },
      { basinidentifier: "1010H007", observatoryname: "乙站", rivername: "新店溪", locationaddress: "新北市新店區", alertlevel1: "", alertlevel2: "", alertlevel3: "" },
      { basinidentifier: "1010H008", observatoryname: "異常站", rivername: "淡水河", locationaddress: "臺北市中正區", alertlevel1: "1" },
    ], { fetchedAt: FETCHED_AT });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      category: "水情",
      region: "新北市",
      timestamp: "2026-07-16T01:30:00.000Z",
      riskLevel: "medium",
      source: { datasetId: "wra-river-levels", cadence: "10min", maxAgeHours: 2 },
    });
    expect(events[0].summary).toContain("有效觀測 2 站");
    expect(events[0].summary).toContain("1 站達警戒值");
    expect(validateEventContract(events).invalid).toEqual([]);
  });

});

describe("officialDateIso 民國/西元日期判別", () => {
  it("西元日期不誤判為民國年（三位數前是數字時不可匹配）", () => {
    expect(String(officialDateIso("2026-12-05 10:00")).slice(0, 4)).toBe("2026");
    expect(String(officialDateIso("2026/12/05")).slice(0, 4)).toBe("2026");
  });

  it("民國日期維持原結果", () => {
    expect(officialDateIso("115.07.16(四)09:20")).toBe("2026-07-16T01:20:00.000Z");
    expect(officialDateIso("115/07/14")).toBe("2026-07-13T16:00:00.000Z");
  });
});

describe("官方直連來源（原 Twinkle 批次）", () => {
  const cases: Array<{
    key: string;
    fixture: string;
    run: () => Promise<Array<{ title?: string; category?: string; source?: { datasetId?: string } }>>;
    datasetId: string;
    category: string;
  }> = [
    { key: "parkingHsinchu", fixture: "official-parking-129136.json", run: () => fetchParkingHsinchu({ fetchImpl: fixtureResponse("official-parking-129136.json") }), datasetId: "129136", category: "交通" },
    { key: "parkingTaoyuan", fixture: "official-parking-25940.xml", run: () => fetchParkingTaoyuan({ fetchImpl: fixtureResponse("official-parking-25940.xml") }), datasetId: "25940", category: "交通" },
    { key: "economy", fixture: "official-economy-13228.json", run: () => fetchEconomicIndicators({ fetchImpl: fixtureResponse("official-economy-13228.json") }), datasetId: "13228", category: "經濟" },
    { key: "agriPrices", fixture: "official-agri-70930.json", run: () => fetchAgriculturePrices({ fetchImpl: fixtureResponse("official-agri-70930.json") }), datasetId: "70930", category: "農業" },
    { key: "healthFacilities", fixture: "official-healthcare-39331.csv", run: () => fetchHealthcareFacilities({ fetchImpl: fixtureResponse("official-healthcare-39331.csv") }), datasetId: "39331", category: "衛生" },
    { key: "fireStats", fixture: "official-fire-134922.csv", run: () => fetchFireStatistics({ fetchImpl: fixtureResponse("official-fire-134922.csv") }), datasetId: "134922", category: "消防" },
    { key: "socialPopulation", fixture: "official-population-84049.json", run: () => fetchSocialPopulation({ fetchImpl: fixtureResponse("official-population-84049.json") }), datasetId: "84049", category: "社福" },
    { key: "education", fixture: "official-education-124173.csv", run: () => fetchEducationSnapshot({ fetchImpl: fixtureResponse("official-education-124173.csv") }), datasetId: "124173", category: "教育" },
    { key: "financeDerivatives", fixture: "official-finance-11598.csv", run: () => fetchFinanceDerivatives({ fetchImpl: fixtureResponse("official-finance-11598.csv") }), datasetId: "11598", category: "金融" },
    { key: "laborStats", fixture: "official-labor-123349.csv", run: () => fetchLaborStatistics({ fetchImpl: fixtureResponse("official-labor-123349.csv") }), datasetId: "123349", category: "勞動" },
  ];

  it.each(cases)("$key 由真實 fixture 產生單一可驗證事件", async ({ run, datasetId, category }) => {
    const events = await run();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ category, source: { datasetId } });
    expect(events[0].title).toBeTruthy();
    expect(validateEventContract(events).invalid).toEqual([]);
  });

  it("healthFacilities 收到 200 的 HTML 錯誤頁時當來源失敗，不產生假統計", async () => {
    const html = "<!DOCTYPE html>\n<html><body>\n系統維護中\n</body></html>\n";
    await expect(fetchHealthcareFacilities({ fetchImpl: async () => new Response(html, { status: 200 }) }))
      .rejects.toThrow("表頭不符");
  });

  it("fetchDirectOfficialSources 透過 wants 開關呼叫新註冊來源", async () => {
    const calls: string[] = [];
    // 農產品 fixture 是 2026-11-03 資料；超過 7 天會退回全量多打一次 fetch，故固定時鐘。
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-10T01:00:00Z"));
    vi.stubGlobal("fetch", async (url: string) => {
      calls.push(url);
      if (url.includes("hispark.hccg.gov.tw")) return fixtureResponse("official-parking-129136.json")();
      if (url.includes("data.moa.gov.tw")) return fixtureResponse("official-agri-70930.json")();
      return new Response("not found", { status: 404 });
    });
    try {
      const result = await fetchDirectOfficialSources({
        wants: (key: string) => key === "parkingHsinchu" || key === "agriPrices",
        logger: { log: () => {}, error: () => {} },
      });
      expect(result.statusByKey.parkingHsinchu).toMatchObject({ ok: true, count: 1, datasetId: "129136" });
      expect(result.statusByKey.agriPrices).toMatchObject({ ok: true, count: 1, datasetId: "70930" });
      expect(result.statusByKey.mnd).toEqual({ skipped: true });
      expect(result.freshByKey.parkingHsinchu).toHaveLength(1);
      expect(result.freshByKey.agriPrices).toHaveLength(1);
      expect(calls).toEqual(expect.arrayContaining([
        expect.stringContaining("hispark.hccg.gov.tw"),
        expect.stringContaining("data.moa.gov.tw"),
      ]));
      expect(calls).toHaveLength(2);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
