// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Window } from "happy-dom";
import type { IntelEvent } from "../src/types/event";
import type { CohortManifest } from "../src/data/manifest";
import type { NetworkIndex } from "../src/data/network";

const h = vi.hoisted(() => ({
  events: [] as IntelEvent[], net: null as NetworkIndex | null, manifest: null as CohortManifest | null,
  summary: null as Record<string, unknown> | null,
  failInternational: false, renders: [] as { events: IntelEvent[]; scope: string; closePopup?: boolean }[],
  firstPaint: false, eventsGate: null as Promise<void> | null,
  headFirstPaint: false, failDomestic: null as Error | null,
}));
const removeListeners: (() => void)[] = [];
vi.mock("../src/components/MapView", () => ({
  isMapDisplayable: (e: IntelEvent) => e.lat != null && e.lng != null,
  MapView: class {
    async render(events: IntelEvent[], scope: string, options?: { closePopup?: boolean }) {
      h.renders.push({ events, scope, ...(options?.closePopup === undefined ? {} : { closePopup: options.closePopup }) });
    }
    async closePopup() {} async resize() {} async reveal() {} async locateEvent() { return true; }
  },
}));
vi.mock("../src/data/loader", async (original) => ({
  ...await original<typeof import("../src/data/loader")>(),
  loadEvents: vi.fn(async (scope: string) => {
    await h.eventsGate;
    if (scope === "international" && h.failInternational) throw Error("測試國際載入失敗");
    if (scope === "domestic" && h.failDomestic) throw h.failDomestic;
    return scope === "domestic" ? h.events : [];
  }),
  loadFirstPaintHeadEvents: async () => h.headFirstPaint ? { events: h.events.slice(0, 1), manifest: h.manifest } : null,
  loadFirstPaintMapEvents: async () => h.firstPaint ? { events: h.events, manifest: h.manifest } : null,
}));
vi.mock("../src/data/network", async (original) => ({
  ...await original<typeof import("../src/data/network")>(), loadNetwork: async () => h.net,
}));
vi.mock("../src/data/manifest", async (original) => ({
  ...await original<typeof import("../src/data/manifest")>(),
  loadManifest: async () => h.manifest, createManifestLoader: () => async () => h.manifest,
}));

async function snapshot(version: string, generatedAt: string) {
  const { NetworkIndex } = await import("../src/data/network");
  h.events = [{ id: version, title: `${version}事件`, summary: "測試資料", scope: "domestic", category: "治安", region: "臺北市",
    lat: 25.03, lng: 121.56, riskLevel: "high", timestamp: new Date().toISOString(),
    source: { name: "測試來源", type: "news-rss", fetchedAt: new Date().toISOString() } }];
  h.events.push({ ...h.events[0], id: version + "2" });
  h.net = new NetworkIndex({ nodes: [], edges: [{ a: version, b: version + "2", type: "same-entity", weight: 0.8, why: "測試關聯" }], stats: {}, clusters: [{ id: "c0", size: 2, members: [version, version + "2"], representativeTitle: `${version}情報群` }] }, { generatedAt, snapshotId: version });
  h.manifest = { manifestVersion: 1, snapshotId: version, generatedAt, rulesVersion: "測試版", files: {}, scopes: {
    domestic: { events: "domestic.json", network: "network.json", map: "domestic.map.json" },
    international: { events: "international.json", network: "network.json", map: "international.map.json" },
  } };
}
beforeEach(async () => {
  vi.resetModules(); vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  for (const target of [window, document]) {
    const add = target.addEventListener.bind(target);
    vi.spyOn(target, "addEventListener").mockImplementation((type, listener, options) => {
      add(type, listener, options);
      removeListeners.push(() => target.removeEventListener(type, listener, options));
    });
  }
  vi.spyOn(window, "localStorage", "get").mockReturnValue(new Window().localStorage as Storage);
  document.body.innerHTML = '<div id="app"></div>'; window.location.hash = ""; window.localStorage.clear();
  h.failInternational = false; h.renders = []; h.firstPaint = false; h.eventsGate = null; h.headFirstPaint = false; h.failDomestic = null;
  await snapshot("甲", "2026-11-04T00:00:00Z");
  h.summary = { domestic: "國內摘要", international: "國際摘要", generatedAt: "2026-11-04T00:00:00Z", clusterSummaries: { c0: "甲事件的舊群摘要" }, clusterVersions: { c0: JSON.stringify(["甲", "甲2"]) } };
  vi.stubGlobal("fetch", vi.fn(async (url: unknown) => String(url).includes("summary.json") && h.summary
    ? new Response(JSON.stringify(h.summary)) : new Response("不可用", { status: 404 })));
});
afterEach(() => { removeListeners.splice(0).forEach((remove) => remove()); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ""; });

describe("主程式整合回歸", () => {
  it("完整快照逾時但首屏已繪出：保留首屏內容並提示重試，不整頁換成錯誤卡", async () => {
    let release!: () => void;
    h.headFirstPaint = true;
    h.eventsGate = new Promise<void>((resolve) => { release = resolve; });
    h.failDomestic = new DOMException("signal timed out", "TimeoutError");
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("甲事件"));
    release();
    await vi.waitFor(() => expect(document.querySelector("#eventlist .load-partial")).not.toBeNull());
    expect(document.querySelector("#eventlist")?.textContent).toContain("甲事件");
    expect(document.querySelector("#count")?.textContent).toContain("完整資料載入失敗");
    expect(document.querySelector("#eventlist .load-partial")?.textContent).toContain("連線逾時");
    h.failDomestic = null;
    document.querySelector<HTMLButtonElement>("#retry-load")!.click();
    await vi.waitFor(() => expect(document.querySelector("#eventlist .load-partial")).toBeNull());
    expect(document.querySelector("#eventlist")?.textContent).toContain("甲事件");
  });
  it("首屏保留模式切去國際再切回：地圖與側欄不殘留國際內容", async () => {
    let release!: () => void;
    h.headFirstPaint = true;
    h.eventsGate = new Promise<void>((resolve) => { release = resolve; });
    h.failDomestic = new DOMException("signal timed out", "TimeoutError");
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("甲事件"));
    release();
    await vi.waitFor(() => expect(document.querySelector("#eventlist .load-partial")).not.toBeNull());
    document.querySelector<HTMLButtonElement>('[data-scope="international"]')!.click();
    await vi.waitFor(() => expect(h.renders.at(-1)?.scope).toBe("international"));
    document.querySelector<HTMLButtonElement>('[data-scope="domestic"]')!.click();
    await vi.waitFor(() => expect(document.querySelector("#eventlist .load-partial")).not.toBeNull());
    expect(h.renders.at(-1)?.scope).toBe("domestic");
    expect(h.renders.at(-1)?.events.map((e) => e.id)).toEqual(["甲"]);
    for (const id of ["topclusters", "aibrief", "triageinbox"]) {
      expect(document.getElementById(id)?.textContent).toContain("完整資料載入後顯示");
    }
  });
  it("U1：封鎖 storage getter 後仍初始化、顯示資料且可關閉使用提示", async () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new DOMException("拒絕儲存", "SecurityError"); });
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("甲事件"));
    const tip = document.querySelector<HTMLElement>("#usage-tip")!;
    expect(tip.hidden).toBe(false); document.querySelector<HTMLButtonElement>("#close-tip")!.click(); expect(tip.hidden).toBe(true);
    document.querySelector<HTMLButtonElement>("#compact-layout-toggle")!.click();
    expect(document.body.classList.contains("layout-compact")).toBe(true);
    expect(document.querySelector("#triageinbox .triage-storage-warning")?.textContent).toContain("儲存受限");
  });
  it("R5：getter 可讀但 setItem 從啟動就失敗時，首屏顯示儲存受限", async () => {
    const storage = new Window().localStorage as Storage;
    vi.spyOn(storage, "setItem").mockImplementation(() => { throw new DOMException("儲存額度不足", "QuotaExceededError"); });
    vi.spyOn(window, "localStorage", "get").mockReturnValue(storage);
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("甲事件"));
    expect(document.querySelector("#triageinbox .triage-storage-warning")?.textContent).toContain("儲存受限");
  });
  it("R6：國際失敗後離線切回國內，保留已成功的 provenance 快取", async () => {
    const provenance = { generatedAt: new Date().toISOString(), sources: [
      { name: "官方測試", scope: "domestic", type: "gov-open-data", fetchedAt: new Date().toISOString() },
    ] };
    let offline = false;
    const fetch = vi.fn(async (url: unknown) => {
      if (offline) throw Error("offline");
      return new Response(JSON.stringify(String(url).includes("summary.json") ? h.summary : provenance));
    });
    vi.stubGlobal("fetch", fetch);
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#kpistrip")?.textContent).toContain("100%"));
    const requests = fetch.mock.calls.filter(([url]) => String(url).includes("provenance.json")).length;
    offline = true; h.failInternational = true;
    document.querySelector<HTMLButtonElement>('[data-scope="international"]')!.click();
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("情報載入失敗"));
    document.querySelector<HTMLButtonElement>('[data-scope="domestic"]')!.click();
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("甲事件"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelector("#kpistrip")?.textContent).toContain("100%");
    expect(fetch.mock.calls.filter(([url]) => String(url).includes("provenance.json"))).toHaveLength(requests);
  });
  it("R6：取消進行中 KPI 渲染，延遲 provenance 不覆蓋錯誤畫面且可供切回國內使用", async () => {
    let release!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { release = resolve; });
    let requests = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: unknown) => {
      if (String(url).includes("summary.json")) return new Response(JSON.stringify(h.summary));
      if (++requests > 1) throw Error("offline");
      return pending;
    }));
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("甲事件"));
    h.failInternational = true;
    document.querySelector<HTMLButtonElement>('[data-scope="international"]')!.click();
    await vi.waitFor(() => expect(document.querySelector("#kpistrip")?.textContent).toContain("情報載入失敗"));
    release(new Response(JSON.stringify({ generatedAt: new Date().toISOString(), sources: [
      { name: "官方測試", scope: "domestic", type: "gov-open-data", fetchedAt: new Date().toISOString() },
    ] })));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelector("#kpistrip")?.textContent).toContain("情報載入失敗");
    document.querySelector<HTMLButtonElement>('[data-scope="domestic"]')!.click();
    await vi.waitFor(() => expect(document.querySelector("#kpistrip")?.textContent).toContain("100%"));
    expect(requests).toBe(1);
  });
  it("U2：國際載入失敗清除國內的地圖、指標與側欄，切回國內能恢復", async () => {
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#topclusters")?.textContent).toContain("甲情報群"));
    h.failInternational = true; document.querySelector<HTMLButtonElement>('[data-scope="international"]')!.click();
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("情報載入失敗"));
    for (const id of ["kpistrip", "topclusters", "aibrief", "timeline", "triageinbox"]) {
      expect(document.getElementById(id)?.textContent).not.toContain("甲");
    }
    expect(document.querySelector("#kpistrip")?.textContent).toContain("載入失敗");
    expect(h.renders.at(-1)).toEqual({ scope: "international", events: [], closePopup: true });
    document.querySelector<HTMLButtonElement>('[data-scope="domestic"]')!.click();
    await vi.waitFor(() => expect(document.querySelector("#topclusters")?.textContent).toContain("甲情報群"));
    expect(h.renders.at(-1)?.events[0].id).toBe("甲");
    expect(document.querySelector("#eventlist")?.textContent).toContain("甲事件");
  });
  it("U3：輪詢換快照且摘要請求失敗時，TopClusters 與聚焦群都移除舊摘要", async () => {
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#topclusters")?.textContent).toContain("甲事件的舊群摘要"));
    await snapshot("乙", "2026-11-04T01:00:00Z"); h.summary = null;
    vi.advanceTimersByTime(300_000);
    await vi.waitFor(() => expect(document.querySelector("#topclusters")?.textContent).toContain("乙情報群"));
    expect(document.querySelector("#topclusters")?.textContent).not.toContain("甲事件的舊群摘要");
    document.querySelector<HTMLButtonElement>('[data-cluster="c0"]')!.click();
    await vi.waitFor(() => expect(document.querySelector("#relationgraph")?.textContent).toContain("情報群網絡"));
    expect(document.querySelector("#relationgraph")?.textContent).not.toContain("甲事件的舊群摘要");
  });
  it("U4：200ms 內切換範圍後，舊搜尋不會進入國際 URL", async () => {
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("甲事件"));
    const input = document.querySelector<HTMLInputElement>("#f-query")!;
    input.value = "國內舊查詢"; input.dispatchEvent(new Event("input"));
    document.querySelector<HTMLButtonElement>('[data-scope="international"]')!.click();
    await new Promise((resolve) => setTimeout(resolve, 250));
    const params = new URLSearchParams(window.location.hash.slice(1));
    expect(params.get("scope")).toBe("international"); expect(params.get("q")).toBeNull();
  });
  it("U8：URL since=14 初載時選單正確顯示近 14 天", async () => {
    window.history.replaceState(null, "", "/#scope=domestic&since=14");
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("甲事件"));
    const select = document.querySelector<HTMLSelectElement>("#f-range")!;
    expect(select.value).toBe("14"); expect(select.selectedOptions[0].textContent).toBe("近 14 天");
  });
  it("問 AI 僅收到列表收合後的代表事件", async () => {
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("甲事件"));
    // 「/」維持既有的聚焦搜尋框，不得被問 AI 搶走。
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }));
    expect(document.querySelector<HTMLElement>("#ask-panel")?.hidden).toBe(true);
    document.querySelector<HTMLButtonElement>("#desktop-ask-trigger")!.click();
    await vi.waitFor(() => expect(document.querySelector<HTMLElement>("#ask-panel")?.hidden).toBe(false));
    expect(document.querySelector("#desktop-ask-trigger")?.getAttribute("aria-expanded")).toBe("true");
    document.querySelector<HTMLElement>("#ask-panel")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    // 先經 AI 擬檢索條件（/api/ask-plan），再送回答；兩條路都只能送出收合後的代表事件。
    const askFetch = vi.fn(async (url: unknown, _init?: RequestInit) => String(url) === "/api/ask-plan"
      ? new Response(JSON.stringify({ keywords: ["甲事件"], region: null, days: null, highRisk: false }))
      : new Response(JSON.stringify({ answer: "甲事件 [1]", citations: [1] })));
    vi.stubGlobal("fetch", askFetch);
    const { setState } = await import("../src/store");
    setState({ query: "甲事件" });
    await vi.waitFor(() => expect(document.querySelector("#ask-ai")?.hidden).toBe(false));
    document.querySelector<HTMLButtonElement>("#ask-ai [data-ask-search]")!.click();
    await vi.waitFor(() => expect(askFetch.mock.calls.some(([url]) => String(url) === "/api/ask")).toBe(true));
    const urls = askFetch.mock.calls.map(([url]) => String(url));
    expect(urls.indexOf("/api/ask-plan")).toBeGreaterThan(-1);
    expect(urls.indexOf("/api/ask-plan")).toBeLessThan(urls.indexOf("/api/ask"));
    const askCall = askFetch.mock.calls.find(([url]) => String(url) === "/api/ask");
    expect(JSON.parse(String(askCall?.[1]?.body))).toMatchObject({
      question: "甲事件",
      events: [{ id: "甲", title: "甲事件" }],
    });
    expect(JSON.parse(String(askCall?.[1]?.body)).events).toHaveLength(1);
  });
  it("畫面有搜尋字時，AI 檢索只在搜尋結果內找", async () => {
    h.events.push({ ...h.events[0], id: "乙", title: "乙事件" });
    await import("../src/main");
    const { setState } = await import("../src/store");
    setState({ query: "甲事件" });
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).not.toContain("乙事件"));
    const askFetch = vi.fn(async (url: unknown, _init?: RequestInit) => String(url) === "/api/ask-plan"
      ? new Response(JSON.stringify({ keywords: ["事件"], region: null, days: null, highRisk: false }))
      : new Response(JSON.stringify({ answer: "甲事件 [1]", citations: [1] })));
    vi.stubGlobal("fetch", askFetch);
    document.querySelector<HTMLButtonElement>("#desktop-ask-trigger")!.click();
    const panel = document.querySelector<HTMLElement>("#ask-panel")!;
    panel.querySelector<HTMLTextAreaElement>("textarea")!.value = "這些事件的共通點";
    panel.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(askFetch.mock.calls.some(([url]) => String(url) === "/api/ask")).toBe(true));
    const askCall = askFetch.mock.calls.find(([url]) => String(url) === "/api/ask");
    expect(JSON.parse(String(askCall?.[1]?.body)).events.map((e: { id: string }) => e.id)).toEqual(["甲"]);
  });
  it("畫面已選地區時，問題裡更細的地區也要一起篩", async () => {
    h.events = h.events.map((e) => ({ ...e, region: "臺北市中正區" }));
    h.events.push({ ...h.events[0], id: "乙", title: "乙事件", region: "臺北市士林區" });
    await import("../src/main");
    const { setState } = await import("../src/store");
    setState({ region: "臺北市" });
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("乙事件"));
    const askFetch = vi.fn(async (url: unknown, _init?: RequestInit) => String(url) === "/api/ask-plan"
      ? new Response(JSON.stringify({ keywords: ["事件"], region: "臺北市中正區", days: null, highRisk: false }))
      : new Response(JSON.stringify({ answer: "甲事件 [1]", citations: [1] })));
    vi.stubGlobal("fetch", askFetch);
    document.querySelector<HTMLButtonElement>("#desktop-ask-trigger")!.click();
    const panel = document.querySelector<HTMLElement>("#ask-panel")!;
    panel.querySelector<HTMLTextAreaElement>("textarea")!.value = "中正區最近有什麼事";
    panel.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(askFetch.mock.calls.some(([url]) => String(url) === "/api/ask")).toBe(true));
    const askCall = askFetch.mock.calls.find(([url]) => String(url) === "/api/ask");
    expect(JSON.parse(String(askCall?.[1]?.body)).events.map((e: { id: string }) => e.id)).toEqual(["甲"]);
  });
  it("問鄉鎮區（如板橋）時，只找所屬縣市裡內文提到該地名的事件", async () => {
    h.events = h.events.map((e) => ({ ...e, region: "新北市", title: "板橋車禍事件" }));
    h.events.push({ ...h.events[0], id: "乙", title: "三重車禍事件" });
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("三重車禍事件"));
    const askFetch = vi.fn(async (url: unknown, _init?: RequestInit) => String(url) === "/api/ask-plan"
      ? new Response(JSON.stringify({ keywords: ["車禍"], region: "新北市", place: "板橋", days: null, highRisk: false }))
      : new Response(JSON.stringify({ answer: "板橋 [1]", citations: [1] })));
    vi.stubGlobal("fetch", askFetch);
    document.querySelector<HTMLButtonElement>("#desktop-ask-trigger")!.click();
    const panel = document.querySelector<HTMLElement>("#ask-panel")!;
    panel.querySelector<HTMLTextAreaElement>("textarea")!.value = "板橋最近有車禍嗎";
    panel.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(askFetch.mock.calls.some(([url]) => String(url) === "/api/ask")).toBe(true));
    const sent = JSON.parse(String(askFetch.mock.calls.find(([url]) => String(url) === "/api/ask")?.[1]?.body));
    expect(sent.events.map((e: { id: string }) => e.id)).toEqual(["甲"]);
    expect(sent.stats.region).toBe("新北市板橋");
    expect(sent.events[0].reports).toMatch(/^\d+ 則報導、\d+ 家媒體；\d+\/\d+$/);
  });
  it("AI 擬不出條件時用整句比對，不附統計（問題的時間範圍與畫面不同）", async () => {
    h.events = h.events.map((e) => ({ ...e, title: "今天火災事件" }));
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("今天火災事件"));
    const askFetch = vi.fn(async (url: unknown, _init?: RequestInit) => String(url) === "/api/ask-plan"
      ? new Response("{}", { status: 502 })
      : new Response(JSON.stringify({ answer: "火災 [1]", citations: [1] })));
    vi.stubGlobal("fetch", askFetch);
    document.querySelector<HTMLButtonElement>("#desktop-ask-trigger")!.click();
    const panel = document.querySelector<HTMLElement>("#ask-panel")!;
    panel.querySelector<HTMLTextAreaElement>("textarea")!.value = "火災";
    panel.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(askFetch.mock.calls.some(([url]) => String(url) === "/api/ask")).toBe(true));
    const sent = JSON.parse(String(askFetch.mock.calls.find(([url]) => String(url) === "/api/ask")?.[1]?.body));
    expect(sent.events.length).toBeGreaterThan(0);
    expect(sent.stats).toBeUndefined();
  });

  it("AI 猜錯縣市時（竹圍被猜成新竹市），改在全部範圍找提到地名的事件", async () => {
    h.events = h.events.map((e) => ({ ...e, region: "桃園市", title: "竹圍福海宮槍擊案" }));
    h.events.push({ ...h.events[0], id: "乙", region: "新竹市", title: "新竹車禍事件" });
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("新竹車禍事件"));
    const askFetch = vi.fn(async (url: unknown, _init?: RequestInit) => String(url) === "/api/ask-plan"
      ? new Response(JSON.stringify({ keywords: ["槍擊"], region: "新竹市", place: "竹圍", days: null, highRisk: false }))
      : new Response(JSON.stringify({ answer: "竹圍 [1]", citations: [1] })));
    vi.stubGlobal("fetch", askFetch);
    document.querySelector<HTMLButtonElement>("#desktop-ask-trigger")!.click();
    const panel = document.querySelector<HTMLElement>("#ask-panel")!;
    panel.querySelector<HTMLTextAreaElement>("textarea")!.value = "竹圍福海宮槍擊案後來怎麼了";
    panel.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(askFetch.mock.calls.some(([url]) => String(url) === "/api/ask")).toBe(true));
    const sent = JSON.parse(String(askFetch.mock.calls.find(([url]) => String(url) === "/api/ask")?.[1]?.body));
    expect(sent.events.map((e: { id: string }) => e.id)).toEqual(["甲"]);
    expect(sent.events[0].reports).toMatch(/則報導/);
    expect(sent.stats.region).toBe("竹圍");
  });
  it.each([
    [7, ["甲", "乙"]],
    [null, ["甲"]],
  ])("問題明說時間（%s 天）時照問題的範圍找，沒說時沿用畫面的時間篩選", async (days, expected) => {
    h.events.push({ ...h.events[0], id: "乙", title: "乙事件", timestamp: new Date(Date.now() - 5 * 86_400_000).toISOString() });
    await import("../src/main");
    const { setState } = await import("../src/store");
    setState({ sinceDays: 3 });
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("甲事件"));
    const askFetch = vi.fn(async (url: unknown, _init?: RequestInit) => String(url) === "/api/ask-plan"
      ? new Response(JSON.stringify({ keywords: ["事件"], region: null, days, highRisk: false }))
      : new Response(JSON.stringify({ answer: "甲事件 [1]", citations: [1] })));
    vi.stubGlobal("fetch", askFetch);
    document.querySelector<HTMLButtonElement>("#desktop-ask-trigger")!.click();
    const panel = document.querySelector<HTMLElement>("#ask-panel")!;
    panel.querySelector<HTMLTextAreaElement>("textarea")!.value = "最近有什麼事件";
    panel.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(askFetch.mock.calls.some(([url]) => String(url) === "/api/ask")).toBe(true));
    const askCall = askFetch.mock.calls.find(([url]) => String(url) === "/api/ask");
    const sent = JSON.parse(String(askCall?.[1]?.body));
    expect(sent.events.map((e: { id: string }) => e.id)).toEqual(expected);
    expect(sent.stats).toMatchObject({ incidents: expected.length, days: days ?? 3, terms: ["事件"] });
  });
  it("AI 誤判成高風險、篩不到事件時，拿掉高風險條件再找，不落到列表備援", async () => {
    await import("../src/main");
    await vi.waitFor(() => expect(document.querySelector("#eventlist")?.textContent).toContain("甲事件"));
    const askFetch = vi.fn(async (url: unknown, _init?: RequestInit) => String(url) === "/api/ask-plan"
      ? new Response(JSON.stringify({ keywords: ["甲事件"], region: null, days: null, highRisk: true }))
      : new Response(JSON.stringify({ answer: "甲事件 [1]", citations: [1] })));
    vi.stubGlobal("fetch", askFetch);
    document.querySelector<HTMLButtonElement>("#desktop-ask-trigger")!.click();
    const panel = document.querySelector<HTMLElement>("#ask-panel")!;
    panel.querySelector<HTMLTextAreaElement>("textarea")!.value = "第一件案子後來怎麼了";
    panel.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(askFetch.mock.calls.some(([url]) => String(url) === "/api/ask")).toBe(true));
    const askCall = askFetch.mock.calls.find(([url]) => String(url) === "/api/ask");
    expect(JSON.parse(String(askCall?.[1]?.body)).events).toMatchObject([{ id: "甲", title: "甲事件" }]);
    expect(panel.textContent).not.toContain("找不到直接相符的事件");
  });
});

describe("map first-paint handoff", () => {
  it.each([false, true])("closes popup only for a changed view while full data is pending (changed=%s)", async (changed) => {
    let release!: () => void;
    h.firstPaint = true;
    h.eventsGate = new Promise<void>((resolve) => { release = resolve; });
    try {
      await import("../src/main");
      await vi.waitFor(() => expect(h.renders).toHaveLength(1));
      expect(h.renders[0].events).toEqual(h.events);
      if (changed) (await import("../src/store")).setState({ region: h.events[0].region });
    } finally { release(); }
    await vi.waitFor(() => expect(h.renders).toHaveLength(2));
    expect(h.renders.at(-1)?.closePopup).toBe(changed);
  });
});
