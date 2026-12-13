// Production build via esbuild CLI (workaround: vite/rollup AND esbuild JS-API crash
// on Node 25 — exit 9 / 0xC0000409. esbuild CLI mode works fine).
// 產出可部署的 dist/：bundle + index.html + data 快照。
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  copyFileSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  statSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { brotliCompressSync, constants as zlibConstants } from "node:zlib";
import { emptyDirContents } from "./lib/fs-safe.mjs";
import { minifyOrCopyJson } from "./lib/minify-json.mjs";
import { buildCohortManifest, writeCohortManifest } from "./lib/manifest.mjs";
import { isValidCoordinate } from "./lib/geo-policy.mjs";
import { CURATED_LEDGER_REL_PATH, loadCurationLedger, resolveCurationLedger } from "./lib/curation-ledger.mjs";
import { isNewsLikeEvent } from "./lib/correlate.mjs";
import { previewSnapshotContext } from "./prepare-preview-data.mjs";
import { trimPoliceHourlyRecent } from "./lib/police-hourly-history.mjs";
import { trimNetwork } from "./lib/trim-network.mjs";
import { buildFeeds } from "./lib/feeds.mjs";

const OUT = "dist";
if (process.env.BUILD_STATIC_OUT && resolve(process.env.BUILD_STATIC_OUT) !== resolve(OUT)) {
  throw new Error("BUILD_STATIC_OUT 只能指定專用產物目錄 dist");
}
// BUILD_DATA_DIR 供 build 協調器（乾淨 checkout 的合成輸入）覆寫，預設不變。
const DATA_DIR = process.env.BUILD_DATA_DIR ? resolve(process.env.BUILD_DATA_DIR) : "public/data";
if (existsSync(OUT)) emptyDirContents(OUT);
mkdirSync(`${OUT}/assets`, { recursive: true });

// 直接呼叫 esbuild 原生 binary（非 JS API、非 npx）：
//  - JS API 在 Node 25 會 crash（exit 9）
//  - npx 在某些 shell 不在 PATH（exit 127）
//  - execFileSync 不經 shell，免 PATH/引號問題
const isWin = process.platform === "win32";
const ext = isWin ? ".exe" : "";
const ESBUILD_CANDIDATES = [
  `node_modules/@esbuild/${process.platform}-${process.arch}/bin/esbuild${ext}`,
  `node_modules/@esbuild/${process.platform}-${process.arch}/esbuild${ext}`,
  `node_modules/esbuild/bin/esbuild`,
  `node_modules/.bin/esbuild${ext}`,
];
const esbuild = ESBUILD_CANDIDATES.find((p) => existsSync(p)) || "esbuild";
execFileSync(
  esbuild,
  [
    "src/main.ts",
    "--bundle",
    "--minify",
    "--format=esm",
    "--splitting", // 動態 import（Leaflet）切出獨立 chunk，縮減 main.js 初始體積
    `--outdir=${OUT}/assets`,
    "--loader:.png=dataurl",
  ],
  { stdio: "inherit" },
);

function assetVersion(name) {
  return createHash("sha256").update(readFileSync(`${OUT}/assets/${name}`)).digest("hex").slice(0, 12);
}

// 複製資料快照。domestic/international：剝掉前端用不到的 aiEntities/aiTopic（僅供
// build-network 關聯用，已先跑完）並壓掉縮排，縮減前端 payload；其餘原樣複製。
mkdirSync(`${OUT}/data`, { recursive: true });
// 前端 payload 剝肥：除 aiEntities/aiTopic（僅供 build-network）外，
//  - source.query：每事件重複存的 GN 查詢字串（per-source 相同、佔 ~13%），來源級資訊已在 provenance/SourcePanel。
//  - source.url：99.7% 與 recordRef 相同（佔 ~20%），相同則省略，前端 fallback 至 recordRef；少數 gov（url≠ref）才保留。
// 兩刀約省 domestic 三分之一體積。前端（EventCard）已對缺欄位 fallback。
function trimEvent(e) {
  const { aiEntities, aiTopic, ...rest } = e;
  if (rest.source && typeof rest.source === "object") {
    const { query, url, aggregatorUrl, publisherUrl, ...src } = rest.source;
    if (url && url !== src.recordRef) src.url = url; // 與 recordRef 不同才保留
    rest.source = src;
  }
  return rest;
}
// 地圖 first-paint 精簡點：只取「可定位」事件、只留地圖渲染與 filterEvents 所需欄位
// （捨 recordRef/AI 等詳情專用欄），讓地圖不必等完整 <scope>.json 即可先繪標點。
function isLocated(e) {
  return isValidCoordinate(e.lat, e.lng) && e.locationPrecision !== "global";
}
function mapTrim(e) {
  const s = e.source && typeof e.source === "object" ? e.source : {};
  return {
    id: e.id,
    title: e.title,
    region: e.region,
    lat: e.lat,
    lng: e.lng,
    locationPrecision: e.locationPrecision,
    ...(e.locationRole ? { locationRole: e.locationRole } : {}),
    ...(e.locationMethod ? { locationMethod: e.locationMethod } : {}),
    ...(e.locationSourceBasis ? { locationSourceBasis: e.locationSourceBasis } : {}),
    timestamp: e.timestamp,
    category: e.category,
    scope: e.scope,
    riskLevel: e.riskLevel,
    source: {
      name: s.name,
      publisherName: s.publisherName,
      aggregatorName: s.aggregatorName,
      sourceConfidence: s.sourceConfidence,
    },
  };
}
const TRIM_FIELDS = new Set(["domestic.json", "international.json"]);
const curation = loadCurationLedger(CURATED_LEDGER_REL_PATH);
for (const f of readdirSync(DATA_DIR)) {
  // 衍生 map 與 head 由本輪事件產生，不能再被輸入中的舊投影覆蓋。
  if (
    f === "domestic.map.json" ||
    f === "international.map.json" ||
    f === "domestic.head.json" ||
    f === "international.head.json" ||
    (f === "police-hourly-recent.json" && existsSync(join(DATA_DIR, "police-hourly-history.json")))
  )
    continue;
  if (TRIM_FIELDS.has(f)) {
    const arr = JSON.parse(readFileSync(join(DATA_DIR, f), "utf8"));
    const scope = f.replace(/\.json$/, "");
    // 在剝除 AI 證據前驗證原始快照；更正只寫入 dist，供兩個 UI 與 first-paint 地圖共用。
    const patches = resolveCurationLedger(curation, Array.isArray(arr) ? arr.filter(isNewsLikeEvent) : [], { scope }).locationPatches;
    const derived = Array.isArray(arr) ? arr.map((e) => ({ ...e, ...patches.get(e.id)?.patch })) : arr;
    const trimmed = Array.isArray(derived) ? derived.map(trimEvent) : derived;
    writeFileSync(`${OUT}/data/${f}`, JSON.stringify(trimmed));
    // 同時輸出地圖 first-paint 精簡檔 <scope>.map.json（僅可定位事件 + 精簡欄位）。
    if (Array.isArray(derived)) {
      writeFileSync(`${OUT}/data/${scope}.map.json`, JSON.stringify(derived.filter(isLocated).map(mapTrim)));
    }
    // 同時輸出首屏清單與指標精簡檔 <scope>.head.json（最新 N 筆精簡事件，供首屏秒開）。
    if (Array.isArray(trimmed)) {
      const headEvents = [...trimmed]
        .sort((a, b) => {
          const ta = a.timestamp ? Date.parse(a.timestamp) : 0;
          const tb = b.timestamp ? Date.parse(b.timestamp) : 0;
          return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
        })
        .slice(0, 60);
      writeFileSync(`${OUT}/data/${scope}.head.json`, JSON.stringify(headEvents));
    }
  } else if (f === "network.json") {
    const net = JSON.parse(readFileSync(join(DATA_DIR, f), "utf8"));
    writeFileSync(`${OUT}/data/${f}`, JSON.stringify(trimNetwork(net)));
  } else if (f === "police-hourly-history.json") {
    minifyOrCopyJson(join(DATA_DIR, f), `${OUT}/data/${f}`);
    try {
      const history = JSON.parse(readFileSync(join(DATA_DIR, f), "utf8"));
      const recent = trimPoliceHourlyRecent(history);
      writeFileSync(`${OUT}/data/police-hourly-recent.json`, JSON.stringify(recent));
    } catch (err) {
      console.warn(`[build-static] 警政歷史縮減失敗：${err.message}`);
    }
  } else {
    minifyOrCopyJson(join(DATA_DIR, f), `${OUT}/data/${f}`);
  }
}

const preview = previewSnapshotContext(DATA_DIR);
const manifest = buildCohortManifest({ dataDir: `${OUT}/data`, ...(preview ? { snapshotId: preview.snapshotId, nowIso: preview.generatedAt } : {}) });
writeCohortManifest(`${OUT}/data`, manifest);
// 大型資料檔另存最高壓縮比的 brotli 版本，由 _worker.js 直接回傳；寫在 manifest 之後，manifest 不列 .br。
// 品質 9＋視窗 24：domestic.json 約 1 秒，大小只比品質 11（約 25 秒）多 4%。
for (const f of readdirSync(`${OUT}/data`)) {
  if (!f.endsWith(".json")) continue;
  const body = readFileSync(`${OUT}/data/${f}`);
  if (body.length < 64 * 1024) continue;
  writeFileSync(`${OUT}/data/${f}.br`, brotliCompressSync(body, { params: {
    [zlibConstants.BROTLI_PARAM_QUALITY]: 9, [zlibConstants.BROTLI_PARAM_LGWIN]: 24, [zlibConstants.BROTLI_PARAM_SIZE_HINT]: body.length,
  } }));
}
// 訂閱網址（RSS），見 scripts/lib/feeds.mjs；預覽快照以快照時間為準，否則舊快照的 feed 會是空的。
try {
  const domestic = JSON.parse(readFileSync(`${OUT}/data/domestic.json`, "utf8"));
  mkdirSync(`${OUT}/feeds`, { recursive: true });
  const feeds = buildFeeds(domestic, { site: process.env.SITE_URL || "https://taiwan-intel-dashboard.pages.dev", now: preview ? Date.parse(preview.generatedAt) : Date.now() });
  for (const [path, body] of Object.entries(feeds)) writeFileSync(`${OUT}/${path}`, body);
} catch (err) {
  console.warn(`[build-static] 訂閱網址產生失敗：${err.message}`);
}
// The manifest binds the transformed output bytes. The source snapshot retains
// its own manifest because development serves those untrimmed files directly.

// 首頁＝美化後的儀表板（地圖＋清單＋情報網，吃 data/*.json）。
// 與 dev 的 index.html 同步：含字型 preconnect/links、theme-color、description。
const dashboardHtml = `<!doctype html>
<html lang="zh-Hant" translate="no">
  <head>
    <meta charset="UTF-8" />
    <meta name="google" content="notranslate" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#080c17" />
    <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20viewBox%3D'0%200%2032%2032'%3E%3Crect%20width%3D'32'%20height%3D'32'%20rx%3D'7'%20fill%3D'%23080c17'%2F%3E%3Ccircle%20cx%3D'16'%20cy%3D'16'%20r%3D'9'%20fill%3D'none'%20stroke%3D'%231f6f86'%20stroke-width%3D'1.5'%2F%3E%3Ccircle%20cx%3D'16'%20cy%3D'16'%20r%3D'5'%20fill%3D'none'%20stroke%3D'%232a8aa8'%20stroke-width%3D'1.5'%2F%3E%3Cline%20x1%3D'16'%20y1%3D'16'%20x2%3D'16'%20y2%3D'6'%20stroke%3D'%2338cdf5'%20stroke-width%3D'1.8'%20stroke-linecap%3D'round'%2F%3E%3Ccircle%20cx%3D'16'%20cy%3D'16'%20r%3D'2.3'%20fill%3D'%2338cdf5'%2F%3E%3Ccircle%20cx%3D'23'%20cy%3D'10'%20r%3D'1.5'%20fill%3D'%236366f1'%2F%3E%3C%2Fsvg%3E" />
    <meta
      name="description"
      content="警察工作知識查詢｜新聞：彙整警政、治安與公共安全新聞及官方公告，提供地圖、時間軸與資料源健康檢查。"
    />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="警察工作知識查詢" />
    <meta property="og:title" content="警察工作知識查詢｜新聞" />
    <meta property="og:description" content="警察工作知識查詢｜新聞：彙整警政、治安與公共安全新聞及官方公告，提供地圖、時間軸與資料源健康檢查。" />
    <meta property="og:locale" content="zh_TW" />
    <title>警察工作知識查詢｜新聞</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="preload" href="./data/manifest.json" as="fetch" crossorigin="anonymous" />
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;700&display=swap" />
    <!-- 中文網頁字型只給寬螢幕：手機用內建中文字型省約 1.6 MB；桌機的微軟正黑體沒有 500 字重，保留網頁字型維持層次。 -->
    <link
      rel="stylesheet"
      media="(min-width: 1024px)"
      href="https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500;700;800&display=swap"
    />
    <link rel="stylesheet" href="./assets/main.css?v=${assetVersion("main.css")}" />
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="./assets/main.js?v=${assetVersion("main.js")}"></script>
  </body>
</html>
`;
writeFileSync(`${OUT}/index.html`, dashboardHtml);
// classic.html 保留為儀表板別名（不破壞既有連結）。
writeFileSync(`${OUT}/classic.html`, dashboardHtml);
// 頂層 404 會停用 Cloudflare Pages 的 SPA fallback，讓已移除路由真正回傳 404。
writeFileSync(
  `${OUT}/404.html`,
  `<!doctype html><html lang="zh-Hant"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>找不到頁面｜警察工作知識查詢｜新聞</title><body><main><h1>404</h1><p>找不到此頁面。</p><p><a href="/">返回首頁</a>｜<a href="https://reese-max.github.io/taichung-police-intel/">警察工作知識查詢</a></p></main><script>(function(){var h=String(location.hostname||"").toLowerCase();if(h!=="police-knowledge.pages.dev"&&!h.endsWith(".police-knowledge.pages.dev"))return;var a=document.querySelector('a[href="/"]');if(a)a.setAttribute("href","/news");var k=document.querySelector('a[href="https://reese-max.github.io/taichung-police-intel/"]');if(k)k.setAttribute("href","/taichung-police-intel/");})();</script></body></html>\n`,
);

// Pages 進階模式沿用既有靜態檔複製流程，僅攔截搜尋端點。
for (const name of ["_worker.js", "_routes.json"]) copyFileSync(`static/${name}`, `${OUT}/${name}`);

// Cloudflare Pages 安全標頭（_headers）。單一寬鬆但有意義的 CSP：全頁適用，
// 仍鎖 frame-ancestors/object-src/base-uri/default-src。
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join("; ");
writeFileSync(
  `${OUT}/_headers`,
  `/*
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
  Permissions-Policy: camera=(), microphone=(), geolocation=(), browsing-topics=()
  Content-Security-Policy: ${CSP}

/data/*.json
  Cache-Control: public, max-age=120, stale-while-revalidate=600

/assets/*
  Cache-Control: public, max-age=600, stale-while-revalidate=86400
`,
);
for (const f of readdirSync(`${OUT}/assets`)) {
  const kb = (statSync(`${OUT}/assets/${f}`).size / 1024).toFixed(1);
  console.log(`assets/${f}  ${kb} KB`);
}
console.log("Static build done -> dist/");
