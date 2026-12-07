import type { IntelEvent } from "./types/event";
import type { NetworkIndex } from "./data/network";
import { fold, parseSearchQuery, searchMismatch } from "./search-query";
import { titleBigrams, titleSimilarity } from "./utils/title";
import { collapseSameIncident, type CollapsedGroup } from "./utils/collapse";
import { isReferenceDatasetEvent } from "./data/reference-datasets";

// 資料量測：同事件強度 1.5 多為同一案的不同報導，1.2–1.4 多為同城同類的別案，只帶前者與人工後續報導。
const STRONG_INCIDENT_WEIGHT = 1.5;
const strongRelation = (r: { type: string; weight: number }) =>
  r.type === "follow-up" || (r.type === "same-incident" && r.weight >= STRONG_INCIDENT_WEIGHT);

export function applySearchSubnet(events: IntelEvent[], net: NetworkIndex, query?: string): IntelEvent[] {
  if (!query?.trim()) return events;
  const parsed = parseSearchQuery(query);
  const now = Date.now();
  const eligible = events.filter(e => searchMismatch(e, parsed, now) !== "time");
  if (!parsed.groups.length) return eligible;
  const available = new Set(eligible.map((e) => e.id));
  const ids = new Set<string>();
  const directIds = new Set<string>();
  const titleHits: IntelEvent[] = [];
  const otherHits: IntelEvent[] = [];
  for (const e of eligible) {
    if (searchMismatch(e, parsed, now)) continue;
    directIds.add(e.id);
    const title = fold(e.title);
    const titleHit = parsed.groups.every(group => group.some(term => title.includes(fold(term))));
    (titleHit ? titleHits : otherHits).push(e);
    ids.add(e.id);
    for (const r of net.related(e.id)) if (strongRelation(r) && available.has(r.id)) ids.add(r.id);
  }
  return [...titleHits, ...otherHits, ...eligible.filter(e => ids.has(e.id) && !directIds.has(e.id))];
}

/** 問 AI 由模型擬的檢索條件（/api/ask-plan）。 */
export interface AskPlan { keywords: string[]; region: string | null; place?: string | null; days: number | null; highRisk: boolean }

// 幾乎每則新聞都有的詞，計分只會把無關事件排到前面。
const ASK_GENERIC_TERMS = new Set(["警方", "警察", "民眾", "案件", "事件", "新聞", "手法", "相關", "發生"]);

/** 依檢索詞排序：每個詞標題命中 2 分、其他欄位 1 分，同分新的在前；沒有可用檢索詞時全部保留，依時間新到舊。
 *  和地區重複的詞（地區已另外篩過）與泛詞不計。 */
// 官方資料用詞和口語不同（食藥署寫「邊境查驗不符合」，問題常說「檢驗不合格」），比對前換成同一個詞。
const canon = (text: string) => fold(text).replace(/不合格/g, "不符合").replace(/檢驗/g, "查驗");

export function rankByAskPlan(events: IntelEvent[], keywords: string[], region?: string | null): IntelEvent[] {
  const place = region ? fold(region) : "";
  const terms = keywords.map(canon).filter((term) => !ASK_GENERIC_TERMS.has(term) && !(place && (place.includes(term) || term.includes(place))));
  return events.map((event) => {
    const title = canon(event.title), rest = canon(`${event.summary ?? ""} ${event.category} ${event.source.name}`);
    const score = terms.reduce((sum, term) => sum + (title.includes(term) ? 2 : rest.includes(term) ? 1 : 0), 0);
    return { event, score, time: Date.parse(event.timestamp) || 0 };
  }).filter((item) => !terms.length || item.score > 0)
    .sort((a, b) => b.score - a.score || b.time - a.time)
    .map((item) => item.event);
}

export function relateExternal(item: { title: string }, events: IntelEvent[]): { related: IntelEvent[]; duplicate: boolean } {
  const title = titleBigrams(item.title);
  if (!title.size) return { related: [], duplicate: false };
  // ponytail: 每篇站外新聞掃描站內標題，最多三十篇；資料量明顯增加時再建立倒排索引。
  const matches = events.map(event => {
    const other = titleBigrams(event.title);
    return { event, score: titleSimilarity(title, other) };
  }).filter(match => match.score >= 0.25).sort((a, b) => b.score - a.score);
  return { related: matches.slice(0, 3).map(match => match.event), duplicate: (matches[0]?.score ?? 0) >= 0.8 };
}

export interface AskStats {
  incidents: number;
  reports: number;
  days: number | null;
  region: string | null;
  terms: string[];
  byRegion: { name: string; count: number }[];
  byDay: { day: string; count: number; total: number }[];
}

const taiwanDay = (timestamp: string) => new Date(Date.parse(timestamp) + 8 * 3600_000).toISOString().slice(0, 10);
// 收錄不到 50 則的日子多是保留窗外的零星舊報導，比例沒有意義，不列入每日數字。
const MIN_DAY_REPORTS = 50;

/** 從完整的符合結果算數量，讓 AI 回答「幾起」「哪裡最多」「有沒有變多」時不必數只有 20 則的清單。pool 是只套畫面篩選、還沒套問題條件的事件，用來算每天的收錄總量。 */
// all 是全站事件：畫面篩選後的量本來就少，用它判斷會把收錄完整的日子丟掉。
export function askStats(groups: CollapsedGroup[], pool: IntelEvent[], scope: { days: number | null; region: string | null; terms: string[] }, all: IntelEvent[] = pool): AskStats {
  const totals = new Map<string, number>(), siteTotals = new Map<string, number>(), hits = new Map<string, number>(), regions = new Map<string, number>();
  const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) || 0) + 1);
  // 設施清單、統計表等參考資料不是事件，和 KPI、每日統計一樣不計入。
  const countDays = (events: IntelEvent[], map: Map<string, number>) => { for (const event of events) if (!isReferenceDatasetEvent(event) && Number.isFinite(Date.parse(event.timestamp))) add(map, taiwanDay(event.timestamp)); };
  countDays(pool, totals);
  countDays(all, siteTotals);
  groups = groups.filter((group) => !isReferenceDatasetEvent(group.representative));
  let reports = 0;
  for (const group of groups) {
    add(regions, group.representative.region || "未知");
    for (const member of group.members) { reports++; if (Number.isFinite(Date.parse(member.timestamp))) add(hits, taiwanDay(member.timestamp)); }
  }
  return {
    incidents: groups.length,
    reports,
    ...scope,
    byRegion: [...regions].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count })),
    byDay: [...totals].filter(([day]) => (siteTotals.get(day) || 0) >= MIN_DAY_REPORTS).sort().slice(-31).map(([day, total]) => ({ day, count: hits.get(day) || 0, total })),
  };
}

const NEWS_DATASETS = new Set(["tw-news", "international-news", "gdelt-doc"]);
// 官方資料集（地震、警特報…），或新聞來源裡明確標為官方的機關新聞稿。
export const isOfficialRecord = (event: IntelEvent) => (event.source?.authority === "official" || (Boolean(event.source?.datasetId) && !NEWS_DATASETS.has(event.source.datasetId!))) && !isReferenceDatasetEvent(event);

/** 取前 limit 則交給 AI，但符合條件的官方資料（地震、警特報、協尋名單…）至少留 reserve 個名額：官方標題短、命中的詞少，排序會被新聞擠出去。 */
export function withOfficialSlots(events: IntelEvent[], limit = 20, reserve = 5): IntelEvent[] {
  const top = events.slice(0, limit);
  const need = reserve - top.filter(isOfficialRecord).length;
  if (need <= 0) return top;
  const extra = events.slice(limit).filter(isOfficialRecord).slice(0, need);
  // 從排名最後的新聞開始讓位，已入選的官方資料不動。
  for (let i = top.length - 1, drop = extra.length; i >= 0 && drop > 0; i--) if (!isOfficialRecord(top[i])) { top.splice(i, 1); drop--; }
  return [...top, ...extra];
}

/** 同案報導沒寫到 AI 擬的關鍵詞時會在合併前被濾掉，報導概況因此少算。
 *  只補進代表報導「直接」同案關聯、且不屬於其他群組的報導，再用原本的合併規則重算；
 *  重算後若少了原本的成員就維持原群組（不在整個範圍重新合併，避免把不相關報導串在一起）。 */
export function withIncidentNeighbors(ranked: CollapsedGroup[], pool: IntelEvent[], net: NetworkIndex): CollapsedGroup[] {
  const inPool = new Map(pool.map((event) => [event.id, event]));
  const taken = new Set(ranked.flatMap((group) => group.members.map((member) => member.id)));
  return ranked.map((group) => {
    const rep = group.representative;
    const extra = net.related(rep.id).filter((r) => r.type === "same-incident" && inPool.has(r.id) && !taken.has(r.id)).map((r) => inPool.get(r.id)!);
    if (!extra.length) return group;
    const regrouped = collapseSameIncident([rep, ...group.members.filter((m) => m.id !== rep.id), ...extra], net).find((g) => g.members.some((m) => m.id === rep.id));
    if (!regrouped || !group.members.every((m) => regrouped.members.some((r) => r.id === m.id)) || regrouped.members.length === group.members.length) return group;
    for (const member of regrouped.members) taken.add(member.id);
    return { ...regrouped, representative: rep };
  });
}

const monthDay = (timestamp: string) => { const day = taiwanDay(timestamp); return `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`; };

/** 同一事件合併後的報導概況：AI 只看得到代表報導，靠這行才能回答「後來怎麼了」「是真的嗎」。 */
export function groupNote(group: CollapsedGroup): string {
  const members = group.members.filter((e) => Number.isFinite(Date.parse(e.timestamp))).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  if (!members.length) return "";
  const official = group.members.some((e) => e.source?.authority === "official" || isOfficialRecord(e));
  const first = monthDay(members[0].timestamp), latest = members[members.length - 1];
  const span = first === monthDay(latest.timestamp) ? first : `${first}～${monthDay(latest.timestamp)}`;
  const newer = latest.id !== group.representative.id && latest.title !== group.representative.title ? `；最新：${latest.title.slice(0, 60)}（${monthDay(latest.timestamp)}）` : "";
  // 全是機關公告（氣象署特報、協尋名單…）時不是「媒體報導」，AI 會照抄成「1 家媒體報導」。
  if (group.members.every((e) => e.source?.authority === "official" || isOfficialRecord(e))) return `${group.members.length} 則官方公告；${span}${newer}`;
  // 媒體數只有國內事件會算；不明時不寫，免得 AI 把多家報導說成單一來源。
  const media = group.mediaCount ?? (group.members.length === 1 ? 1 : null);
  return `${group.members.length} 則報導${media ? `、${media} 家媒體` : ""}${official ? "，含官方" : ""}；${span}${newer}`;
}
