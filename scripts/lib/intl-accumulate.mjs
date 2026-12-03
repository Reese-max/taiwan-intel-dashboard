// 國際事件「累積式滾動視窗 + 分主題配額」挑選。
// 動機：國際原本每輪只留當輪 ≤maxEvents 並直接取代舊快照 → 數量隨單輪抓取量浮動、且全被
// 風險排序壓成高風險。改成比照國內「累積近幾天」並用分主題輪詢挑選，讓數量穩定更多、
// 主題分布更廣，也讓 medium/low 不會被高風險洗掉。

const RISK_RANK = { low: 0, medium: 1, high: 2, critical: 3 };

function ts(e) {
  const t = new Date(e?.timestamp).getTime();
  return Number.isFinite(t) ? t : 0;
}

// 顯示排序：風險高者在前，同風險時新者在前。
export function byRiskThenTime(a, b) {
  const r = (RISK_RANK[b.riskLevel] ?? 1) - (RISK_RANK[a.riskLevel] ?? 1);
  return r || ts(b) - ts(a);
}

// 主題內「風險分層比例取樣」排序：依 riskLevel 分層（層內新者先），每事件給
// 正規化名次 (層內序位+1)/層大小 → 依名次升冪、同名次高風險先。輪詢取頭時，
// 各風險層按其在池中占比存活，低風險不再因純風險排序墊底而被 cap 截斷滅絕
//（實測：生產池 >cap 時 low 被洗到 0%，觸發 audit 病態訊號）。
function stratifiedByRisk(arr) {
  const bands = new Map();
  for (const e of arr) {
    const k = e.riskLevel || "medium";
    if (!bands.has(k)) bands.set(k, []);
    bands.get(k).push(e);
  }
  const keyed = [];
  for (const band of bands.values()) {
    band.sort((a, b) => ts(b) - ts(a));
    // 名次 i/層大小（每層頭名=0）：各層頭部保證早進榜——孤例 critical 不因層小而墊底；
    // 同名次以高風險先破平。
    band.forEach((e, i) => keyed.push([i / band.length, e]));
  }
  keyed.sort(
    (a, b) => a[0] - b[0] || (RISK_RANK[b[1].riskLevel] ?? 1) - (RISK_RANK[a[1].riskLevel] ?? 1),
  );
  return keyed.map(([, e]) => e);
}

// 主題內「新聞社多樣性輪取」排序：先依 source.name 分群（無名來源併入同一群），
// 各群內部維持 stratifiedByRisk（風險分層比例取樣），再跨群 1:1 輪取。
// 避免高產量新聞社（實測：Investing.com、Scienmag 等單社百則以上）佔滿整個主題配額，
// 把 Guardian、CNN、UN News、CISA 等低產量來源洗到一則不剩。
function stratifiedBySource(arr) {
  const bySource = new Map();
  for (const e of arr) {
    const k = e?.source?.name || "";
    if (!bySource.has(k)) bySource.set(k, []);
    bySource.get(k).push(e);
  }
  if (bySource.size <= 1) return stratifiedByRisk(arr);
  const lists = [...bySource.values()].map(stratifiedByRisk);
  const out = [];
  let i = 0;
  while (lists.some((l) => l.length)) {
    const l = lists[i % lists.length];
    if (l.length) out.push(l.shift());
    i++;
  }
  return out;
}

// 分主題（category）輪詢挑選至 cap：每個主題輪流貢獻一則（同主題內依新聞社輪取、
// 各社內部風險分層比例取樣），避免單一主題（如地緣政治）或單一新聞社洗版，
// 且讓較低風險事件按占比存活。最後再依風險排序輸出。
export function selectDiverseByCategory(events, cap) {
  const list = Array.isArray(events) ? events.filter(Boolean) : [];
  if (list.length <= cap) return list.sort(byRiskThenTime);
  const groups = new Map();
  for (const e of list) {
    const k = e.category || "其他";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  }
  const lists = [...groups.values()].map(stratifiedBySource);
  const out = [];
  let i = 0;
  while (out.length < cap && lists.some((l) => l.length)) {
    const l = lists[i % lists.length];
    if (l.length) out.push(l.shift());
    i++;
  }
  return out.sort(byRiskThenTime);
}

// 累積式滾動視窗：合併本輪 fresh + 舊快照 old → 依 id 去重（fresh 優先，保留最新正規化結果）
// → 丟棄超過 retentionDays 天的事件 → 分主題挑選至 cap。
export function accumulateInternational(fresh, old, { retentionDays = 5, cap = 250, now = Date.now() } = {}) {
  const cutoff = now - retentionDays * 86400000;
  const freshList = Array.isArray(fresh) ? fresh : [];
  const oldList = Array.isArray(old) ? old : [];
  const statefulDataset = (e) => e?.source?.retentionPolicy === "stateful" && e?.source?.datasetId
    ? e.source.datasetId
    : "";
  // 官方狀態資料是完整快照：本輪有新快照時，同 dataset 的舊列不再沿用。
  const replacedStateful = new Set(freshList.map(statefulDataset).filter(Boolean));
  const byId = new Map();
  for (const e of [...freshList, ...oldList]) {
    if (!e || !e.id || byId.has(e.id)) continue;
    const datasetId = statefulDataset(e);
    if (oldList.includes(e) && datasetId && replacedStateful.has(datasetId)) continue;
    const t = new Date(e.timestamp).getTime();
    if (!datasetId && Number.isFinite(t) && t < cutoff) continue; // 滾動新聞超過保留窗即丟棄
    byId.set(e.id, e);
  }
  const stateful = [];
  const rolling = [];
  for (const event of byId.values()) (statefulDataset(event) ? stateful : rolling).push(event);
  // 狀態資料不與新聞競爭 cap；cap 僅限制滾動新聞池。
  return [...stateful, ...selectDiverseByCategory(rolling, cap)].sort(byRiskThenTime);
}
