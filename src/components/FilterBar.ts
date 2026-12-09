import { getState, setState, type AppState } from "../store";
import { feedFor } from "../utils/feeds";
import type { IntelEvent, NewsAuthority, RiskLevel, Scope } from "../types/event";
import { esc } from "../utils/escape";
import { icon } from "./icons";
import { debounce } from "../utils/debounce";
import { VAGUE_REGIONS } from "../utils/locationLink";

export const CATS: Record<Scope, string[]> = {
  domestic: ["治安", "警政政策", "社會", "反詐", "災防", "國防", "海事", "司法判決", "消防", "採購", "協尋", "交通", "食安", "衛生", "環境", "資安", "資安政策", "能源", "水情", "經濟", "農業", "國會", "教育", "社福", "觀光", "金融", "勞動"],
  international: ["地緣政治", "災害", "資安", "金融"],
};

const renderedScope = new WeakMap<HTMLElement, Scope>();

export function regionCounts(events: IntelEvent[], scope: Scope): [string, number][] {
  const counts = new Map<string, number>();
  for (const e of events) {
    const region = (e.region ?? "").trim().replace(/^台(?=[北中南東])/, "臺");
    if (e.scope === scope && !VAGUE_REGIONS.has(region.toLowerCase())) counts.set(region, (counts.get(region) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-TW"));
}

// 訂閱目前的地區＋分類（國內才有）；內容跟著篩選更新，展開狀態不受影響。
function syncFeedSubscribe(container: HTMLElement, state: AppState): void {
  const body = container.querySelector<HTMLElement>("#feed-subscribe-body");
  if (!body) return;
  const feed = feedFor(state.region, state.category, globalThis.location?.origin ?? "");
  body.innerHTML = `<p>每 30 分鐘更新，收近 7 天「${esc(feed.label)}」的新事件${feed.fellBack ? "（這個地區或分類沒有單獨的訂閱，改訂全部）" : ""}。</p>
    <div class="feed-subscribe-row"><input id="feed-url" readonly value="${esc(feed.url)}" aria-label="訂閱網址（RSS）"><button type="button" id="feed-copy">複製網址</button></div>
    <p><a href="${esc(feed.email)}" target="_blank" rel="noopener">用 Email 收</a>：由免費服務 Feedrabbit 寄送，需在該網站填寫 email。也可以把網址貼到 Feedly、Inoreader 等 RSS 閱讀器。</p>`;
  const copy = body.querySelector?.<HTMLButtonElement>("#feed-copy");
  if (!copy) return;
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(feed.url); copy.textContent = "已複製"; }
    catch { body.querySelector<HTMLInputElement>("#feed-url")!.select(); copy.textContent = "請按 Ctrl+C 複製"; }
  };
}

export function syncFilterBar(container: HTMLElement, state: AppState, events: IntelEvent[] = []): void {
  if (renderedScope.get(container) !== state.scope) {
    renderFilterBar(container, state.scope, events);
    return;
  }
  for (const [id, value] of Object.entries({ "f-cat": state.category, "f-risk": state.minRisk,
    "f-authority": state.newsAuthority, "f-range": state.sinceDays == null ? "" : String(state.sinceDays) })) {
    const el = container.querySelector<HTMLSelectElement>(`#${id}`);
    if (el && id === "f-range" && value && !["3", "5"].includes(value) && !Array.from(el.options).some((option) => option.value === value)) {
      el.insertAdjacentHTML("beforeend", `<option value="${esc(value)}">近 ${esc(value)} 天</option>`);
    }
    if (el) el.value = value ?? "";
  }
  const region = container.querySelector<HTMLSelectElement>("#f-region");
  if (region) {
    const counts = regionCounts(events, state.scope);
    const selectedRegion = state.region?.trim().replace(/^台(?=[北中南東])/, "臺");
    if (selectedRegion && !counts.some(([name]) => name === selectedRegion)) counts.unshift([selectedRegion, 0]);
    region.innerHTML = '<option value="">全部地區</option>' + counts.map(([name, count]) =>
      `<option value="${esc(name)}">${esc(name)}（${count}）</option>`).join("");
    region.value = selectedRegion ?? "";
  }
  const input = container.querySelector<HTMLInputElement>("#f-query");
  if (input && (typeof document === "undefined" || document.activeElement !== input)) input.value = state.query ?? "";
  const chip = container.querySelector<HTMLElement>("#region-chip-slot");
  if (chip) chip.innerHTML = state.region ? `<span class="region-filter-chip" id="region-chip" aria-label="地區條件：${esc(state.region)}">${icon("map-pin")}${esc(state.region)} <button type="button" id="clear-region-btn" class="clear-region-btn" aria-label="清除地區條件">✕</button></span>` : "";
  const clear = container.querySelector<HTMLButtonElement>("#clear-region-btn");
  if (clear) clear.onclick = () => setState({ region: undefined });
  syncFeedSubscribe(container, state);
}

export function renderFilterBar(container: HTMLElement, scope: Scope, events: IntelEvent[] = []): void {
  renderedScope.set(container, scope);
  const state = { ...getState(), scope };
  const cats = CATS[scope].map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  container.innerHTML = `
    <select id="f-cat" aria-label="分類篩選"><option value="">全部分類</option>${cats}</select>
    <select id="f-region" aria-label="地區篩選"><option value="">全部地區</option></select>
    ${scope === "domestic" ? `<select id="f-authority" aria-label="警政新聞來源篩選">
      <option value="">全部警政新聞</option>
      <option value="official">官方警政新聞</option>
      <option value="media">媒體警政新聞</option>
    </select>` : ""}
    <select id="f-risk" aria-label="${scope === "domestic" ? "官方風險篩選" : "風險篩選"}">
      <option value="">${scope === "domestic" ? "官方風險：不限" : "全部風險"}</option>
      <option value="medium">中以上</option>
      <option value="high">高以上</option>
      <option value="critical">僅危急</option>
    </select>
    <select id="f-range" aria-label="時間範圍">
      <option value="3">近 3 天（72 小時）</option>
      <option value="5">近 5 天（120 小時）</option>
      <option value="">全部時間</option>
    </select>
    <div class="search-box">
      <svg class="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><line x1="16.5" y1="16.5" x2="21" y2="21"></line></svg>
      <input id="f-query" type="search" aria-label="關鍵字搜尋" placeholder="搜尋情報關鍵字…（自動帶出關聯）" value="${esc(state.query ?? "")}">
      <kbd class="search-hint" aria-hidden="true">/</kbd>
    </div>
    <span id="region-chip-slot">${state.region ? `
      <span class="region-filter-chip" id="region-chip" aria-label="地區條件：${esc(state.region)}">
        ${icon("map-pin")}${esc(state.region)}
        <button type="button" id="clear-region-btn" class="clear-region-btn" aria-label="清除地區條件" title="清除地區條件">✕</button>
      </span>
    ` : ""}</span>
    ${scope === "domestic" ? `<details class="feed-subscribe"><summary>訂閱</summary><div class="feed-subscribe-body" id="feed-subscribe-body"></div></details>` : ""}`;
  const region = container.querySelector<HTMLSelectElement>("#f-region");
  if (region) region.onchange = () => setState({ region: region.value || undefined });
  container.querySelector<HTMLSelectElement>("#f-cat")!.value = state.category ?? "";
  const authority = container.querySelector<HTMLSelectElement>("#f-authority");
  if (authority) authority.value = state.newsAuthority ?? "";
  container.querySelector<HTMLSelectElement>("#f-risk")!.value = state.minRisk ?? "";
  container.querySelector<HTMLSelectElement>("#f-range")!.value = state.sinceDays ? String(state.sinceDays) : "";
  container.querySelector<HTMLSelectElement>("#f-cat")!.onchange = (ev) =>
    setState({ category: (ev.target as HTMLSelectElement).value || undefined });
  if (authority) {
    authority.onchange = (ev) =>
      setState({ newsAuthority: ((ev.target as HTMLSelectElement).value || undefined) as NewsAuthority | undefined });
  }
  container.querySelector<HTMLSelectElement>("#f-risk")!.onchange = (ev) =>
    setState({
      minRisk: ((ev.target as HTMLSelectElement).value || undefined) as RiskLevel | undefined,
    });
  container.querySelector<HTMLSelectElement>("#f-range")!.onchange = (ev) => {
    const v = (ev.target as HTMLSelectElement).value;
    setState({ sinceDays: v ? Number(v) : undefined, day: undefined });
  };
  container.querySelector<HTMLInputElement>("#f-query")!.oninput = debounce((ev: unknown) => {
    const input = (ev as Event).target as HTMLInputElement;
    if (!input.isConnected) return;
    setState({ query: input.value.trim() || undefined });
  }, 200);
  const clearRegionBtn = container.querySelector<HTMLButtonElement>("#clear-region-btn");
  if (clearRegionBtn) {
    clearRegionBtn.onclick = () => setState({ region: undefined });
  }
  syncFilterBar(container, state, events);
}
