// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAskAi, fetchAskPlan } from "../src/components/AskAi";
import { askStats, groupNote, rankByAskPlan, withIncidentNeighbors, withOfficialSlots } from "../src/search";
import { collapseSameIncident } from "../src/utils/collapse";
import { NetworkIndex } from "../src/data/network";
import type { CollapsedGroup } from "../src/utils/collapse";
import type { IntelEvent } from "../src/types/event";

const make = (id: string, title: string, timestamp: string, summary = ""): IntelEvent => ({
  id, title, summary, timestamp, category: "治安", region: "臺北市", scope: "domestic", riskLevel: "low",
  source: { name: "測試來源", type: "manual", fetchedAt: timestamp },
});
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ""; });

describe("rankByAskPlan", () => {
  it("口語「檢驗不合格」也找得到官方用詞「查驗不符合」（評測實際擬出的關鍵詞）", () => {
    const tfda = { ...make("t", "TFDA 邊境查驗不符合：鮮草莓", "2026-12-01T00:00:00Z", "原因：農藥殘留含量不符規定"), category: "食安" } as IntelEvent;
    const bones = make("b", "焚化廠疑似骨骸檢驗結果出爐", "2026-12-06T00:00:00Z");
    const keywords = ["進口食品", "檢驗不合格", "不合格食品", "食品檢驗", "進口貨物", "檢驗結果", "不合格品"];
    expect(rankByAskPlan([bones, tfda], keywords).map((e) => e.id)).toContain("t");
  });

  const scam = make("a", "車手提款被逮", "2026-12-01T00:00:00Z", "詐騙集團");
  const scamTitle = make("b", "假投資詐騙 詐團落網", "2026-11-30T00:00:00Z");
  const other = make("c", "火警", "2026-12-02T00:00:00Z");

  it("標題命中多的排前面，沒命中任何詞的去掉", () => {
    expect(rankByAskPlan([scam, other, scamTitle], ["詐騙", "詐團", "車手"]).map(e => e.id)).toEqual(["b", "a"]);
  });

  it("沒有檢索詞時全部保留，依時間新到舊", () => {
    expect(rankByAskPlan([scamTitle, scam, other], []).map(e => e.id)).toEqual(["c", "a", "b"]);
  });

  it("和地區重複的詞、泛詞不計分，避免同地區的無關新聞排到前面", () => {
    const crash = make("x", "台中警方查酒駕車禍", "2026-12-02T00:00:00Z");
    const drug = make("y", "毒品咖啡包查獲", "2026-12-01T00:00:00Z");
    expect(rankByAskPlan([crash, drug], ["台中", "毒品", "警方"], "臺中市").map(e => e.id)).toEqual(["y"]);
  });

  it("臺／台視為同字", () => {
    expect(rankByAskPlan([make("d", "臺大醫院急診", "2026-12-01T00:00:00Z")], ["台大"]).map(e => e.id)).toEqual(["d"]);
  });
});

describe("askStats", () => {
  const at = (id: string, timestamp: string, region = "臺北市") => ({ ...make(id, id, timestamp), region });
  const group = (...members: IntelEvent[]) => ({ representative: members[0], members, sourceCount: members.length }) as CollapsedGroup;
  // 12/01 收錄 60 則、12/02 收錄 50 則、11/20 只有 1 則（太少，不列）。
  const pool = [
    ...Array.from({ length: 60 }, (_, i) => at(`p1-${i}`, "2026-11-30T17:00:00Z")),
    ...Array.from({ length: 50 }, (_, i) => at(`p2-${i}`, "2026-12-02T03:00:00Z")),
    at("old", "2026-11-20T03:00:00Z"),
  ];

  it("事件數算合併後的起數，報導數算全部，日期用台灣時間，地區依起數排序", () => {
    const stats = askStats([
      group(at("a", "2026-11-30T17:00:00Z", "臺中市"), at("a2", "2026-12-02T03:00:00Z", "臺中市")),
      group(at("b", "2026-12-02T03:00:00Z", "臺中市")),
      group(at("c", "2026-12-02T04:00:00Z", "臺北市")),
    ], pool, { days: 7, region: null, terms: ["詐騙"] });
    expect(stats).toEqual({
      incidents: 3, reports: 4, days: 7, region: null, terms: ["詐騙"],
      byRegion: [{ name: "臺中市", count: 2 }, { name: "臺北市", count: 1 }],
      byDay: [{ day: "2026-12-01", count: 1, total: 60 }, { day: "2026-12-02", count: 3, total: 50 }],
    });
  });

  it("畫面已篩選（例如只看臺北市）時，每日是否列入依全站收錄量判斷，比例分母用篩選後的量", () => {
    const taipei = [...Array.from({ length: 20 }, (_, i) => at(`t1-${i}`, "2026-11-30T17:00:00Z")), ...Array.from({ length: 30 }, (_, i) => at(`t2-${i}`, "2026-12-02T03:00:00Z"))];
    const stats = askStats([group(at("a", "2026-12-02T03:00:00Z"))], taipei, { days: 7, region: null, terms: [] }, [...taipei, ...pool]);
    expect(stats.byDay).toEqual([{ day: "2026-12-01", count: 0, total: 20 }, { day: "2026-12-02", count: 1, total: 30 }]);
  });

  it("參考資料（例如犯罪資料統計週報）不算事件，也不算進每日收錄量", () => {
    const weekly = { ...at("w", "2026-12-02T03:00:00Z"), source: { name: "警政署", type: "manual", fetchedAt: "", datasetId: "13166" } } as IntelEvent;
    const stats = askStats([group(weekly), group(at("a", "2026-12-02T03:00:00Z"))], [...pool, weekly], { days: 7, region: null, terms: [] });
    expect(stats).toMatchObject({ incidents: 1, reports: 1 });
    expect(stats.byDay.at(-1)).toEqual({ day: "2026-12-02", count: 1, total: 50 });
  });
});

describe("withOfficialSlots", () => {
  const news = (i: number) => ({ ...make(`n${i}`, `新聞${i}`, "2026-12-02T00:00:00Z"), source: { name: "媒體", type: "manual", fetchedAt: "", datasetId: "tw-news" } }) as IntelEvent;
  const missing = (i: number) => ({ ...make(`m${i}`, `協尋${i}`, "2026-12-01T00:00:00Z"), source: { name: "警政署", type: "manual", fetchedAt: "", datasetId: "14420" } }) as IntelEvent;
  const weekly = { ...make("w", "犯罪週統計", "2026-12-01T00:00:00Z"), source: { name: "警政署", type: "manual", fetchedAt: "", datasetId: "13166" } } as IntelEvent;

  it("官方資料排在 20 名外時補進最多 5 則，總數仍是 20，參考資料不算", () => {
    const ranked = [...Array.from({ length: 25 }, (_, i) => news(i)), weekly, ...Array.from({ length: 8 }, (_, i) => missing(i))];
    const out = withOfficialSlots(ranked);
    expect(out).toHaveLength(20);
    expect(out.slice(0, 15).map(e => e.id)).toEqual(ranked.slice(0, 15).map(e => e.id));
    expect(out.slice(15).map(e => e.id)).toEqual(["m0", "m1", "m2", "m3", "m4"]);
  });

  it("前 20 名尾端已有官方資料時保留它們，改讓排名最後的新聞讓位", () => {
    const ranked = [...Array.from({ length: 18 }, (_, i) => news(i)), ...Array.from({ length: 6 }, (_, i) => missing(i))];
    const out = withOfficialSlots(ranked);
    expect(out).toHaveLength(20);
    expect(out.map(e => e.id)).toEqual([...ranked.slice(0, 15), ...ranked.slice(18, 23)].map(e => e.id));
  });

  it("明確標為官方的新聞稿（authority: official）也算官方資料", () => {
    const release = { ...news(99), id: "gov", source: { name: "內政部", type: "manual", fetchedAt: "", datasetId: "tw-news", authority: "official" } } as IntelEvent;
    const out = withOfficialSlots([...Array.from({ length: 25 }, (_, i) => news(i)), release]);
    expect(out.at(-1)!.id).toBe("gov");
  });

  it("前 20 名已有足夠官方資料或沒有官方資料時，維持原排序", () => {
    const ranked = Array.from({ length: 25 }, (_, i) => news(i));
    expect(withOfficialSlots(ranked)).toEqual(ranked.slice(0, 20));
    const mixed = [missing(0), missing(1), missing(2), missing(3), missing(4), ...ranked, missing(5)];
    expect(withOfficialSlots(mixed)).toEqual(mixed.slice(0, 20));
  });
});

describe("groupNote", () => {
  const report = (id: string, title: string, timestamp: string, authority?: "official") => ({ ...make(id, title, timestamp), source: { name: "媒體", type: "manual", fetchedAt: "", datasetId: "tw-news", ...(authority ? { authority } : {}) } }) as IntelEvent;

  it("寫出報導數、媒體數、官方、日期範圍與最新進展（台灣時間）", () => {
    const first = report("a", "男子酒駕撞死店員", "2026-12-01T20:00:00Z");
    const latest = report("c", "酒駕撞死店員案 男子遭羈押", "2026-12-04T03:00:00Z", "official");
    const group = { representative: first, members: [latest, first, report("b", "酒駕撞死店員 家屬悲痛", "2026-12-03T03:00:00Z")], sourceCount: 3, mediaCount: 2 } as CollapsedGroup;
    expect(groupNote(group)).toBe("3 則報導、2 家媒體，含官方；12/2～12/4；最新：酒駕撞死店員案 男子遭羈押（12/4）");
  });

  it("單一報導只寫一天，不寫最新進展", () => {
    const only = report("x", "火警", "2026-12-02T03:00:00Z");
    expect(groupNote({ representative: only, members: [only], sourceCount: 1 } as CollapsedGroup)).toBe("1 則報導、1 家媒體；12/2");
  });

  it("只有官方公告（例如氣象署特報）時寫官方公告，不寫成媒體", () => {
    const warning = { ...make("w", "濃霧特報", "2026-12-06T19:05:00Z"), source: { name: "中央氣象署", type: "manual", fetchedAt: "", datasetId: "W-C0033-001" } } as IntelEvent;
    expect(groupNote({ representative: warning, members: [warning], sourceCount: 1, mediaCount: 1 } as CollapsedGroup)).toBe("1 則官方公告；12/7");
  });

  it("媒體數不明（國際事件）時不寫媒體數，不能當成只有 1 家", () => {
    const a = report("a", "Strike", "2026-12-02T03:00:00Z"), b = report("b", "Strike update", "2026-12-03T03:00:00Z");
    expect(groupNote({ representative: a, members: [a, b], sourceCount: 2 } as CollapsedGroup)).toBe("2 則報導；12/2～12/3；最新：Strike update（12/3）");
  });
});

describe("fetchAskPlan", () => {
  it("回傳合格的檢索條件；錯誤或格式不符時回 null", async () => {
    const plan = { keywords: ["詐騙"], region: null, days: 7, highRisk: false };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(plan))));
    expect(await fetchAskPlan("問題", [], new AbortController().signal)).toEqual(plan);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "x" }), { status: 502 })));
    expect(await fetchAskPlan("問題", [], new AbortController().signal)).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await fetchAskPlan("問題", [], new AbortController().signal)).toBeNull();
  });
});

describe("問 AI 先請 AI 擬檢索條件", () => {
  const event = make("e1", "詐騙事件", "2026-12-01T00:00:00Z");
  function mount(planner: ReturnType<typeof vi.fn>) {
    const container = document.createElement("section"); document.body.append(container);
    const retrieve = vi.fn(() => ({ events: [event], stats: { incidents: 1, reports: 1 } as never, fallback: false }));
    const panel = createAskAi(container, vi.fn(), retrieve, () => false, planner);
    panel.open(null);
    return { container, retrieve };
  }
  const submit = (container: HTMLElement, text: string) => {
    container.querySelector<HTMLTextAreaElement>("textarea")!.value = text;
    container.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  };

  it("擬好的條件交給檢索，再送出回答請求", async () => {
    const plan = { keywords: ["詐騙"], region: "臺北市", days: 7, highRisk: false };
    let release!: (value: typeof plan) => void;
    const planner = vi.fn(() => new Promise<typeof plan>(done => { release = done; }));
    const answer = vi.fn(async () => new Response(JSON.stringify({ answer: "回答 [1]" }))); vi.stubGlobal("fetch", answer);
    const { container, retrieve } = mount(planner);
    submit(container, "台北最近有沒有詐騙案件");
    expect(container.textContent).toContain("正在找相關事件…");
    expect(container.querySelector(".ask-composer button")?.getAttribute("aria-label")).toBe("停止回答");
    expect(planner).toHaveBeenCalledWith("台北最近有沒有詐騙案件", [], expect.any(AbortSignal));
    release(plan);
    await vi.waitFor(() => expect(answer).toHaveBeenCalledTimes(1));
    expect(retrieve).toHaveBeenCalledWith("台北最近有沒有詐騙案件", undefined, plan);
    expect(JSON.parse(String((answer.mock.calls[0] as unknown as [string, RequestInit])[1].body)).stats).toEqual({ incidents: 1, reports: 1 });
    await vi.waitFor(() => expect(container.textContent).toContain("回答"));
    expect(container.querySelector(".ask-disclaimer")?.textContent).toContain("不是官方統計");
    expect(JSON.parse(String((answer.mock.calls[0] as unknown as [string, RequestInit])[1].body)).events[0].source).toBe("測試來源");
  });

  it("擬條件時按停止：撤回這一題並把問題放回輸入框，不送回答請求", async () => {
    const planner = vi.fn((_q: string, _h: unknown, signal: AbortSignal) => new Promise<null>(done => signal.addEventListener("abort", () => done(null))));
    const answer = vi.fn(); vi.stubGlobal("fetch", answer);
    const { container, retrieve } = mount(planner);
    submit(container, "停下來");
    container.querySelector<HTMLButtonElement>("[data-stop]")!.click();
    await tick(); await tick();
    expect(container.querySelectorAll(".ask-turn")).toHaveLength(0);
    expect(container.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("停下來");
    expect(retrieve).not.toHaveBeenCalled();
    expect(answer).not.toHaveBeenCalled();
  });

  it("擬條件時按新對話：放棄這一題，不送回答請求，也不卡住新對話", async () => {
    const planner = vi.fn((_q: string, _h: unknown, signal: AbortSignal) => new Promise<null>(done => signal.addEventListener("abort", () => done(null))));
    const answer = vi.fn(); vi.stubGlobal("fetch", answer);
    const { container, retrieve } = mount(planner);
    submit(container, "舊對話的問題");
    container.querySelector<HTMLButtonElement>("[data-clear]")!.click();
    await tick(); await tick();
    expect(retrieve).not.toHaveBeenCalled();
    expect(answer).not.toHaveBeenCalled();
    expect(container.querySelectorAll(".ask-turn")).toHaveLength(0);
    expect(container.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("");
    expect(container.querySelector(".ask-composer button")?.getAttribute("aria-label")).not.toBe("停止回答");
  });
});

describe("withIncidentNeighbors", () => {
  const report = (id: string, title: string, timestamp: string, outlet: string) => ({ ...make(id, title, timestamp), scope: "domestic", region: "臺中市", source: { name: outlet, type: "manual", fetchedAt: "", datasetId: "tw-news" } }) as IntelEvent;
  const netOf = (edges: [string, string][]) => new NetworkIndex({ nodes: [], edges: edges.map(([a, b]) => ({ a, b, type: "same-incident", weight: 0.9, why: "同案" })), stats: {}, clusters: [] } as never, { generatedAt: "2026-12-02T02:00:00Z", snapshotId: "t" });
  const fire = report("f1", "台中火警三人受傷", "2026-12-01T03:00:00Z", "中央社");
  const died = report("f2", "傷者今晨不治", "2026-12-02T01:00:00Z", "聯合報");
  const other = report("o1", "台中倉庫火警", "2026-12-01T05:00:00Z", "自由時報");

  it("補進沒寫到關鍵詞、但直接同案的報導，代表報導不變（Codex 例子）", () => {
    const net = netOf([["f1", "f2"]]);
    const groups = withIncidentNeighbors(collapseSameIncident([fire, other], net), [fire, died, other], net);
    expect(groups.map((g) => g.representative.id)).toEqual(["f1", "o1"]);
    expect(groupNote(groups[0])).toBe("2 則報導、2 家媒體；12/1～12/2；最新：傷者今晨不治（12/2）");
  });

  it("不會丟掉原本群組的成員，也不把別組的報導搶過來", () => {
    const b = report("b", "火警延燒鄰房", "2026-12-01T04:00:00Z", "聯合報"), c = report("c", "消防局說明火警原因", "2026-12-01T06:00:00Z", "TVBS");
    const net = netOf([["f1", "b"], ["f1", "c"], ["f1", "o1"]]);
    const ranked = [{ representative: fire, members: [fire, b], sourceCount: 2, mediaCount: 2 }, { representative: other, members: [other], sourceCount: 1, mediaCount: 1 }] as CollapsedGroup[];
    const groups = withIncidentNeighbors(ranked, [fire, b, c, other], net);
    expect(groups[0].members.map((e) => e.id)).toEqual(expect.arrayContaining(["f1", "b"]));
    expect(groups[0].members.map((e) => e.id)).not.toContain("o1");
    expect(groups.map((g) => g.representative.id)).toEqual(["f1", "o1"]);
  });
});
