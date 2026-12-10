import type { IntelEvent } from "../types/event";
import { candidateSourceLabel, type CorroborationResult } from "../utils/corroboration";
import { riskBadge } from "./RiskBadge";
import { icon } from "./icons";
import { esc, stripHtml } from "../utils/escape";
import { getActionDecision } from "../utils/actionDecision";
import { locationSearchLink, VAGUE_REGIONS } from "../utils/locationLink";
import { isValidCoordinate, locationPrecisionLabel, locationRoleLabel } from "../utils/geoPolicy";
import { hasEventRisk, isElevatedRisk } from "../utils/eventRisk";
import { officialDataSearchUrl } from "../utils/policeKnowledgeLinks";

export interface RelationChip {
  label: string;
  why: string;
}

export function fmtDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("zh-TW", { hour12: false });
}

function sourceTypeLabel(type: IntelEvent["source"]["type"]): string {
  switch (type) {
    case "gov-open-data":
      return "開放資料";
    case "news-rss":
      return "新聞／RSS";
    case "cwa":
      return "中央氣象署";
    case "manual":
      return "人工彙整";
  }
}

export function sourceDisplayName(e: IntelEvent): string {
  if (e.source.publisherName) return e.source.publisherName;
  if (e.source.aggregatorName) return `${e.source.aggregatorName} 聚合`;
  return e.source.name;
}

function sourceChain(e: IntelEvent): string {
  const bits = [`來源：${sourceDisplayName(e)}`];
  if (e.source.aggregatorName) bits.push(`經由：${e.source.aggregatorName}`);
  if (e.source.sourceConfidence === "aggregated") bits.push("聚合來源，請點開原文確認");
  return bits.join("｜");
}

// 比對用：去掉空白、標點與符號（含「|」「-」），大小寫與全半形統一。
function compareKey(text: string): string {
  return text.normalize("NFKC").replace(/[\s\p{P}\p{S}]/gu, "").toLowerCase();
}

// 摘要與標題相同、或只是「標題＋來源名」時不重複顯示：兩者的字都已在卡片上（標題與底部來源連結）。
export function isRedundantSummary(title: string, summary: string, sourceName: string): boolean {
  const t = compareKey(title);
  const s = compareKey(summary);
  if (s === t) return true;
  return t.length > 0 && s.startsWith(t) && s.slice(t.length) === compareKey(sourceName);
}

function decisionPanel(e: IntelEvent, corroboration?: CorroborationResult): string {
  const decision = getActionDecision(e, corroboration);
  const items = [
    `<span><b>影響</b>${esc(decision.impact)}</span>`,
    `<span><b>建議</b>${esc(decision.recommendation)}</span>`,
    `<span><b>狀態</b>${esc(decision.status)}</span>`,
  ];
  return `<div class="event-decision" aria-label="行動判斷">${items.join("")}</div>`;
}

function eventContext(e: IntelEvent, showRisk: boolean): string {
  const verifyParts = [
    `<span><b>資料時間</b>${esc(fmtDate(e.timestamp))}</span>`,
    `<span><b>擷取時間</b>${esc(fmtDate(e.source.fetchedAt))}</span>`,
    `<span><b>來源型態</b>${esc(sourceTypeLabel(e.source.type))}</span>`,
  ];
  if (e.source.aggregatorName)
    verifyParts.push(`<span class="ctx-aggregator"><b>經由</b>${esc(e.source.aggregatorName)}</span>`);
  if (e.locationPrecision)
    verifyParts.push(`<span class="ctx-location"><b>定位</b>${esc(locationPrecisionLabel(e.locationPrecision))}</span>`);
  if (e.locationRole)
    verifyParts.push(`<span class="ctx-location-role"><b>地點角色</b>${esc(locationRoleLabel(e.locationRole))}</span>`);
  if (e.locationSourceBasis)
    verifyParts.push(`<span class="ctx-location-basis"><b>定位依據</b>${esc(e.locationSourceBasis)}</span>`);
  if (showRisk && e.riskBasis)
    verifyParts.push(`<span class="ctx-risk-basis"><b>分級依據</b>${esc(e.riskBasis)}</span>`);

  const rawParts = [];
  if (e.source.datasetId) rawParts.push(`<span><b>資料集</b>${esc(e.source.datasetId)}</span>`);
  if (e.source.recordRef) rawParts.push(`<span class="ctx-wide"><b>原始編號</b>${esc(e.source.recordRef)}</span>`);
  if (e.source.query) rawParts.push(`<span class="ctx-query" title="${esc(e.source.query)}"><b>查詢</b>可重現查詢</span>`);

  const rawSection = rawParts.length
    ? `<div class="event-context-group">
        <b class="event-context-heading">原始資料</b>
        <div class="event-context-body">${rawParts.join("")}</div>
      </div>`
    : "";
  return `<details class="event-context event-verify" aria-label="完整脈絡：查證依據與原始資料">
    <summary><strong>查證依據</strong><span>${verifyParts.length + rawParts.length} 項</span></summary>
    <div class="event-context-group">
      <b class="event-context-heading">查證依據</b>
      <div class="event-context-body">${verifyParts.join("")}</div>
    </div>
    ${rawSection}
  </details>`;
}

function temporalBadge(temporal: IntelEvent["temporal"], timestamp?: string): string {
  if (temporal === "historical") return `<span class="temporal-badge temporal-historical">${esc("歷史資料")}</span>`;
  if (temporal === "judicial") return `<span class="temporal-badge temporal-judicial">${esc("司法結果")}</span>`;
  if (timestamp) {
    const t = Date.parse(timestamp);
    if (Number.isFinite(t) && t > Date.now()) {
      return `<span class="temporal-badge temporal-future" title="預警或未來生效資料">${esc("預警資料")}</span>`;
    }
  }
  return "";
}

export function eventCard(
  e: IntelEvent,
  relatedCount = 0,
  relation?: RelationChip,
  corroboration?: CorroborationResult,
  extraHeaderHtml = "",
): string {
  const time = fmtDate(e.timestamp);
  const fetched = fmtDate(e.source.fetchedAt);
  // url 與 recordRef 相同時 build-static 會省略 url（剝肥），故 fallback 至 recordRef。
  const linkUrl = e.source.url ?? e.source.recordRef;
  const displaySource = sourceDisplayName(e);
  const src =
    linkUrl && /^https?:\/\//.test(linkUrl)
      ? `<a class="src-link" href="${esc(linkUrl)}" target="_blank" rel="noopener" title="${esc(sourceChain(e))}">↗ ${esc(displaySource)}</a>`
      : `<span class="src-link src-none" title="無原始連結">${esc(displaySource)}（無原始連結）</span>`;
  const ref = e.source.recordRef
    ? `<span class="ref" title="原始識別">編號 ${esc(e.source.recordRef)}</span>`
    : "";
  const officialUrl = e.scope === "domestic" ? officialDataSearchUrl(e.title) : null;
  const officialLink = officialUrl
    ? `<a class="official-data-link src-link" href="${esc(officialUrl)}" target="_blank" rel="noopener noreferrer" title="到警察工作知識查詢查議會質詢、答復、立法院議案與採購">查官方資料 ↗</a>`
    : "";
  // 情報網：有相連事件時顯示可點按鈕，點擊聚焦該事件的關聯網。
  const rel =
    relatedCount > 0
      ? `<button type="button" class="rel-link" data-rel="${esc(e.id)}" title="顯示與此情報相關聯的事件">${icon("link")}關聯 ${relatedCount}</button>`
      : "";
  const relationChip = relation
    ? `<span class="rel-chip" title="${esc(relation.why)}">${esc(relation.label)}：${esc(relation.why)}</span>`
    : "";
  const showRisk = hasEventRisk(e);
  const candidateLabel = candidateSourceLabel(corroboration);
  const corroborationChip = candidateLabel
    ? `<span class="channel-chip candidate-source-note" title="來源標記與收錄管道只供探索，不代表獨立證據或完成查證。">${esc(candidateLabel)}</span>`
    : showRisk && corroboration?.sources === 1 && isElevatedRisk(e)
      ? `<span class="single-source-note" title="${esc("目前僅見單一來源，需人工查證")}">${esc("單一來源·待查證")}</span>`
      : "";
  const temporal = temporalBadge(e.temporal, e.timestamp);
  const canLocateOnPage = isValidCoordinate(e.lat, e.lng) && e.locationPrecision !== "global";
  const locateBtn = canLocateOnPage
    ? `<button type="button" class="card-loc-action locate-on-page-btn" data-locate="${esc(e.id)}" title="在地圖上定位並標示此事件">${icon("map-pin")}本頁定位</button>`
    : "";

  const reg = typeof e.region === "string" ? e.region.trim() : "";
  const canFilterRegion = reg && !VAGUE_REGIONS.has(reg.toLowerCase()) && reg.length <= 160;
  const regionBtn = canFilterRegion
    ? `<button type="button" class="card-loc-action filter-region-btn" data-filter-region="${esc(reg)}" title="查看「${esc(reg)}」相關情報">${icon("search")}查看此區新聞</button>`
    : "";

  const summaryText = stripHtml(e.summary);
  const summaryHtml = isRedundantSummary(e.title, summaryText, displaySource)
    ? ""
    : `<p class="summary">${esc(summaryText)}</p>`;

  const location = locationSearchLink(e);
  const locationHtml = location
    ? `<a class="location-link src-link" href="${esc(location.href)}" target="_blank" rel="noopener noreferrer" title="${esc(location.description)}">↗ ${esc(location.label)}</a>`
    : "";
  return `
    <article class="event-card" data-id="${esc(e.id)}">
      <header>${showRisk ? riskBadge(e.riskLevel) + " " : ""}<span class="cat">${esc(e.category)}</span>${temporal}
        <span class="region">${esc(e.region)}</span>${locateBtn}${regionBtn}${locationHtml}${relationChip}${corroborationChip}${extraHeaderHtml}${rel}</header>
      <h3>${esc(e.title)}</h3>
      ${summaryHtml}
      ${showRisk ? decisionPanel(e, corroboration) : ""}
      ${eventContext(e, showRisk)}
      <footer>
        <time>${esc(time)}</time>
        ${src}
        ${officialLink}
        ${ref}
        <span class="fetched" title="抓取時間">擷取於 ${esc(fetched)}</span>
      </footer>
    </article>`;
}
