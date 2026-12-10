import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isReferenceEvent } from "./event-contract.mjs";

// 訂閱網址（RSS）：每次 build 依「縣市 × 類別」預先產生靜態檔，由 CDN 直接提供。
// 不在 Worker 即時產生：解析 domestic.json 要 30–60ms CPU，超過免費方案每次 10ms 的上限。
// 檔名用 ASCII 代碼；清單固定不隨資料變動，訂閱過的網址才不會某天變成 404。
// 清單放在 src/data/feed-catalog.json，網頁組訂閱網址時用同一份。
const catalog = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../src/data/feed-catalog.json"), "utf8"));
export const FEED_REGIONS = catalog.regions;
export const FEED_CATEGORIES = catalog.categories;

const FEED_DAYS = 7;
const FEED_ITEMS = 30;
const xml = (value) => String(value).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);

// 與網頁篩選（src/data/loader.ts filterEvents）同一套地區比對：台／臺、帶區名的「臺北市中正區」都算臺北市。
const inRegion = (value, region) => {
  const r = String(value || "").trim().replace(/^台(?=[北中南東])/, "臺");
  return Boolean(r) && (r === region || r.includes(region) || region.includes(r));
};

/** 回傳 { "feeds/<region>-<category>.xml": xml 字串 }，每個組合都有檔案（沒有事件時是空的 feed）。 */
export function buildFeeds(events, { site, now = Date.now() }) {
  const recent = events
    // 參考資料（空品測站每小時值等）不是事件，會塞滿 30 則名額。
    .filter((e) => { const t = Date.parse(e?.timestamp); return Number.isFinite(t) && t >= now - FEED_DAYS * 86400000 && t <= now + 86400000 && !isReferenceEvent(e); })
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  const out = {};
  for (const [regionSlug, region] of FEED_REGIONS) {
    for (const [categorySlug, category] of FEED_CATEGORIES) {
      const seen = new Set();
      const items = recent.filter((e) => {
        if ((region && !inRegion(e.region, region)) || (category && e.category !== category)) return false;
        const key = String(e.title || "").split(/\s[|｜-]\s/)[0].replace(/\s+/g, ""); // 去掉「 | 鏡週刊 - LINE TODAY」這類媒體尾綴
        if (!key || seen.has(key)) return false; // 同標題的轉載只留最新一則
        seen.add(key);
        return true;
      }).slice(0, FEED_ITEMS);
      const label = [region || "全台", category || "全部類別"].join("・");
      const page = `${site}/#${new URLSearchParams({ scope: "domestic", ...(region ? { region } : {}), ...(category ? { category } : {}) })}`;
      const body = items.map((e) => `<item><title>${xml(e.title)}</title><link>${xml(`${site}/#scope=domestic&focus=${encodeURIComponent(e.id)}`)}</link><guid isPermaLink="false">${xml(e.id)}</guid><pubDate>${new Date(e.timestamp).toUTCString()}</pubDate><category>${xml(e.category || "")}</category><description>${xml(`${e.summary && e.summary !== e.title ? `${e.summary}\n` : ""}來源：${e.source?.name || "未提供"}${e.region ? `｜地區：${e.region}` : ""}`)}</description></item>`).join("");
      out[`feeds/${regionSlug}-${categorySlug}.xml`] = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${xml(`警察工作知識查詢｜新聞：${label}`)}</title><link>${xml(page)}</link><description>${xml(`近 ${FEED_DAYS} 天站內收錄的${label}事件，每 30 分鐘更新`)}</description><language>zh-TW</language><lastBuildDate>${new Date(now).toUTCString()}</lastBuildDate>${body}</channel></rss>`;
    }
  }
  return out;
}
