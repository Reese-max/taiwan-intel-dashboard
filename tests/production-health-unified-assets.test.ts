import { describe, expect, it } from "vitest";

// @ts-expect-error — JS ESM module without types
import { collectUnifiedAssetStatuses, evaluateUnifiedAssets, extractPageAssetUrls } from "../scripts/production-health.mjs";

const base = "https://police-knowledge.pages.dev";
const html = `
  <link rel="icon" href="data:image/svg+xml,abc" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preload" href="./data/manifest.json" as="fetch" crossorigin="anonymous" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=X&amp;display=swap" />
  <script type="module" crossorigin src="./assets/index-abc.js"></script>
  <link rel="stylesheet" crossorigin href="./assets/index-def.css">
  <script src='./assets/index-abc.js'></script>
  <script src="//cdn.example.com/x.js"></script>
  <script>console.log(1)</script>
`;
const urls = [`${base}/data/manifest.json`, `${base}/assets/index-abc.js`, `${base}/assets/index-def.css`];

describe("unified site assets", () => {
  it("extracts same-origin resources in document order", () => {
    expect(extractPageAssetUrls(html, `${base}/news`)).toEqual(urls);
    expect(extractPageAssetUrls("<p>none</p>", `${base}/news`)).toEqual([]);
    expect(extractPageAssetUrls(null, `${base}/news`)).toEqual([]);
    expect(extractPageAssetUrls(Array.from({ length: 12 }, (_, i) => `<script src="./assets/a${i}.js"></script>`).join(""), `${base}/news`)).toHaveLength(10);
  });

  it("reports failed or missing resources", () => {
    const url = `${base}/assets/a.js`;
    expect(evaluateUnifiedAssets([{ url, status: 200 }])).toEqual([]);
    const failures = evaluateUnifiedAssets([{ url, status: 404 }]);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("/assets/a.js");
    expect(failures[0]).toContain("HTTP 404");
    expect(evaluateUnifiedAssets([{ url, status: 0 }])).toEqual([expect.stringContaining("連線失敗")]);
    expect(evaluateUnifiedAssets([{ url, status: NaN }])).toEqual([expect.stringContaining("連線失敗")]);
    expect(evaluateUnifiedAssets([])).toEqual([expect.stringContaining("找不到")]);
    expect(evaluateUnifiedAssets(null)).toEqual([]);
  });

  it("collects asset statuses and continues after a failed request", async () => {
    const requests: string[] = [];
    const fetchImpl = async (url: string) => {
      requests.push(url);
      if (url === `${base}/news`) return { ok: true, status: 200, text: async () => html, body: null };
      if (url === urls[0]) throw new Error("offline");
      return { status: url === urls[2] ? 404 : 200, body: null };
    };
    expect(await collectUnifiedAssetStatuses({ fetchImpl })).toEqual([
      { url: urls[0], status: 0 }, { url: urls[1], status: 200 }, { url: urls[2], status: 404 },
    ]);
    expect(requests).toEqual([`${base}/news`, ...urls]);
    expect(await collectUnifiedAssetStatuses({ fetchImpl: async () => ({ ok: false, status: 503 }) })).toBeNull();
  });
});
