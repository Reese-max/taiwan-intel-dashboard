// 正式站巡檢：資料新鮮度、每日重建不變量、官方來源停更、站外搜尋、轉發密鑰、警政新聞 feed、統一入口、統一網址、LLM 複核。 統一網址資源。
// 有失敗就以非零結束碼結束，由 workflow 的 notify job 發通知；警告只寫進 job summary。
import { setTimeout as sleep } from "node:timers/promises";
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { DEFAULT_THRESHOLDS } from "./audit-source-freshness.mjs";
import { EXPECTED_REPO, githubRequest } from "./dispatch-next-refresh.mjs";
import { DEFAULT_MAX_DATA_AGE_HOURS } from "./govintel-discovery.mjs";
import { isMainModule } from "./lib/is-main.mjs";

export const SITE = "https://taiwan-intel-dashboard.pages.dev";
export const UNIFIED_SITE = "https://police-knowledge.pages.dev";
export const RELAY = "https://video-mcp-a1.tail930e77.ts.net/gnews";
export const GOVINTEL_FEED_PATH = "/data/govintel-discovery.json";
// 對方網站（reese-max.github.io 的單一入口）要跨站讀 feed；CORS 標頭消失對方新聞頁籤會空白，要在這裡報警。
export const GOVINTEL_CORS_ORIGIN = "https://reese-max.github.io";
export const UNIFIED_PROBE_PATHS = ["/news", "/data/govintel-discovery.json"];
const MAX_AGE_MINUTES = 120; // 75 分鐘內由 refresh-watchdog 補觸發；這裡只抓真正停擺
const DAILY_MAX_HOURS = 34; // 補跑最晚 20:30Z 才派出、再約 30 分鐘跑完，真實間隔可達約 32 小時；超過 34 代表 cron 與補跑都沒發生
const DAILY_MARKER_DATASET = "tfda-noncompliant-food";
const FUTURE_TOLERANCE_MS = 5 * 60_000;
export const HEALTH_WORKFLOW = "production-health.yml";
// 管線對單一來源抓取失敗只警告、沿用舊快照（不擋部署），所以停更要在這裡報警。
// 門檻取來源自己的 maxAgeHours，但至少 6 小時，短暫的上游故障不報。
const SOURCE_OUTAGE_MIN_HOURS = 6;
export const KNOWN_OUTAGES_FILE = resolve(dirname(fileURLToPath(import.meta.url)), "../ops/known-source-outages.json");
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const GOVINTEL_FORBIDDEN_ITEM_KEYS = ["summary", "excerpt", "content", "full_text", "image", "image_url"];
export const GOVINTEL_MAX_CONTENT_AGE_HOURS = 6;

export function evaluateGovintelFeed(feed, now = Date.now()) {
  const failures = [];
  const warnings = [];
  if (feed === null || feed === undefined || typeof feed !== "object" || Array.isArray(feed)) {
    return { failures: ["警政新聞 feed 讀不到（/data/govintel-discovery.json）"], warnings };
  }
  // 比較用原始值（四捨五入只用於顯示），未來超過容忍度的時間戳視為異常。
  const ageMs = now - Date.parse(feed.generated_at);
  if (!Number.isFinite(ageMs)) failures.push("警政新聞 feed generated_at 無效");
  else if (ageMs < -FUTURE_TOLERANCE_MS) failures.push(`警政新聞 feed 時間在未來 ${Math.round(-ageMs / 60000)} 分鐘，時間戳異常`);
  else if (ageMs > MAX_AGE_MINUTES * 60000) failures.push(`警政新聞 feed ${Math.round(ageMs / 60000)} 分鐘未更新（上限 ${MAX_AGE_MINUTES} 分鐘）`);
  if (!Array.isArray(feed.items)) {
    failures.push("警政新聞 feed items 不是陣列");
  } else {
    const found = new Set();
    let flagged = 0;
    for (const item of feed.items) {
      if (item === null || typeof item !== "object") continue;
      let hit = false;
      for (const key of GOVINTEL_FORBIDDEN_ITEM_KEYS) {
        if (Object.hasOwn(item, key)) {
          found.add(key);
          hit = true;
        }
      }
      if (hit) flagged += 1;
    }
    if (found.size) {
      const keys = GOVINTEL_FORBIDDEN_ITEM_KEYS.filter((key) => found.has(key));
      failures.push(`警政新聞 feed 含不得公開的欄位 ${keys.join("、")}（${flagged} 則）`);
    }
  }
  if (feed.stale === true) {
    warnings.push(`警政新聞 feed 標示 stale（operating_state=${feed.operating_state ?? "未知"}），對方會自動隱藏`);
  }
  // 狀態欄位一致性：對方網站依 status/stale 決定自動隱藏，標成「正常」但資料矛盾或過舊要報警。
  if (feed.status !== "ok" && feed.status !== "stale") {
    failures.push(`警政新聞 feed status 無效（${JSON.stringify(feed.status ?? null)}）`);
  } else {
    if ((feed.status === "stale") !== (feed.stale === true)) {
      failures.push(`警政新聞 feed status=${feed.status} 與 stale=${String(feed.stale)} 不一致`);
    }
    if (feed.status === "ok" && Array.isArray(feed.items) && feed.items.length === 0) {
      failures.push("警政新聞 feed 沒有任何新聞卻標成正常");
    }
    if (feed.status === "ok") {
      const newestMs = Date.parse(feed.newest_observed_at);
      if (!Number.isFinite(newestMs)) {
        failures.push("警政新聞 feed 標成正常但 newest_observed_at 無效");
      } else {
        const generatedMs = Date.parse(feed.generated_at);
        if (Number.isFinite(generatedMs) && generatedMs - newestMs > DEFAULT_MAX_DATA_AGE_HOURS * 3600e3) {
          failures.push(`警政新聞 feed 標成正常但最新資料距產生時已 ${((generatedMs - newestMs) / 3600e3).toFixed(1)} 小時（上限 ${DEFAULT_MAX_DATA_AGE_HOURS} 小時）`);
        }
      }
    }
  }
  if (Array.isArray(feed.items) && feed.items.length === 0) {
    failures.push("警政新聞 feed 沒有任何新聞（對方會隱藏整個新聞區）");
  }
  if (typeof feed.newest_observed_at === "string") {
    const contentAgeMs = now - Date.parse(feed.newest_observed_at);
    if (Number.isFinite(contentAgeMs) && contentAgeMs > GOVINTEL_MAX_CONTENT_AGE_HOURS * 3600e3) {
      failures.push(`警政新聞 feed 已 ${(contentAgeMs / 3600e3).toFixed(1)} 小時沒有新內容（上限 ${GOVINTEL_MAX_CONTENT_AGE_HOURS} 小時）`);
    }
  }
  return { failures, warnings };
}

// 萬用字元 "*" 也不算數：帶 Origin 的請求回 * 時瀏覽器雖放行，但 _worker.js 預期回指定 origin，
// 且這裡要抓的是「標頭值跟約定不同」這件事本身。
export function evaluateGovintelCors(allowOrigin) {
  if (allowOrigin === GOVINTEL_CORS_ORIGIN) return [];
  if (allowOrigin === null || allowOrigin === undefined || allowOrigin === "") {
    return ["警政新聞 feed 未帶 Access-Control-Allow-Origin，reese-max.github.io 無法跨站讀取"];
  }
  return [`警政新聞 feed 的 Access-Control-Allow-Origin 是 ${allowOrigin}，應為 https://reese-max.github.io`];
}

export async function fetchGovintelCorsOrigin(fetchImpl = fetch) {
  try {
    const response = await fetchImpl(`${SITE}${GOVINTEL_FEED_PATH}`, {
      headers: { Origin: GOVINTEL_CORS_ORIGIN },
      signal: AbortSignal.timeout(30_000),
    });
    if (response.ok !== true) return null;
    return response.headers.get("access-control-allow-origin");
  } catch {
    return null;
  }
}

export function evaluateUnifiedSite(status) {
  const failures = [];
  const warnings = [];
  const { rootStatus, rootLocation, newsStatus, nationalStatus } = status ?? {};
  const label = (value) => typeof value !== "number" || !Number.isFinite(value) || value === 0 ? "連線失敗" : value;
  let validRedirect = false;
  try {
    const location = rootLocation ? new URL(rootLocation, `${UNIFIED_SITE}/`) : null;
    validRedirect = [301, 302, 303, 307, 308].includes(rootStatus)
      && location?.origin === UNIFIED_SITE && location.pathname === "/taichung-police-intel/";
  } catch {
    // Invalid Location is a failed redirect.
  }
  if (!validRedirect) failures.push(`統一網址 / 未導向 /taichung-police-intel/：${label(rootStatus)}，location：${rootLocation || "無"}`);
  if (newsStatus !== 200) failures.push(`統一網址 /news：${label(newsStatus)}`);
  if (nationalStatus !== 200) failures.push(`統一網址 /taichung-police-intel/national/：${label(nationalStatus)}`);
  return { failures, warnings };
}

export async function collectUnifiedSiteStatus({ fetchImpl = fetch } = {}) {
  const result = { rootStatus: 0, rootLocation: null, newsStatus: 0, nationalStatus: 0 };
  for (const [path, key] of [["/", "rootStatus"], ["/news", "newsStatus"], ["/taichung-police-intel/national/", "nationalStatus"]]) {
    try {
      const response = await fetchImpl(`${UNIFIED_SITE}${path}`, {
        signal: AbortSignal.timeout(30_000),
        ...(path === "/" ? { redirect: "manual" } : {}),
      });
      if (path === "/") result.rootLocation = response.headers.get("location");
      result[key] = response.status;
    } catch {
      // Keep the failed request's default and continue with the others.
    }
  }
  return result;
}

export function extractPageAssetUrls(html, pageUrl) {
  if (typeof html !== "string" || !html.trim() || typeof pageUrl !== "string" || !pageUrl.trim()) return [];
  let origin;
  try { origin = new URL(pageUrl).origin; } catch { return []; }
  const urls = new Set();
  for (const tag of html.matchAll(/<(script|link)\b[^>]*>/gi)) {
    const attributes = {};
    for (const attribute of tag[0].matchAll(/\s([^\s=/>]+)\s*=\s*(["'])(.*?)\2/g)) {
      attributes[attribute[1].toLowerCase()] = attribute[3].replace(/&amp;/g, "&");
    }
    const isScript = tag[1].toLowerCase() === "script";
    if (!isScript && !attributes.rel?.toLowerCase().split(/\s+/).some((rel) => ["stylesheet", "modulepreload", "preload"].includes(rel))) continue;
    const value = isScript ? attributes.src : attributes.href;
    if (!value) continue;
    try {
      const url = new URL(value, pageUrl);
      if (["http:", "https:"].includes(url.protocol) && url.origin === origin) urls.add(url.href);
    } catch {
      // Ignore invalid asset URLs.
    }
    if (urls.size === 10) break;
  }
  return [...urls];
}

export async function collectUnifiedAssetStatuses({ fetchImpl = fetch } = {}) {
  const pageUrl = `${UNIFIED_SITE}/news`;
  let html;
  try {
    const response = await fetchImpl(pageUrl, { signal: AbortSignal.timeout(30_000) });
    if (response.ok !== true) return null;
    html = await response.text();
  } catch {
    return null;
  }
  const results = [];
  for (const url of extractPageAssetUrls(html, pageUrl)) {
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(30_000) });
      results.push({ url, status: response.status });
      try { await response.body?.cancel?.(); } catch { /* Ignore cancellation errors. */ }
    } catch {
      results.push({ url, status: 0 });
    }
  }
  return results;
}

export function evaluateUnifiedAssets(results) {
  if (!Array.isArray(results)) return [];
  if (!results.length) return ["統一網址 /news 找不到任何站內資源（script／stylesheet），頁面可能空白"];
  const failures = [];
  for (const entry of results) {
    if (entry.status === 200) continue;
    let pathname;
    try { pathname = new URL(entry.url).pathname; } catch { pathname = entry.url; }
    const label = typeof entry.status !== "number" || Number.isNaN(entry.status) || entry.status === 0 ? "連線失敗" : `HTTP ${entry.status}`;
    failures.push(`統一網址 /news 資源 ${pathname} 回 ${label}（應為 200）`);
  }
  return failures;
}

export function evaluateUnifiedEntry(statuses) {
  const failures = [];
  const warnings = [];
  if (statuses === null || statuses === undefined || typeof statuses !== "object" || Array.isArray(statuses)) {
    return { failures: ["統一入口巡檢結果讀不到"], warnings };
  }
  for (const path of UNIFIED_PROBE_PATHS) {
    const status = statuses[path];
    if (status === 200) continue;
    const label = typeof status !== "number" || status === 0 ? "連線失敗" : `HTTP ${status}`;
    failures.push(`統一入口 ${UNIFIED_SITE}${path} 回 ${label}（應為 200）`);
  }
  return { failures, warnings };
}

// ops/known-source-outages.json：已確認、暫時無法修復的來源停更。登記後在 reviewBy（台北時間當日結束）前
// 只列警告，過期重新報警；格式錯誤直接丟例外，避免寫壞的登記檔把報警靜音。
export function parseKnownOutages(json) {
  const outages = json?.outages;
  if (json?.schemaVersion !== 1 || !Array.isArray(outages)) throw new Error("known-source-outages 格式錯誤：需要 schemaVersion 1 與 outages 陣列");
  const seen = new Set();
  return outages.map((entry, index) => {
    const { datasetId, since, reviewBy, reason } = entry || {};
    const expiresAt = DAY.test(reviewBy ?? "") ? Date.parse(`${reviewBy}T23:59:59+08:00`) : NaN;
    if (typeof datasetId !== "string" || !datasetId || seen.has(datasetId)) throw new Error(`known-source-outages 第 ${index + 1} 筆 datasetId 缺漏或重複`);
    if (!DAY.test(since ?? "") || !Number.isFinite(Date.parse(since)) || !Number.isFinite(expiresAt)) throw new Error(`known-source-outages ${datasetId} 的 since／reviewBy 須為 YYYY-MM-DD`);
    if (typeof reason !== "string" || !reason.trim()) throw new Error(`known-source-outages ${datasetId} 缺少 reason`);
    seen.add(datasetId);
    return { datasetId, since, reviewBy, reason: reason.trim(), expiresAt };
  });
}

function evaluateSourceOutages({ provenance, knownOutages, now, failures, warnings }) {
  // 以該輪產生時間為基準：整條管線停擺已由資料新鮮度報警，不在這裡把每個來源再報一次。
  const generated = Date.parse(provenance?.generatedAt);
  if (!Number.isFinite(generated)) return;
  const known = new Map((knownOutages || []).map((entry) => [entry.datasetId, entry]));
  const down = new Set();
  for (const source of Array.isArray(provenance?.sources) ? provenance.sources : []) {
    const fallback = DEFAULT_THRESHOLDS[source?.type];
    if (fallback === undefined || source.configured === false) continue;
    const limit = Math.max(Number(source.maxAgeHours) > 0 ? Number(source.maxAgeHours) : fallback, SOURCE_OUTAGE_MIN_HOURS);
    const hours = (generated - Date.parse(source.lastSuccessAt ?? "")) / 3600e3;
    if (hours <= limit) continue;
    const name = source.name || source.datasetId || "(未命名來源)";
    const age = Number.isFinite(hours) ? `已 ${hours.toFixed(1)} 小時未成功更新（上限 ${limit} 小時）` : "沒有成功更新紀錄";
    const detail = source.error ? `：${String(source.error).slice(0, 160)}` : "";
    const entry = known.get(source.datasetId);
    if (entry) down.add(entry.datasetId);
    if (entry && now <= entry.expiresAt) warnings.push(`已登記停更（${entry.reviewBy} 前複查）：${name} ${age}；${entry.reason}`);
    else if (entry) failures.push(`來源停更，登記已於 ${entry.reviewBy} 到期：${name} ${age}${detail}`);
    else failures.push(`來源停更：${name} ${age}${detail}`);
  }
  for (const entry of known.values()) {
    if (!down.has(entry.datasetId)) warnings.push(`${entry.datasetId} 已恢復或不在本期來源，請從 ops/known-source-outages.json 移除登記`);
  }
}

// GitHub 的排程事件在這個 repo 大多被延遲或丟棄（2026-11-29：每 15 分鐘的備援檢查 13 小時只觸發 3 次），
// 而 GITHUB_TOKEN 接力啟動的資料更新完成時不會引發 workflow_run（同日實測：只有 push 啟動的那輪有觸發）。
// 所以由「更新資料並部署」每輪結束時呼叫 --dispatch，輪到時以 workflow_dispatch 觸發巡檢。
// 每 2 小時輪到一次，以該輪資料更新的建立時間分桶（接力間隔固定 30 分鐘，比完成時間穩定）；讀不到時間就照常巡檢。
export function isHealthTurn(updateCreatedAt) {
  const created = Date.parse(updateCreatedAt ?? "");
  return !Number.isFinite(created) || Math.floor(created / (30 * 60_000)) % 4 === 0;
}

export async function dispatchHealthCheck({
  token = process.env.GITHUB_TOKEN,
  repository = process.env.GITHUB_REPOSITORY,
  runId = Number(process.env.GITHUB_RUN_ID),
  fetchImpl = fetch,
  sleepImpl = sleep,
} = {}) {
  if (repository !== EXPECTED_REPO || !token || !Number.isInteger(runId) || runId <= 0) {
    throw new Error("health dispatch requires the expected repository, run ID and GITHUB_TOKEN");
  }
  const apiBase = `https://api.github.com/repos/${repository}`;
  const current = await (await githubRequest(`${apiBase}/actions/runs/${runId}`, { token, fetchImpl, sleepImpl })).json();
  if (Number(current.id) !== runId) throw new Error("current workflow run ID mismatch");
  if (!isHealthTurn(current.created_at)) return { action: "skip", reason: "not-this-turn" };
  const response = await githubRequest(`${apiBase}/actions/workflows/${HEALTH_WORKFLOW}/dispatches`, {
    token,
    fetchImpl,
    sleepImpl,
    method: "POST",
    body: { ref: "main" },
  });
  if (response.status !== 204) throw new Error(`unexpected dispatch response HTTP ${response.status}`);
  return { action: "dispatch" };
}

export function evaluateProductionHealth({ provenance, searchUpstreams, relayStatus, relayError, knownOutages = [], govintelFeed, unifiedStatuses, unifiedSite, now = Date.now() }) {
  const failures = [];
  const warnings = [];
  // 比較用原始值（四捨五入只用於顯示），未來超過容忍度的時間戳視為異常（與 refresh-watchdog 相同 5 分鐘）。
  const generated = Date.parse(provenance?.generatedAt);
  const ageMs = now - generated;
  if (!Number.isFinite(ageMs)) failures.push("正式站資料時間不明（讀不到 provenance 或格式錯誤）");
  else if (ageMs < -FUTURE_TOLERANCE_MS) failures.push(`正式站資料時間在未來 ${Math.round(-ageMs / 60000)} 分鐘，時間戳異常`);
  else if (ageMs > MAX_AGE_MINUTES * 60000) failures.push(`正式站資料 ${Math.round(ageMs / 60000)} 分鐘未更新（上限 ${MAX_AGE_MINUTES} 分鐘）`);
  const sources = Array.isArray(provenance?.sources) ? provenance.sources : [];
  const attempted = Date.parse(sources.find((s) => s?.datasetId === DAILY_MARKER_DATASET)?.lastAttemptAt ?? "");
  const dailyMs = now - attempted;
  evaluateSourceOutages({ provenance, knownOutages, now, failures, warnings });
  if (!Number.isFinite(dailyMs)) failures.push("每日重建時間不明（找不到 TFDA lastAttemptAt）");
  else if (dailyMs < -FUTURE_TOLERANCE_MS) failures.push(`每日重建時間在未來 ${(-dailyMs / 3600e3).toFixed(1)} 小時，時間戳異常`);
  else if (dailyMs > DAILY_MAX_HOURS * 3600e3) {
    failures.push(`每日重建 ${(dailyMs / 3600e3).toFixed(1)} 小時未執行（上限 ${DAILY_MAX_HOURS} 小時；cron 與接力補跑都沒發生）`);
  }
  const okSearches = (searchUpstreams || []).filter((u) => u === "ok").length;
  if (!okSearches) failures.push(`站外搜尋全部失敗：${JSON.stringify(searchUpstreams)}`);
  else if (okSearches < (searchUpstreams || []).length) warnings.push(`站外搜尋部分失敗：${JSON.stringify(searchUpstreams)}`);
  // 站外搜尋走同一條轉發：同輪有搜尋成功就代表轉發活著，單次連不上（狀態 0）只列警告；真的回了 401 以外的狀態一律算失敗。
  const relayReason = relayError ? `（${relayError}）` : "";
  if (relayStatus === 0 && okSearches) warnings.push(`轉發服務連線失敗${relayReason}，但同輪站外搜尋有成功；本輪無法確認密鑰檢查是否有效`);
  else if (relayStatus !== 401) failures.push(`轉發服務不帶密鑰應回 401，實際 ${relayStatus || `連線失敗${relayReason}`}`);
  if (govintelFeed !== undefined) {
    const feedResult = evaluateGovintelFeed(govintelFeed, now);
    failures.push(...feedResult.failures);
    warnings.push(...feedResult.warnings);
  }
  if (unifiedSite !== undefined) {
    const unifiedSiteResult = evaluateUnifiedSite(unifiedSite);
    failures.push(...unifiedSiteResult.failures);
    warnings.push(...unifiedSiteResult.warnings);
  }
  if (unifiedStatuses !== undefined) {
    const unifiedResult = evaluateUnifiedEntry(unifiedStatuses);
    failures.push(...unifiedResult.failures);
    warnings.push(...unifiedResult.warnings);
  }
  const gate = provenance?.pipeline?.twnews?.llmGate || {};
  if (gate.failedBatches > 0 || gate.skippedBatches > 0) {
    warnings.push(`LLM 複核 failedBatches=${gate.failedBatches} skippedBatches=${gate.skippedBatches}（該批照規則保留）`);
  }
  return { ok: failures.length === 0, failures, warnings };
}

// fetch 把真正原因包在 cause（ETIMEDOUT、ENOTFOUND、ECONNREFUSED、憑證錯誤等）；只取代碼，不印可能含網址的訊息。
export function fetchErrorCode(error) {
  if (error?.name === "TimeoutError" || error?.name === "AbortError") return "timeout";
  const cause = error?.cause;
  return String(cause?.code || cause?.errors?.find((e) => e?.code)?.code || error?.code || cause?.name || error?.name || "unknown");
}

export async function probeRelay({ fetchImpl = fetch } = {}) {
  try {
    const response = await fetchImpl(`${RELAY}?${new URLSearchParams({ q: "詐騙", days: "7" })}`, { signal: AbortSignal.timeout(30_000) });
    response.body?.cancel().catch(() => {});
    return { status: response.status };
  } catch (error) {
    return { status: 0, error: fetchErrorCode(error) };
  }
}

// 回傳 "ok" 或 "error:<原因>"：原因取 Worker 的 upstreamDetail（例如 timeout、HTTP 502），連不到 Worker 時取連線錯誤代碼。
export async function probeSearch(query, { fetchImpl = fetch } = {}) {
  try {
    const response = await fetchImpl(`${SITE}/api/search?${new URLSearchParams({ q: query, days: "7" })}`, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) return `error:site HTTP ${response.status}`;
    const { upstream, upstreamDetail } = await response.json();
    if (upstream === "ok") return "ok";
    return `error:${String(upstreamDetail || "unknown").replace(/https?:\/\/\S+/gi, "[url]").slice(0, 80)}`;
  } catch (error) {
    return `error:site ${fetchErrorCode(error)}`;
  }
}

async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${url} HTTP ${response.status}`);
  return response.json();
}

async function main() {
  const provenance = await fetchJson(`${SITE}/data/provenance.json`).catch(() => null);
  const searchUpstreams = [];
  for (const [i, q] of ["詐騙", "車禍"].entries()) {
    if (i) await sleep(31_000); // 間隔避免自造限流
    searchUpstreams.push(await probeSearch(q));
  }
  const relay = await probeRelay();
  const knownOutages = parseKnownOutages(JSON.parse(readFileSync(KNOWN_OUTAGES_FILE, "utf8")));
  const govintelFeed = await fetchJson(`${SITE}${GOVINTEL_FEED_PATH}`).catch(() => null);
  const unifiedSite = await collectUnifiedSiteStatus();
  const unifiedStatuses = {};
  for (const path of UNIFIED_PROBE_PATHS) {
    unifiedStatuses[path] = await fetch(`${UNIFIED_SITE}${path}`, { signal: AbortSignal.timeout(30_000) })
      .then((response) => {
        response.body?.cancel();
        return response.status;
      })
      .catch(() => 0);
  }
  const result = evaluateProductionHealth({ provenance, searchUpstreams, relayStatus: relay.status, relayError: relay.error, knownOutages, govintelFeed, unifiedStatuses, unifiedSite });
  const corsFailures = evaluateGovintelCors(await fetchGovintelCorsOrigin());
  if (corsFailures.length) {
    result.failures.push(...corsFailures);
    result.ok = false;
  }
  const assetFailures = evaluateUnifiedAssets(await collectUnifiedAssetStatuses());
  if (assetFailures.length) {
    result.failures.push(...assetFailures);
    result.ok = false;
  }
  const lines = [
    `## 正式站巡檢：${result.ok ? "正常" : "異常"}`,
    ...result.failures.map((f) => `- ❌ ${f}`),
    ...result.warnings.map((w) => `- ⚠️ ${w}`),
  ];
  console.log(lines.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
  if (!result.ok) process.exitCode = 1;
}

if (isMainModule(import.meta.url)) {
  const dispatch = process.argv.includes("--dispatch");
  (dispatch ? dispatchHealthCheck().then((result) => console.log(`HEALTH_DISPATCH ${JSON.stringify(result)}`)) : main()).catch((error) => {
    console.error(`PRODUCTION_HEALTH_ERROR ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
