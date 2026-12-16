import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

// @ts-expect-error — JS ESM module without types
import { buildDiscoveryFeed, readNewsFetchOk } from "../scripts/govintel-discovery.mjs";

const NOW = new Date("2026-09-16T12:00:00Z");
const ACTIVE = { state: "ACTIVE", stale: false, origin: "contract" };
const PAUSED = { state: "PAUSED", stale: true, origin: "contract" };

const item = (extra: Record<string, unknown> = {}) => ({
  id: "twnews-x1",
  title: "測試事件",
  region: "台北市",
  lat: 25.0,
  lng: 121.5,
  timestamp: "2026-09-16T09:00:00Z",
  category: "治安",
  scope: "domestic",
  riskLevel: "medium",
  summary: "摘要",
  locationPrecision: "city",
  source: {
    name: "某新聞",
    type: "news-rss",
    datasetId: "tw-news",
    recordRef: "https://example.com/news/1",
    fetchedAt: "2026-09-16T09:30:00Z",
    publisherName: "某新聞",
    ingestMethod: "direct-rss",
    sourceConfidence: "verified",
  },
  ...extra,
});

const oldItem = () =>
  item({
    timestamp: "2026-09-16T05:00:00Z",
    source: { ...item().source, fetchedAt: "2026-09-16T05:30:00Z" },
  });

describe("newsFetchOk → news_fetch_failed stale reason", () => {
  it("newsFetchOk=false → status=stale、stale_reasons=[news_fetch_failed]、items 保留", () => {
    const feed = buildDiscoveryFeed({
      domestic: [item()],
      operatingState: ACTIVE,
      now: NOW,
      newsFetchOk: false,
    });
    expect(feed.status).toBe("stale");
    expect(feed.stale).toBe(true);
    expect(feed.stale_reasons).toEqual(["news_fetch_failed"]);
    expect(feed.items).toHaveLength(1);
  });

  it("newsFetchOk=true 或未傳 → status=ok、stale_reasons=[]", () => {
    const ok = buildDiscoveryFeed({
      domestic: [item()],
      operatingState: ACTIVE,
      now: NOW,
      newsFetchOk: true,
    });
    expect(ok.status).toBe("ok");
    expect(ok.stale_reasons).toEqual([]);
    const omitted = buildDiscoveryFeed({ domestic: [item()], operatingState: ACTIVE, now: NOW });
    expect(omitted.status).toBe("ok");
    expect(omitted.stale_reasons).toEqual([]);
  });

  it("stale_reasons 固定順序：operating_state、data_too_old、news_fetch_failed", () => {
    const feed = buildDiscoveryFeed({
      domestic: [oldItem()],
      operatingState: PAUSED,
      now: NOW,
      newsFetchOk: false,
    });
    expect(feed.stale_reasons).toEqual(["operating_state", "data_too_old", "news_fetch_failed"]);
  });
});

describe("readNewsFetchOk", () => {
  it("只有 pipeline.twnews.ok === false → false；其餘一律 true 且不 throw", () => {
    const dir = mkdtempSync(join(tmpdir(), "news-ok-"));
    try {
      const write = (name: string, doc: unknown) => {
        const p = join(dir, name);
        writeFileSync(p, typeof doc === "string" ? doc : JSON.stringify(doc));
        return p;
      };
      expect(readNewsFetchOk(write("fail.json", { pipeline: { twnews: { ok: false, error: "x" } } }))).toBe(false);
      expect(readNewsFetchOk(write("ok.json", { pipeline: { twnews: { ok: true } } }))).toBe(true);
      expect(readNewsFetchOk(write("skipped.json", { pipeline: { twnews: { skipped: true } } }))).toBe(true);
      expect(readNewsFetchOk(write("empty.json", {}))).toBe(true);
      expect(readNewsFetchOk(write("bad.json", "not json"))).toBe(true);
      expect(readNewsFetchOk(join(dir, "missing.json"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("CLI: provenance.json 記錄 twnews 失敗 → feed 標 stale", () => {
  it("pipeline.twnews.ok=false → stale_reasons 含 news_fetch_failed 且 status=stale", () => {
    const dir = mkdtempSync(join(tmpdir(), "disc-news-"));
    try {
      writeFileSync(join(dir, "domestic.json"), JSON.stringify([item()]));
      writeFileSync(
        join(dir, "provenance.json"),
        JSON.stringify({ pipeline: { twnews: { ok: false } } }),
      );
      const statePath = join(dir, "operating-state.json");
      writeFileSync(
        statePath,
        JSON.stringify({ schemaVersion: 1, state: "RESTORING", effectiveAt: "2026-09-16T00:00:00Z" }),
      );
      execFileSync("node", ["scripts/govintel-discovery.mjs"], {
        env: {
          ...process.env,
          DISCOVERY_DATA_DIR: dir,
          DISCOVERY_STATE_PATH: statePath,
          DISCOVERY_NOW: NOW.toISOString(),
        },
        encoding: "utf8",
      });
      const feed = JSON.parse(readFileSync(join(dir, "govintel-discovery.json"), "utf8"));
      expect(feed.stale_reasons).toContain("news_fetch_failed");
      expect(feed.status).toBe("stale");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("schema", () => {
  it("stale_reasons enum 含 news_fetch_failed 且保留既有三值", () => {
    const schema = JSON.parse(readFileSync(join("schemas", "govintel-discovery.v1.schema.json"), "utf8"));
    const e = schema.properties.stale_reasons.items.enum;
    for (const v of ["operating_state", "no_items", "data_too_old", "news_fetch_failed"]) {
      expect(e).toContain(v);
    }
  });
});
