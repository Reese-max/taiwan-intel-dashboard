import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const DEFAULT_BASE_URL = "https://taiwan-intel-dashboard.pages.dev";
const REQUIRED_REFERENCE_DOMAINS = new Map([
  ["金融市場", "reference"],
  ["勞動／職災", "reference"],
  ["電信／網路服務", "gap"],
]);
const REMOVED_ROUTES = ["api/health", "query.html", "globe.html", "intel.html"];

function asObject(value) {
  return value && typeof value === "object" ? value : null;
}

export function validateDeploymentPayload({ provenance, domainCoverage, requiredDatasetIds = [] } = {}) {
  const errors = [];
  const prov = asObject(provenance);
  const coverage = asObject(domainCoverage);
  const sources = Array.isArray(prov?.sources) ? prov.sources : [];
  const rows = Array.isArray(coverage?.rows) ? coverage.rows : [];

  if (!prov) errors.push("provenance 不是物件");
  if (!coverage) errors.push("domain-coverage 不是物件");
  if (!prov?.generatedAt || !Number.isFinite(Date.parse(prov.generatedAt))) errors.push("provenance.generatedAt 無效");
  if (!coverage?.generatedAt || !Number.isFinite(Date.parse(coverage.generatedAt))) errors.push("domain-coverage.generatedAt 無效");
  if (!sources.length) errors.push("provenance.sources 為空");

  for (const datasetId of requiredDatasetIds) {
    const source = sources.find((item) => String(item?.datasetId || "") === String(datasetId));
    if (!source || Number(source.count || 0) < 1) errors.push(`指定來源未落地：datasetId=${datasetId}`);
    else if (source.stale === true) errors.push(`指定來源仍 stale：datasetId=${datasetId}`);
  }

  const rowByKey = new Map(rows.map((row) => [String(row?.key || ""), row]));
  for (const [key, status] of REQUIRED_REFERENCE_DOMAINS) {
    if (rowByKey.get(key)?.status !== status) errors.push(`領域狀態不符：${key} 不是 ${status}`);
  }
  return { ok: errors.length === 0, errors, sourceCount: sources.length, domainCount: rows.length };
}

export function validateRemovedRouteResponse(status) {
  return status === 404;
}

export function validateSearchResponse(status, payload) {
  return status === 200 && Array.isArray(payload?.items) && ["ok", "error"].includes(payload?.upstream);
}

async function fetchSearch(url) {
  const response = await fetch(url, { headers: { "cache-control": "no-cache" } });
  const payload = await response.json();
  if (!validateSearchResponse(response.status, payload)) throw new Error("站外搜尋端點未回傳預期的 200 JSON");
  return true;
}

async function fetchJson(url, attempts = 6) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(url, { headers: { "cache-control": "no-cache" } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await delay(5000);
    }
  }
  throw lastError;
}

async function fetchRemovedRoute(url, route, attempts = 6) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(url, { headers: { "cache-control": "no-cache" } });
      if (!validateRemovedRouteResponse(response.status)) throw new Error(`${route} 未回傳預期的 404`);
      return true;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await delay(5000);
    }
  }
  throw lastError;
}

export async function smokeDeployed({
  baseUrl = process.env.DEPLOY_BASE_URL || DEFAULT_BASE_URL,
  runId = process.env.GITHUB_RUN_ID || Date.now().toString(),
} = {}) {
  const base = String(baseUrl).replace(/\/$/, "");
  const suffix = `?smoke=${encodeURIComponent(runId)}`;
  const [provenance, domainCoverage, searchOk] = await Promise.all([
    fetchJson(`${base}/data/provenance.json${suffix}`),
    fetchJson(`${base}/data/domain-coverage.json${suffix}`),
    fetchSearch(`${base}/api/search?q=${encodeURIComponent("電信")}&days=7`),
  ]);
  const removedRouteCount = (await Promise.all(REMOVED_ROUTES.map((route) =>
    fetchRemovedRoute(`${base}/${route}?smoke=${encodeURIComponent(runId)}`, route),
  ))).length;
  const result = validateDeploymentPayload({
    provenance,
    domainCoverage,
  });
  if (!result.ok) throw new Error(result.errors.join("；"));
  return { ...result, removedRouteCount, searchOk };
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  smokeDeployed()
    .then((result) => {
      console.log(`部署後 smoke 通過：${result.sourceCount} 來源列／${result.domainCount} 領域列／${result.removedRouteCount} 個舊路由已移除`);
    })
    .catch((error) => {
      console.error(`部署後 smoke 失敗：${error.message}`);
      process.exitCode = 1;
    });
}
