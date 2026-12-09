export const POLICE_KNOWLEDGE_HOME_URL = "https://reese-max.github.io/taichung-police-intel/";
export const POLICE_KNOWLEDGE_NAME = "警察工作知識查詢";

const OFFICIAL_DATA_SEARCH_BASE = `${POLICE_KNOWLEDGE_HOME_URL}national/?q=`;
const MAX_QUERY_CODE_POINTS = 200;

/** 產生「查官方資料」連結；非字串或空白查詢不產生網址。空白（含全形）折疊成單一半形空格。 */
export function officialDataSearchUrl(query: unknown): string | null {
  if (typeof query !== "string") return null;
  let q = query.trim().replace(/\s+/g, " ");
  if (!q) return null;
  if (Array.from(q).length > MAX_QUERY_CODE_POINTS) {
    q = Array.from(q).slice(0, MAX_QUERY_CODE_POINTS).join("").trim();
  }
  // 控制 URL 長度，但截短後仍不送空查詢。
  if (!q) return null;
  // 只用 encodeURIComponent（space→%20），不用 URLSearchParams（會把空格變成 +）。
  return `${OFFICIAL_DATA_SEARCH_BASE}${encodeURIComponent(q)}`;
}
