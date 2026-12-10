import { esc } from "./escape";

export const POLICE_KNOWLEDGE_HOME_URL = "https://reese-max.github.io/taichung-police-intel/";
export const POLICE_KNOWLEDGE_NAME = "警察工作知識查詢";
export const UNIFIED_HOSTNAME = "police-knowledge.pages.dev";

const OFFICIAL_DATA_SEARCH_BASE = `${POLICE_KNOWLEDGE_HOME_URL}national/?q=`;
const UNIFIED_HOME_BASE = "/taichung-police-intel/";
const UNIFIED_OFFICIAL_DATA_SEARCH_BASE = `${UNIFIED_HOME_BASE}national/?q=`;
const MAX_QUERY_CODE_POINTS = 200;

/** 統一入口主機（含 Cloudflare preview 子網域）時回 true；Node 無 location 時回 false。 */
export function isUnifiedHost(hostname?: unknown): boolean {
  const host =
    hostname === undefined
      ? typeof globalThis.location !== "undefined"
        ? globalThis.location.hostname
        : undefined
      : hostname;
  if (typeof host !== "string" || !host) return false;
  const h = host.toLowerCase();
  return h === UNIFIED_HOSTNAME || h.endsWith(`.${UNIFIED_HOSTNAME}`);
}

/** 統一入口下回站內相對路徑，其餘主機回 GitHub Pages 絕對網址。 */
export function policeKnowledgeHomeUrl(hostname?: unknown): string {
  return isUnifiedHost(hostname) ? UNIFIED_HOME_BASE : POLICE_KNOWLEDGE_HOME_URL;
}

/** 頁首回警察工作知識查詢的連結；統一入口下用相對路徑，其餘主機用 GitHub Pages 絕對網址。 */
export function policeKnowledgeHomeLinkHtml(hostname?: unknown): string {
  return `<a class="police-knowledge-home" href="${esc(policeKnowledgeHomeUrl(hostname))}" rel="noopener">${esc(POLICE_KNOWLEDGE_NAME)}</a>`;
}

/** 產生「查官方資料」連結；非字串或空白查詢不產生網址。空白（含全形）折疊成單一半形空格。 */
export function officialDataSearchUrl(query: unknown, hostname?: unknown): string | null {
  if (typeof query !== "string") return null;
  let q = query.trim().replace(/\s+/g, " ");
  if (!q) return null;
  if (Array.from(q).length > MAX_QUERY_CODE_POINTS) {
    q = Array.from(q).slice(0, MAX_QUERY_CODE_POINTS).join("").trim();
  }
  // 控制 URL 長度，但截短後仍不送空查詢。
  if (!q) return null;
  const base = isUnifiedHost(hostname) ? UNIFIED_OFFICIAL_DATA_SEARCH_BASE : OFFICIAL_DATA_SEARCH_BASE;
  // 只用 encodeURIComponent（space→%20），不用 URLSearchParams（會把空格變成 +）。
  return `${base}${encodeURIComponent(q)}`;
}

/** 搜尋結果旁的「查官方資料」連結；非字串或空白查詢回空字串。顯示文字與送出的查詢一致。 */
export function searchOfficialLinkHtml(query: unknown, hostname?: unknown): string {
  const url = officialDataSearchUrl(query, hostname);
  if (url === null) return "";
  const display = decodeURIComponent(url.slice(url.indexOf("?q=") + 3));
  return `<a class="official-data-link search-official-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="到警察工作知識查詢查議會質詢、答復、立法院議案與採購">查官方資料「${esc(display)}」 ↗</a>`;
}

/** 讀取網址 hash 的 q 參數（警察工作知識查詢以 #q=<encodeURIComponent 關鍵字> 連進本站，參數名不可改）。 */
export function readHashQuery(hash: unknown): string | undefined {
  if (typeof hash !== "string") return undefined;
  const rest = hash.startsWith("#") ? hash.slice(1) : hash;
  const value = new URLSearchParams(rest).get("q");
  if (value === null || !value.trim()) return undefined;
  return value;
}
