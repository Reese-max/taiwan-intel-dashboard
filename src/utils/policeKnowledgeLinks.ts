import { esc } from "./escape";

export const POLICE_KNOWLEDGE_HOME_URL = "https://reese-max.github.io/taichung-police-intel/";
export const POLICE_KNOWLEDGE_NAME = "警察工作知識查詢";
export const UNIFIED_HOSTNAME = "police-knowledge.pages.dev";
export const NEWS_SITE_URL = "https://taiwan-intel-dashboard.pages.dev/";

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

export interface SharedNavItem {
  label: string;
  href: string;
  current: boolean;
}

/** 兩站共用的頁首導覽項目；統一入口下用相對路徑，其餘主機用絕對網址。本站無獨立地圖路由，地圖改用新聞網址加 #view=map 切到地圖視圖。 */
export function sharedNavItems(hostname?: unknown): SharedNavItem[] {
  if (isUnifiedHost(hostname)) {
    return [
      { label: "查詢", href: "/taichung-police-intel/national/", current: false },
      { label: "問一句", href: "/taichung-police-intel/national/#national-question", current: false },
      { label: "議會備詢", href: "/taichung-police-intel/national/?kind=council_qa", current: false },
      { label: "新聞", href: "/news", current: true },
      { label: "地圖", href: "/news#view=map", current: false },
    ];
  }
  const national = `${POLICE_KNOWLEDGE_HOME_URL}national/`;
  return [
    { label: "查詢", href: national, current: false },
    { label: "問一句", href: `${national}#national-question`, current: false },
    { label: "議會備詢", href: `${national}?kind=council_qa`, current: false },
    { label: "新聞", href: NEWS_SITE_URL, current: true },
    { label: "地圖", href: `${NEWS_SITE_URL}#view=map`, current: false },
  ];
}

/** 共用頁首導覽的 HTML：五個項目以全形「｜」分隔，同頁籤開啟（無 target），本站項目標 aria-current="page"。 */
export function sharedNavHtml(hostname?: unknown): string {
  const sep = '<span class="shared-nav-sep" aria-hidden="true">｜</span>';
  const links = sharedNavItems(hostname).map((item) =>
    item.current
      ? `<a class="shared-nav-link" href="${esc(item.href)}" aria-current="page">${esc(item.label)}</a>`
      : `<a class="shared-nav-link" href="${esc(item.href)}">${esc(item.label)}</a>`,
  );
  return `<nav class="shared-nav" aria-label="警察工作知識查詢導覽">${links.join(sep)}</nav>`;
}

/** 產生「查官方資料」連結；非字串或空白查詢不產生網址。空白（含全形）折疊成單一半形空格。 */
export function officialDataSearchUrl(query: unknown, hostname?: unknown): string | null {
  if (typeof query !== "string") return null;
  // 孤立代理字元會讓 encodeURIComponent 丟 URIError，整個列表因此無法渲染；先換成 U+FFFD。
  let q = query.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "�").trim().replace(/\s+/g, " ");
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

/** 搜尋結果旁的「同時查官方資料」連結；非字串或空白查詢回空字串。顯示文字與送出的查詢一致。 */
export function searchOfficialLinkHtml(query: unknown, hostname?: unknown): string {
  const url = officialDataSearchUrl(query, hostname);
  if (url === null) return "";
  const display = decodeURIComponent(url.slice(url.indexOf("?q=") + 3));
  return `<a class="official-data-link search-official-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="到警察工作知識查詢查議會質詢、答復、立法院議案與採購">同時查官方資料「${esc(display)}」 ↗</a>`;
}

/** 讀取網址 hash 的 q 參數（警察工作知識查詢以 #q=<encodeURIComponent 關鍵字> 連進本站，參數名不可改）。 */
export function readHashQuery(hash: unknown): string | undefined {
  if (typeof hash !== "string") return undefined;
  const rest = hash.startsWith("#") ? hash.slice(1) : hash;
  const value = new URLSearchParams(rest).get("q");
  if (value === null || !value.trim()) return undefined;
  return value;
}

/** 讀取網址 hash 的 view 參數；只有正好等於 "map" 才回 "map"，其餘一律回 undefined。 */
export function readHashView(hash: unknown): "map" | undefined {
  if (typeof hash !== "string") return undefined;
  const rest = hash.startsWith("#") ? hash.slice(1) : hash;
  return new URLSearchParams(rest).get("view") === "map" ? "map" : undefined;
}

/** 「地圖」連結指向目前同一頁時回 true，用來只切地圖、不重設篩選。 */
export function isSamePageMapNavHref(href: unknown, currentHref: unknown): boolean {
  if (typeof href !== "string" || !href) return false;
  if (typeof currentHref !== "string" || !currentHref) return false;
  try {
    const target = new URL(href, currentHref);
    const current = new URL(currentHref);
    if (target.origin !== current.origin) return false;
    const normalize = (pathname: string) => (pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname);
    if (normalize(target.pathname) !== normalize(current.pathname)) return false;
    return readHashView(target.hash) === "map";
  } catch {
    return false;
  }
}
