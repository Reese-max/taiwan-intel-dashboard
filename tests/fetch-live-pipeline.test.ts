import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// @ts-expect-error — JS ESM module without types
import { validateEventContract } from "../scripts/lib/event-contract.mjs";

type UnexpectedFetch = { url: string; status: number };

const ENV_KEYS = [
  "FETCH_LIVE_DATA_DIR",
  "SOURCES",
  "EXCLUSIVE",
  "CWA_API_KEY",
  "LLM_API_KEY",
  "NVIDIA_API_KEY",
  "LLM_BASE_URL",
  "LLM_MODEL",
  "LLM_MAX_RETRIES",
  "LLM_FALLBACK_API_KEY",
  "LLM_FALLBACK_BASE_URL",
  "SUMMARY_API_KEY",
  "SUMMARY_BASE_URL",
  "SUMMARY_MODEL",
  "SUMMARY_MAX_RETRIES",
  "INTL_ACCUM_CAP",
  "NEWS_NORMALIZE_MODE",
] as const;

const originalEnv = new Map<string, string | undefined>();
for (const key of ENV_KEYS) originalEnv.set(key, process.env[key]);

const tempDirs: string[] = [];

function taiwanToday() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}


function readJson(path: string) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function readJsonIfExists(path: string) {
  return existsSync(path) ? readJson(path) : null;
}

function setupEnv() {
  const dir = mkdtempSync(join(tmpdir(), "fetch-live-pipeline-"));
  tempDirs.push(dir);

  process.env.FETCH_LIVE_DATA_DIR = dir;
  process.env.SOURCES = "cwa";
  process.env.NEWS_NORMALIZE_MODE = "llm";
  process.env.EXCLUSIVE = "";
  process.env.CWA_API_KEY = "test-cwa-key";
  process.env.LLM_API_KEY = "test-llm-key";
  process.env.LLM_BASE_URL = "https://llm.invalid/v1";
  process.env.LLM_MODEL = "test-model";
  process.env.LLM_MAX_RETRIES = "0";
  process.env.LLM_FALLBACK_API_KEY = "";
  process.env.LLM_FALLBACK_BASE_URL = "";
  process.env.SUMMARY_API_KEY = "test-summary-key";
  process.env.SUMMARY_BASE_URL = "https://summary.invalid/v1";
  process.env.SUMMARY_MODEL = "test-summary-model";
  process.env.SUMMARY_MAX_RETRIES = "0";
  delete process.env.INTL_ACCUM_CAP;

  return dir;
}

function earthquakeFixture() {
  const day = taiwanToday();
  return {
    records: {
      Earthquake: [
        {
          EarthquakeNo: 20260707001,
          Web: "https://scweb.cwa.gov.tw/zh-tw/earthquake/details/20260707001",
          ReportContent: "07日09時12分臺東縣近海發生規模5.3有感地震。",
          EarthquakeInfo: {
            OriginTime: `${day}T09:12:00+08:00`,
            FocalDepth: 18.2,
            Epicenter: {
              Location: "臺東縣政府東方 35.0 公里",
              EpicenterLatitude: 22.76,
              EpicenterLongitude: 121.48,
            },
            EarthquakeMagnitude: { MagnitudeValue: 5.3 },
          },
        },
        {
          EarthquakeNo: 20260707002,
          Web: "https://scweb.cwa.gov.tw/zh-tw/earthquake/details/20260707002",
          ReportContent: "07日10時30分花蓮縣近海發生規模4.2有感地震。",
          EarthquakeInfo: {
            OriginTime: `${day}T10:30:00+08:00`,
            FocalDepth: 12.5,
            Epicenter: {
              Location: "花蓮縣政府南南東方 20.0 公里",
              EpicenterLatitude: 23.8,
              EpicenterLongitude: 121.72,
            },
            EarthquakeMagnitude: { MagnitudeValue: 4.2 },
          },
        },
      ],
    },
  };
}

function warningFixture() {
  const day = taiwanToday();
  return {
    records: {
      location: [
        {
          locationName: "臺北市",
          geocode: 63,
          hazardConditions: {
            hazards: [
              {
                info: { language: "zh-TW", phenomena: "大雨", significance: "特報" },
                validTime: { startTime: `${day} 11:00:00`, endTime: `${day} 18:00:00` },
              },
            ],
          },
        },
      ],
    },
  };
}

function mofaRssFixture(pubDate = new Date().toUTCString()) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>外交部領事事務局 旅遊警示</title>
    <item>
      <title><![CDATA[第四級：紅色儘速離境 - 加薩走廊 -]]></title>
      <link>https://www.boca.gov.tw/sp-trwa-content-1-red.html</link>
      <description><![CDATA[紅色警示測試摘要]]></description>
      <pubDate>${pubDate}</pubDate>
    </item>
    <item>
      <title><![CDATA[第三級：橙色避免前往 - 以色列 - Israel]]></title>
      <link>https://www.boca.gov.tw/sp-trwa-content-1-orange.html</link>
      <description><![CDATA[橙色警示測試摘要]]></description>
      <pubDate>${pubDate}</pubDate>
    </item>
    <item>
      <title><![CDATA[第二級：黃色注意 - 智利 - Chile]]></title>
      <link>https://www.boca.gov.tw/sp-trwa-content-1-yellow.html</link>
      <description><![CDATA[黃色警示測試摘要]]></description>
      <pubDate>${pubDate}</pubDate>
    </item>
  </channel>
</rss>`;
}

function futureIso(hours = 6) {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

function ncdrCapFixture({ expires = futureIso(), identifier = "ncdr-flood-test" } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
  <identifier>${identifier}</identifier>
  <sender>wra@example.gov.tw</sender>
  <sent>2026-07-06T23:23:47+08:00</sent>
  <status>Actual</status>
  <msgType>Alert</msgType>
  <scope>Public</scope>
  <info>
    <language>zh-TW</language>
    <category>Met</category>
    <event>淹水</event>
    <urgency>Immediate</urgency>
    <severity>Severe</severity>
    <certainty>Observed</certainty>
    <senderName>經濟部水利署</senderName>
    <headline>南投縣水里鄉淹水示警</headline>
    <description>南投縣水里鄉低窪地區已有淹水情形，請民眾注意安全。</description>
    <instruction>請避開低窪地區。</instruction>
    <web>https://alerts.ncdr.nat.gov.tw/example/flood</web>
    <effective>2026-07-06T23:23:47+08:00</effective>
    <expires>${expires}</expires>
    <area>
      <areaDesc>南投縣水里鄉</areaDesc>
      <geocode>
        <valueName>profile:CAP-TWP:county</valueName>
        <value>10008</value>
      </geocode>
    </area>
  </info>
</alert>`;
}

const ncdrCapHref = "https://alerts.ncdr.nat.gov.tw/Capstorage/test/flood.cap";

function ncdrAtomFixture() {
  return {
    entry: [
      {
        id: "flood",
        title: "淹水",
        updated: "2026-07-06T23:23:47+08:00",
        author: { name: "測試機關" },
        link: { "@rel": "alternate", "@href": ncdrCapHref },
        summary: { "@type": "html", "#text": "淹水-摘要" },
        category: { "@term": "淹水" },
        status: "Actual",
        msgType: "Alert",
      },
      {
        id: "water-outage",
        title: "停水",
        updated: "2026-07-06T23:20:00+08:00",
        link: { "@rel": "alternate", "@href": "https://alerts.ncdr.nat.gov.tw/Capstorage/test/water.cap" },
        category: { "@term": "停水" },
        status: "Actual",
        msgType: "Alert",
      },
      {
        id: "fire-cancel",
        title: "火災",
        updated: "2026-07-06T23:10:00+08:00",
        link: { "@rel": "alternate", "@href": "https://alerts.ncdr.nat.gov.tw/Capstorage/test/cancel.cap" },
        category: { "@term": "火災" },
        status: "Actual",
        msgType: "Cancel",
      },
    ],
  };
}

function recentRssDate(minutesAgo = 5) {
  return new Date(Date.now() - minutesAgo * 60 * 1000).toUTCString();
}

function twnewsGoogleNewsRssFixture() {
  const items = [
    {
      title: "高雄街頭持刀砍人 2人送醫",
      link: "https://example.test/twnews/kaohsiung-knife",
      description: "高雄街頭發生持刀砍人事件，警方到場處理，2人送醫。",
      source: "測試社會新聞",
      minutesAgo: 5,
    },
    {
      title: "假投資群組詐騙 車手落網",
      link: "https://example.test/twnews/fraud-runner",
      description: "警方破獲假投資群組詐騙案，逮捕提領車手。",
      source: "測試反詐新聞",
      minutesAgo: 6,
    },
    {
      title: "8旬失智翁走失 警協尋",
      link: "https://example.test/twnews/missing-elder",
      description: "8旬失智翁走失，警方發布協尋通知並呼籲民眾協助。",
      source: "測試協尋新聞",
      minutesAgo: 7,
    },
    {
      title: "人氣韓劇大結局分集劇情懶人包",
      link: "https://example.test/twnews/kdrama-noise",
      description: "人氣韓劇大結局整理，分集劇情懶人包一次看。",
      source: "測試娛樂新聞",
      minutesAgo: 8,
    },
    {
      title: "委內瑞拉強震2600死",
      link: "https://example.test/twnews/venezuela-quake",
      description: "委內瑞拉發生強震造成大量傷亡，與台灣無直接關聯。",
      source: "測試國際新聞",
      minutesAgo: 9,
    },
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Google News 測試 RSS</title>
    ${items
      .map(
        (item) => `<item>
      <title><![CDATA[${item.title}]]></title>
      <link>${item.link}</link>
      <description><![CDATA[${item.description}]]></description>
      <pubDate>${recentRssDate(item.minutesAgo)}</pubDate>
      <source url="https://publisher.example.test/">${item.source}</source>
    </item>`,
      )
      .join("\n")}
  </channel>
</rss>`;
}

function emptyRssFixture() {
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel></channel></rss>`;
}

function internationalRssFixture() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><item>
  <title>International test item</title>
  <link>https://example.com/international-test-item</link>
  <description>International test item for the supplemental-source fail-soft gate.</description>
  <pubDate>${new Date().toUTCString()}</pubDate>
</item></channel></rss>`;
}

function missingPersonFixture(gender: "男" | "女") {
  const token = gender === "男" ? "MISSINGMALE001" : "MISSINGFEMALE001";
  const name = gender === "男" ? "測試阿明" : "測試小美";
  return {
    E8_SJ_NM: name,
    E8_SJ_GENDER: gender,
    E8_SJ_BIRTH_YEAR: gender === "男" ? "19550101" : "19990505",
    E8_OC_DATE: "20260707",
    E8_SJ_HEIGHT: gender === "男" ? "168" : "160",
    E8_SJ_SHAPE: "中等",
    E8_SJ_SHIRT: "藍色上衣",
    E8_SJ_PANT: "黑色長褲",
    E8_SJ_SHOE: "白色運動鞋",
    E8_SJ_FEATURE: "測試特徵",
    E8_SJ_SCAR: "",
    E8_SJ_WEARING: "",
    E8_PIC_URL: `https://eze8.npa.gov.tw/E82OpendataWebE/ShowPhoto/${token}`,
  };
}


function isNewsRssFetch(url: string) {
  if (url.includes("news.google.com")) return true;
  if (url.includes("llm.invalid") || url.includes("summary.invalid")) return false;
  return /^https?:\/\//.test(url);
}

function makeMockFetch(
  options: {
    cwaOk?: boolean;
    cwaWarningsOk?: boolean;
    mofaOk?: boolean;
    ncdrOk?: boolean;
    twnewsOk?: boolean;
    missingOk?: boolean;
    internationalRssOk?: boolean;
  } = {},
) {
  const unexpected: UnexpectedFetch[] = [];
  const cwaOk = options.cwaOk ?? true;
  const cwaWarningsOk = options.cwaWarningsOk ?? true;
  const mofaOk = options.mofaOk ?? true;
  const ncdrOk = options.ncdrOk ?? true;
  const twnewsOk = options.twnewsOk ?? true;
  const missingOk = options.missingOk ?? true;
  const internationalRssOk = options.internationalRssOk ?? process.env.SOURCES?.includes("gdelt") === true;
  const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://eze8.npa.gov.tw/E82OpendataWebE/api/MissPerson/json/Male") {
      if (!missingOk) return new Response("missing male failure", { status: 500 });
      return Response.json([missingPersonFixture("男")]);
    }
    if (url === "https://eze8.npa.gov.tw/E82OpendataWebE/api/MissPerson/json/Female") {
      if (!missingOk) return new Response("missing female failure", { status: 500 });
      return Response.json([missingPersonFixture("女")]);
    }
    if (url.includes("/datastore/E-A0015-001")) {
      if (!cwaOk) return new Response("CWA earthquake failure", { status: 500 });
      return Response.json(earthquakeFixture());
    }
    if (url.includes("/datastore/W-C0033-001")) {
      if (!cwaWarningsOk) return new Response("CWA warning failure", { status: 500 });
      return Response.json(warningFixture());
    }
    if (url === "https://www.boca.gov.tw/sp-trwa-rss-1.xml") {
      if (!mofaOk) return new Response("MOFA RSS failure", { status: 500 });
      return new Response(mofaRssFixture(), { headers: { "content-type": "application/rss+xml" } });
    }
    if (url === "https://alerts.ncdr.nat.gov.tw/JSONAtomFeed.ashx") {
      if (!ncdrOk) return new Response("NCDR atom failure", { status: 500 });
      return Response.json(ncdrAtomFixture());
    }
    if (url === ncdrCapHref) {
      return new Response(ncdrCapFixture(), { headers: { "content-type": "application/xml" } });
    }
    if (url.startsWith("https://api.gdeltproject.org/api/v2/doc/doc")) {
      return new Response("GDELT rate limited", { status: 500 });
    }
    if (url.includes("llm.invalid") && process.env.SOURCES?.includes("gdelt")) {
      return Response.json({
        model: "test-model",
        choices: [{ message: { content: JSON.stringify([{
          idx: 0,
          title_zh: "國際測試事件",
          summary_zh: "補充來源失敗時 RSS 主線仍可正規化。",
          category: "地緣政治",
          riskLevel: "medium",
          region: "全球",
          lat: 0,
          lng: 0,
          entities: [],
          topic: "國際測試事件",
          twRelevance: 0,
          sentiment: "neutral",
          threatActors: [],
          relations: [],
        }]) } }],
      });
    }
    if (internationalRssOk && url === "https://feeds.bbci.co.uk/news/world/rss.xml") {
      return new Response(internationalRssFixture(), { headers: { "content-type": "application/rss+xml" } });
    }
    if (url.includes("news.google.com")) {
      if (!twnewsOk) return new Response("twnews GN RSS failure", { status: 500 });
      return new Response(twnewsGoogleNewsRssFixture(), { headers: { "content-type": "application/rss+xml" } });
    }
    if (isNewsRssFetch(url)) {
      if (!twnewsOk) return new Response("twnews direct RSS failure", { status: 500 });
      return new Response(emptyRssFixture(), { headers: { "content-type": "application/rss+xml" } });
    }
    unexpected.push({ url, status: 500 });
    return new Response("unexpected fetch blocked by test", { status: 500 });
  });
  vi.stubGlobal("fetch", mockFetch);
  return { mockFetch, unexpected };
}

async function importRun() {
  vi.resetModules();
  const mod = await import("../scripts/fetch-live.mjs");
  return mod.run as () => Promise<void>;
}

function makeCarryOverQuake() {
  const day = taiwanToday();
  return {
    id: "eq-carry-over",
    title: "臺東縣規模 5.1 地震",
    region: "臺東縣",
    lat: 22.8,
    lng: 121.4,
    timestamp: `${day}T08:00:00+08:00`,
    category: "災防",
    scope: "domestic",
    riskLevel: "high",
    summary: "預埋的上一輪 CWA 地震事件，用於驗證 last-good carry-over。",
    source: {
      name: "中央氣象署 顯著有感地震報告",
      type: "cwa",
      datasetId: "E-A0015-001",
      recordRef: "carry-over",
      url: "https://scweb.cwa.gov.tw/zh-tw/earthquake/details/carry-over",
      fetchedAt: `${day}T08:01:00+08:00`,
      query: "CWA opendata API E-A0015-001 (顯著有感地震報告)",
    },
  };
}

function makeCarryOverTwnews() {
  const now = new Date();
  return {
    id: "twnews-carry-over",
    title: "新北警方破獲詐騙機房",
    region: "新北市",
    lat: 25.0169826,
    lng: 121.4627868,
    timestamp: new Date(now.getTime() - 60 * 1000).toISOString(),
    category: "反詐",
    scope: "domestic",
    riskLevel: "medium",
    summary: "預埋的上一輪 twnews 事件，用於驗證 last-good carry-over。",
    source: {
      name: "測試社會新聞",
      type: "news-rss",
      datasetId: "tw-news",
      recordRef: "https://example.test/twnews/carry-over",
      url: "https://example.test/twnews/carry-over",
      fetchedAt: new Date(now.getTime() - 30 * 1000).toISOString(),
      query: "測試 twnews carry-over",
    },
  };
}


afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
  process.exitCode = undefined;
  for (const key of ENV_KEYS) {
    const value = originalEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  while (tempDirs.length) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("fetch-live pipeline integration (CWA)", () => {
  it("只使用已發布的合約有效事件產生 rollup、network 與摘要（Issue #80）", async () => {
    // 只固定 Date（計時器照常）：台北剛過午夜時，沿用事件的「現在減 60 秒」會落到昨天的 rollup。
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-17T12:00:00+08:00"));
    const dataDir = setupEnv();
    process.env.SOURCES = "cwa,mofa";
    process.env.LLM_API_KEY = "";
    process.env.NVIDIA_API_KEY = "";
    process.env.SUMMARY_API_KEY = "";
    const domesticGood = makeCarryOverTwnews();
    const domesticBad = {
      ...domesticGood,
      id: "domestic-invalid-summary",
      title: "臺北警方破獲另一詐騙機房",
      summary: "",
      source: { ...domesticGood.source, recordRef: "https://example.test/rejected-domestic" },
    };
    const internationalGood = {
      ...domesticGood,
      id: "international-valid",
      scope: "international",
      region: "全球",
      source: { ...domesticGood.source, datasetId: "international-rss", recordRef: "https://example.test/intl-valid" },
    };
    const internationalBad = {
      ...internationalGood,
      id: "international-invalid-summary",
      summary: "",
      source: { ...internationalGood.source, recordRef: "https://example.test/intl-rejected" },
    };
    writeFileSync(join(dataDir, "domestic.json"), JSON.stringify([domesticGood, domesticBad]));
    writeFileSync(join(dataDir, "international.json"), JSON.stringify([internationalGood, internationalBad]));
    makeMockFetch();
    const run = await importRun();

    await run();

    const domestic = readJson(join(dataDir, "domestic.json"));
    const international = readJson(join(dataDir, "international.json"));
    expect(domestic).toHaveLength(4); // 3 CWA + 1 valid carried news item.
    expect(international).toHaveLength(4); // 3 MOFA + 1 valid carried news item.
    expect(domestic.some((e: any) => e.id === domesticBad.id)).toBe(false);
    expect(international.some((e: any) => e.id === internationalBad.id)).toBe(false);
    const rollup = readJson(join(dataDir, "daily-rollup.json"));
    expect.soft(rollup.days[taiwanToday()].byScope).toEqual({ domestic: domestic.length, international: international.length });
    const network = readJson(join(dataDir, "network.json"));
    expect.soft(network.domestic.stats.events).toBe(1);
    expect.soft(network.international.stats.events).toBe(1);
    expect.soft(JSON.stringify(network)).not.toContain(domesticBad.id);
    expect.soft(JSON.stringify(network)).not.toContain(internationalBad.id);
    const summary = readJson(join(dataDir, "summary.json"));
    expect.soft(summary.domestic).toContain(`共 ${domestic.length} 起`);
    expect.soft(summary.international).toContain(`共 ${international.length} 起`);
  }, 20_000);

  it("國際事件寫檔前也套用 applyTemporal（判決/歷史標記不再只限國內）", async () => {
    const dataDir = setupEnv();
    process.env.SOURCES = "cwa,mofa";
    process.env.LLM_API_KEY = "";
    process.env.NVIDIA_API_KEY = "";
    process.env.SUMMARY_API_KEY = "";
    const intlJudicial = {
      ...makeCarryOverTwnews(),
      id: "intl-judicial",
      title: "跨國詐騙案主嫌判決定讞",
      scope: "international",
      region: "全球",
      timestamp: new Date().toISOString(),
      source: {
        ...makeCarryOverTwnews().source,
        datasetId: "international-rss",
        recordRef: "https://example.test/intl-judicial",
      },
    };
    writeFileSync(join(dataDir, "international.json"), JSON.stringify([intlJudicial]));
    makeMockFetch();
    const run = await importRun();

    await run();

    const international = readJson(join(dataDir, "international.json"));
    expect(international.find((e: any) => e.id === "intl-judicial")?.temporal).toBe("judicial");
  }, 20_000);

  it(
    "writes domestic/provenance/daily-rollup for the happy CWA skeleton",
    async () => {
      const dataDir = setupEnv();
      const { unexpected } = makeMockFetch();
      const run = await importRun();

      await run();

      const domesticPath = join(dataDir, "domestic.json");
      expect(existsSync(domesticPath)).toBe(true);
      const domestic = readJson(domesticPath);
      const contract = validateEventContract(domestic);
      expect(contract.invalid).toEqual([]);
      expect(contract.valid).toHaveLength(domestic.length);
      const quakeEvents = domestic.filter((event: any) => event.source?.datasetId === "E-A0015-001");
      expect(quakeEvents).toHaveLength(2);
      expect(quakeEvents.some((event: any) => event.title.includes("地震"))).toBe(true);

      const provenance = readJson(join(dataDir, "provenance.json"));
      expect(provenance.pipeline.cwa.ok).toBe(true);
      expect(provenance.pipeline.cwaWarnings.ok).toBe(true);
      for (const key of ["police", "twnews", "international", "mofa", "ncdr"]) {
        expect(provenance.pipeline[key].skipped).toBe(true);
      }

      const rollup = readJson(join(dataDir, "daily-rollup.json"));
      const today = taiwanToday();
      expect(rollup.days[today].byScope.domestic).toBeGreaterThanOrEqual(quakeEvents.length);
      expect(unexpected.every((entry) => entry.status === 500)).toBe(true);
    },
    60_000,
  );

  it(
    "carries over the previous CWA earthquake snapshot when CWA fetch fails",
    async () => {
      const dataDir = setupEnv();
      const carryOver = makeCarryOverQuake();
      writeFileSync(join(dataDir, "domestic.json"), JSON.stringify([carryOver], null, 2), "utf8");
      const { unexpected } = makeMockFetch({ cwaOk: false, cwaWarningsOk: false });
      const run = await importRun();

      await run();

      const provenance = readJson(join(dataDir, "provenance.json"));
      expect(provenance.pipeline.cwa.ok).toBe(false);
      expect(provenance.pipeline.cwaWarnings.ok).toBe(false);
      const domestic = readJson(join(dataDir, "domestic.json"));
      expect(domestic.some((event: any) => event.id === carryOver.id)).toBe(true);
      expect(domestic.find((event: any) => event.id === carryOver.id)?.source.datasetId).toBe("E-A0015-001");
      expect(validateEventContract(domestic).invalid).toEqual([]);
      expect(unexpected.every((entry) => entry.status === 500)).toBe(true);
    },
    60_000,
  );

  it(
    "drops provenance rows for retired sources that have no direct adapter",
    async () => {
      const dataDir = setupEnv();
      writeFileSync(
        join(dataDir, "provenance.json"),
        JSON.stringify({
          generatedAt: "2026-08-01T00:00:00.000Z",
          sources: [{
            name: "立法院 議案進度",
            datasetId: "ly-bills",
            fetchedAt: "2026-08-01T00:00:00.000Z",
            lastSuccessAt: "2026-08-01T00:00:00.000Z",
          }],
        }),
        "utf8",
      );
      makeMockFetch();
      const run = await importRun();

      await run();

      const provenance = readJson(join(dataDir, "provenance.json"));
      expect(provenance.sources.some((source: any) => source.datasetId === "ly-bills")).toBe(false);
    },
    60_000,
  );

  it(
    "fails soft when every fetch returns 500 and no previous snapshot exists",
    async () => {
      const dataDir = setupEnv();
      const { unexpected } = makeMockFetch({ cwaOk: false, cwaWarningsOk: false });
      const run = await importRun();

      await expect(run()).resolves.toBeUndefined();

      const provenance = readJson(join(dataDir, "provenance.json"));
      expect(provenance.pipeline.cwa.ok).toBe(false);
      expect(provenance.pipeline.cwaWarnings.ok).toBe(false);
      const domestic = readJsonIfExists(join(dataDir, "domestic.json"));
      expect(domestic === null || (Array.isArray(domestic) && domestic.length === 0)).toBe(true);
      expect(unexpected.every((entry) => entry.status === 500)).toBe(true);
    },
    60_000,
  );
});

describe("fetch-live bounded carry-over provenance", () => {
  it("records international evidence and preserves the old file across fetch failures", async () => {
    const dataDir = setupEnv();
    process.env.SOURCES = "rss,cwa";
    process.env.EXCLUSIVE = "1";
    process.env.LLM_API_KEY = "";
    process.env.NVIDIA_API_KEY = "";
    process.env.SUMMARY_API_KEY = "";
    const lastSuccessAt = new Date(Date.now() - 3_600_000).toISOString();
    const old = makeCarryOverTwnews();
    const events = [0, 1].map((i) => ({
      ...old, id: `intl-carry-${i}`, scope: "international",
      source: { ...old.source, datasetId: "international-news", fetchedAt: i === 0 ? lastSuccessAt : new Date(Date.now() - 7_200_000).toISOString() },
    }));
    const original = JSON.stringify(events, null, 2);
    writeFileSync(join(dataDir, "international.json"), original);
    vi.doMock("../scripts/lib/fetch-rss.mjs", async (importOriginal) => ({
      ...await importOriginal<typeof import("../scripts/lib/fetch-rss.mjs")>(),
      fetchRssItems: async () => { throw new Error("international RSS offline"); },
    }));
    const { unexpected } = makeMockFetch();
    try {
      const run = await importRun();
      for (let attempt = 0; attempt < 2; attempt++) {
        await run();
        const provenance = readJson(join(dataDir, "provenance.json"));
        expect(provenance.pipeline.international).toMatchObject({
          ok: false, error: "international RSS offline", carryOver: { count: 2, lastSuccessAt },
        });
        expect(provenance.pipeline.cwa.ok).toBe(true);
        expect(readFileSync(join(dataDir, "international.json"), "utf8")).toBe(original);
      }
      expect(unexpected).toEqual([]);
    } finally {
      vi.doUnmock("../scripts/lib/fetch-rss.mjs");
    }
  }, 60_000);

  it("preserves lastSuccessAt and stale for all four sources across repeated failures", async () => {
    const dataDir = setupEnv();
    process.env.SOURCES = "cwa,police,missing";
    process.env.EXCLUSIVE = "1";
    process.env.LLM_API_KEY = "";
    process.env.NVIDIA_API_KEY = "";
    process.env.SUMMARY_API_KEY = "";
    const lastSuccessAt = new Date(Date.now() - 3_600_000).toISOString();
    const definitions = [
      ["police", "13166"], ["missing", "14420"],
      ["cwa", "E-A0015-001"], ["cwaWarnings", "W-C0033-001"],
    ];
    const events = definitions.map(([name, datasetId]) => ({
      ...makeCarryOverQuake(), id: `carry-${name}`,
      source: { ...makeCarryOverQuake().source, datasetId, fetchedAt: lastSuccessAt },
    }));
    writeFileSync(join(dataDir, "domestic.json"), JSON.stringify(events));
    writeFileSync(join(dataDir, "provenance.json"), JSON.stringify({
      sources: definitions.map(([, datasetId]) => ({ datasetId, lastSuccessAt, fetchedAt: lastSuccessAt })),
    }));
    vi.doMock("../scripts/lib/fetch-police.mjs", async (importOriginal) => ({
      ...await importOriginal<typeof import("../scripts/lib/fetch-police.mjs")>(),
      fetchPolice: async () => { throw new Error("Traceback: zipfile.BadZipFile: File is not a zip file"); },
    }));
    makeMockFetch({ cwaOk: false, cwaWarningsOk: false, missingOk: false });
    try {
      const run = await importRun();
      for (let attempt = 0; attempt < 2; attempt++) {
        await run();
        const provenance = readJson(join(dataDir, "provenance.json"));
        const domestic = readJson(join(dataDir, "domestic.json"));
        for (const [name, datasetId] of definitions) {
          expect(provenance.pipeline[name]).toMatchObject({ ok: false, carryOver: { count: 1, lastSuccessAt } });
          expect(provenance.sources.find((source: any) => source.datasetId === datasetId)).toMatchObject({ stale: true, lastSuccessAt, fetchedAt: lastSuccessAt, count: 1 });
          expect(domestic.find((event: any) => event.source?.datasetId === datasetId)?.source.fetchedAt).toBe(lastSuccessAt);
        }
      }
    } finally {
      vi.doUnmock("../scripts/lib/fetch-police.mjs");
    }
  }, 60_000);

  it("exclusive refresh drops stale events from descheduled reference sources", async () => {
    const dataDir = setupEnv();
    process.env.SOURCES = "cwa";
    process.env.EXCLUSIVE = "1";
    const quake = makeCarryOverQuake();
    const parkingEvent = {
      ...quake,
      id: "parking-hsinchu-old",
      category: "交通",
      source: {
        ...quake.source,
        name: "新竹市 路邊停車格位",
        type: "gov-open-data",
        datasetId: "129136",
      },
    };
    writeFileSync(join(dataDir, "domestic.json"), JSON.stringify([quake, parkingEvent]));
    const { unexpected } = makeMockFetch();
    const run = await importRun();

    await run();

    const domestic = readJson(join(dataDir, "domestic.json"));
    // 已停排的參考資料集在 exclusive 重建後不再沿用舊事件
    expect(domestic.some((event: any) => event.source?.datasetId === "129136")).toBe(false);
    expect(domestic.some((event: any) => event.source?.datasetId === "E-A0015-001")).toBe(true);
    const provenance = readJson(join(dataDir, "provenance.json"));
    expect(provenance.pipeline.parkingHsinchu.skipped).toBe(true);
    expect(unexpected.every((entry) => entry.status === 500)).toBe(true);
  }, 60_000);

  it("exclusive refresh drops events and provenance rows of geo-blocked sources", async () => {
    const dataDir = setupEnv();
    process.env.SOURCES = "cwa";
    process.env.EXCLUSIVE = "1";
    const quake = makeCarryOverQuake();
    const lastSuccessAt = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
    const blockedIds = ["taipower-supply-demand", "wra-reservoir-levels", "wra-river-levels"];
    const blockedNames: Record<string, string> = {
      "taipower-supply-demand": "台灣電力公司 今日系統供需狀況",
      "wra-reservoir-levels": "經濟部水利署 水庫水情一覽表",
      "wra-river-levels": "經濟部水利署 即時河川水位",
    };
    const blocked = blockedIds.map((datasetId) => ({
      ...quake,
      id: `blocked-${datasetId}`,
      source: { ...quake.source, name: blockedNames[datasetId], type: "gov-open-data", datasetId },
    }));
    writeFileSync(join(dataDir, "domestic.json"), JSON.stringify([quake, ...blocked]));
    writeFileSync(join(dataDir, "provenance.json"), JSON.stringify({
      sources: blockedIds.map((datasetId) => ({ datasetId, name: blockedNames[datasetId], lastSuccessAt, fetchedAt: lastSuccessAt, configured: true })),
    }));
    const { unexpected } = makeMockFetch();
    const run = await importRun();

    await run();

    const domestic = readJson(join(dataDir, "domestic.json"));
    // 擋境外 IP 的三個來源已停排下架，exclusive 重建後不再沿用舊事件
    for (const datasetId of blockedIds) {
      expect(domestic.some((event: any) => event.source?.datasetId === datasetId)).toBe(false);
    }
    expect(domestic.some((event: any) => event.source?.datasetId === "E-A0015-001")).toBe(true);
    const provenance = readJson(join(dataDir, "provenance.json"));
    // 已下架：exclusive 重建後來源列一併移除，來源面板不會顯示成「尚未設定」
    for (const datasetId of blockedIds) {
      expect(provenance.sources.some((source: any) => source.datasetId === datasetId)).toBe(false);
    }
    for (const key of ["taipower", "wra", "wraRiver"]) {
      expect(provenance.pipeline[key]).toMatchObject({ skipped: true, configured: false });
    }
    expect(unexpected.every((entry) => entry.status === 500)).toBe(true);
  }, 60_000);
});

describe("fetch-live pipeline integration (missing)", () => {
  it("writes missing-person events when missing is selected without police", async () => {
    const dataDir = setupEnv();
    process.env.SOURCES = "missing";
    process.env.EXCLUSIVE = "1";
    process.env.LLM_API_KEY = "";
    process.env.NVIDIA_API_KEY = "";
    process.env.SUMMARY_API_KEY = "";
    const { unexpected } = makeMockFetch();
    const run = await importRun();

    await run();

    const domestic = readJson(join(dataDir, "domestic.json"));
    expect(domestic.filter((event: any) => event.source?.datasetId === "14420")).toHaveLength(2);
    const provenance = readJson(join(dataDir, "provenance.json"));
    expect(provenance.pipeline.police).toEqual({ skipped: true });
    expect(provenance.pipeline.missing).toMatchObject({ ok: true, count: 2 });
    expect(unexpected).toEqual([]);
  }, 20000);
});

describe("fetch-live pipeline integration (MOFA + NCDR)", () => {
  it(
    "writes MOFA travel warnings and NCDR CAP alerts without touching the real network",
    async () => {
      const dataDir = setupEnv();
      process.env.SOURCES = "cwa,mofa,ncdr";
      const { unexpected } = makeMockFetch();
      const run = await importRun();

      await expect(run()).resolves.toBeUndefined();

      const provenance = readJson(join(dataDir, "provenance.json"));
      expect(provenance.pipeline.mofa).toMatchObject({ ok: true, count: 3 });
      expect(provenance.pipeline.ncdr).toMatchObject({
        ok: true,
        raw: 3,
        whitelisted: 2,
        kept: 1,
        skippedCancel: 1,
        failedDetail: 0,
      });
      expect(provenance.pipeline.ncdr.excludedCategory).toMatchObject({ 停水: 1 });
      const ncdrSource = provenance.sources.find((source: any) => source.datasetId === "ncdr-cap-alert");
      expect(ncdrSource).toMatchObject({
        count: 1,
        lastSuccessAt: expect.any(String),
        lastAttemptAt: expect.any(String),
      });
      expect(ncdrSource.stale).toBeUndefined();
      const mofaSource = provenance.sources.find((source: any) => source.datasetId === "mofa-travel-warning");
      expect(mofaSource).toMatchObject({
        count: 3,
        lastSuccessAt: expect.any(String),
      });
      expect(mofaSource.stale).toBeUndefined();

      const domestic = readJson(join(dataDir, "domestic.json"));
      const domesticContract = validateEventContract(domestic);
      expect(domesticContract.invalid).toEqual([]);
      expect(domesticContract.valid).toHaveLength(domestic.length);
      const ncdrEvent = domestic.find((event: any) => event.id === "ncdr-ncdr-flood-test");
      expect(ncdrEvent).toMatchObject({
        id: expect.stringMatching(/^ncdr-/),
        title: "南投縣水里鄉淹水示警",
        category: "災防",
        scope: "domestic",
        riskLevel: "high",
        region: "南投縣",
        source: {
          datasetId: "ncdr-cap-alert",
          recordRef: "ncdr-flood-test",
        },
      });

      const international = readJson(join(dataDir, "international.json"));
      const internationalContract = validateEventContract(international);
      expect(internationalContract.invalid).toEqual([]);
      expect(internationalContract.valid).toHaveLength(international.length);
      const mofaEvents = international.filter((event: any) => event.source?.datasetId === "mofa-travel-warning");
      expect(mofaEvents).toHaveLength(3);
      expect(mofaEvents.every((event: any) => event.scope === "international")).toBe(true);
      expect(mofaEvents.find((event: any) => event.region === "加薩走廊")?.riskLevel).toBe("critical");
      expect(mofaEvents.find((event: any) => event.region === "以色列")?.riskLevel).toBe("high");
      expect(mofaEvents.find((event: any) => event.region === "智利")?.riskLevel).toBe("medium");
      const coverage = readJson(join(dataDir, "coverage.json"));
      expect(coverage.rows).toContainEqual(expect.objectContaining({
        scope: "domestic",
        category: "災防",
        officialEvents: expect.any(Number),
      }));
      expect(coverage.rows).toContainEqual(expect.objectContaining({
        scope: "international",
        category: "地緣政治",
        officialEvents: 3,
      }));
      expect(unexpected.every((entry) => entry.status === 500)).toBe(true);
    },
    60_000,
  );

  it(
    "fails soft when NCDR atom fetch returns 500 while CWA still succeeds",
    async () => {
      const dataDir = setupEnv();
      process.env.SOURCES = "cwa,ncdr";
      const { unexpected } = makeMockFetch({ ncdrOk: false });
      const run = await importRun();

      await expect(run()).resolves.toBeUndefined();

      const provenance = readJson(join(dataDir, "provenance.json"));
      expect(provenance.pipeline.ncdr.ok).toBe(false);
      expect(provenance.pipeline.ncdr.error).toContain("HTTP 500");
      expect(provenance.pipeline.cwa.ok).toBe(true);
      expect(provenance.pipeline.cwaWarnings.ok).toBe(true);
      const domestic = readJson(join(dataDir, "domestic.json"));
      expect(domestic.some((event: any) => event.source?.datasetId === "E-A0015-001")).toBe(true);
      expect(domestic.some((event: any) => event.source?.datasetId === "ncdr-cap-alert")).toBe(false);
      expect(validateEventContract(domestic).invalid).toEqual([]);
      expect(unexpected.every((entry) => entry.status === 500)).toBe(true);
    },
    60_000,
  );
});

describe("fetch-live pipeline integration (twnews)", () => {
  it(
    "runs the twnews bulk path with relevance gates, categorization, risk, provenance, and LLM fail-soft",
    async () => {
      const dataDir = setupEnv();
      process.env.SOURCES = "twnews";
      const { unexpected } = makeMockFetch();
      const run = await importRun();

      await expect(run()).resolves.toBeUndefined();

      const domestic = readJson(join(dataDir, "domestic.json"));
      const contract = validateEventContract(domestic);
      expect(contract.invalid).toEqual([]);
      expect(contract.valid).toHaveLength(domestic.length);

      const knifeEvent = domestic.find((event: any) => event.title.includes("高雄街頭持刀砍人 2人送醫"));
      const fraudEvent = domestic.find((event: any) => event.title.includes("假投資群組詐騙 車手落網"));
      const missingEvent = domestic.find((event: any) => event.title.includes("8旬失智翁走失 警協尋"));
      expect(knifeEvent?.riskLevel).toBe("high");
      expect(fraudEvent?.category).toBe("反詐");
      expect(missingEvent?.category).toBe("協尋");
      expect(domestic.some((event: any) => event.title.includes("人氣韓劇大結局分集劇情懶人包"))).toBe(false);
      expect(domestic.some((event: any) => event.title.includes("委內瑞拉強震2600死"))).toBe(false);

      const provenance = readJson(join(dataDir, "provenance.json"));
      expect(provenance.pipeline.twnews.ok).toBe(true);
      expect(provenance.pipeline.twnews.normalizeFailed).toBe(true);
      expect(provenance.pipeline.twnews.gnHealth.gnFeeds).toBeGreaterThan(0);
      expect(provenance.pipeline.twnews.sourceContribution.length).toBeGreaterThan(0);
      expect(provenance.pipeline.twnews.bulk).toBeGreaterThanOrEqual(3);
      expect(provenance.pipeline.twnews.enriched).toBe(0);
      expect(provenance.pipeline.twnews.relevanceAudit.accepted).toBeGreaterThanOrEqual(3);
      expect(provenance.pipeline.twnews.relevanceAudit.rejected).toBeGreaterThanOrEqual(2);
      // news-relevance-audit.json 已停止寫出（無消費端）；抽樣內容由 news-bulk 單元測試涵蓋
      expect(existsSync(join(dataDir, "news-relevance-audit.json"))).toBe(false);
      expect(unexpected.some((entry) => entry.url.includes("llm.invalid"))).toBe(true);
      expect(unexpected.every((entry) => entry.status === 500)).toBe(true);
    },
    60_000,
  );

  it(
    "carries over the previous twnews snapshot when every news feed fails",
    async () => {
      const dataDir = setupEnv();
      process.env.SOURCES = "twnews";
      const carryOver = makeCarryOverTwnews();
      writeFileSync(join(dataDir, "domestic.json"), JSON.stringify([carryOver], null, 2), "utf8");
      const { unexpected } = makeMockFetch({ twnewsOk: false });
      const run = await importRun();

      await expect(run()).resolves.toBeUndefined();

      const provenance = readJson(join(dataDir, "provenance.json"));
      expect(provenance.pipeline.twnews.ok).toBe(false);
      const domestic = readJson(join(dataDir, "domestic.json"));
      expect(domestic.some((event: any) => event.id === carryOver.id)).toBe(true);
      expect(domestic.find((event: any) => event.id === carryOver.id)?.source.datasetId).toBe("tw-news");
      expect(validateEventContract(domestic).invalid).toEqual([]);
      expect(unexpected.every((entry) => entry.status === 500)).toBe(true);
    },
    60_000,
  );
});


describe("fetch-live pipeline — international 全滅語義（靜默全敗家族修正）", () => {
  it(
    "國際 RSS 全數失敗 → pipeline.international.ok=false、run 不 throw",
    async () => {
      const dataDir = setupEnv();
      process.env.SOURCES = "rss";
      const prevTier = process.env.INTERNATIONAL_FEED_TIER;
      process.env.INTERNATIONAL_FEED_TIER = "core";
      try {
        makeMockFetch({ cwaOk: false, cwaWarningsOk: false });
        const run = await importRun();
        await expect(run()).resolves.toBeUndefined();
        const provenance = readJson(join(dataDir, "provenance.json"));
        expect(provenance.pipeline.international.ok).toBe(false);
        expect(String(provenance.pipeline.international.error || "")).toContain("全數失敗");
      } finally {
        if (prevTier === undefined) delete process.env.INTERNATIONAL_FEED_TIER;
        else process.env.INTERNATIONAL_FEED_TIER = prevTier;
      }
    },
    90_000,
  );

  it(
    "GDELT 補充來源失敗只告警，RSS 主線仍完成",
    async () => {
      const dataDir = setupEnv();
      process.env.SOURCES = "rss,gdelt";
      const prevTier = process.env.INTERNATIONAL_FEED_TIER;
      process.env.INTERNATIONAL_FEED_TIER = "core";
      try {
        makeMockFetch({ cwaOk: false, cwaWarningsOk: false });
        const run = await importRun();
        await expect(run()).resolves.toBeUndefined();
        const provenance = readJson(join(dataDir, "provenance.json"));
        expect(provenance.pipeline.gdelt.ok).toBe(false);
        expect(provenance.pipeline.international.ok).toBe(true);
        expect(provenance.pipeline.international.rawCount).toBeGreaterThan(0);
      } finally {
        if (prevTier === undefined) delete process.env.INTERNATIONAL_FEED_TIER;
        else process.env.INTERNATIONAL_FEED_TIER = prevTier;
      }
    },
    90_000,
  );

  it(
    "LLM 不可用時仍以輕量路徑更新國際新聞，並使用國際資料識別與 3000 筆累積上限",
    async () => {
      const dataDir = setupEnv();
      process.env.SOURCES = "rss";
      const prevTier = process.env.INTERNATIONAL_FEED_TIER;
      process.env.INTERNATIONAL_FEED_TIER = "core";
      try {
        const { unexpected } = makeMockFetch({ internationalRssOk: true });
        const run = await importRun();
        await expect(run()).resolves.toBeUndefined();

        const provenance = readJson(join(dataDir, "provenance.json"));
        expect(provenance.pipeline.international).toMatchObject({
          ok: true,
          normalizeFailed: true,
          count: 1,
          enriched: 0,
          bulk: 1,
          enrichInputCount: 1,
          accumCap: 3000,
        });
        const international = readJson(join(dataDir, "international.json"));
        expect(validateEventContract(international).invalid).toEqual([]);
        expect(international).toHaveLength(1);
        expect(international[0]).toMatchObject({
          scope: "international",
          category: "地緣政治",
          riskLevel: "low",
          source: {
            datasetId: "international-news",
            normalizationMethod: "bulk",
          },
        });
        const bbcSource = provenance.sources.find((source: any) => source.name === "國際新聞：BBC World");
        expect(bbcSource).toMatchObject({ datasetId: "international-news" });
        expect(bbcSource.query).toContain("輕量收錄");
        expect(provenance.note).toContain("未精修長尾");
        expect(unexpected.some((entry) => entry.url.includes("llm.invalid"))).toBe(true);
      } finally {
        if (prevTier === undefined) delete process.env.INTERNATIONAL_FEED_TIER;
        else process.env.INTERNATIONAL_FEED_TIER = prevTier;
      }
    },
    90_000,
  );
});
