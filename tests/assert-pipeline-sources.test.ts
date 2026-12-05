import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertInternationalFeedCoverage,
  assertInternationalPostFetchGates,
  summarizeInternationalPostFetch,
  assertRequiredPipelineSources,
  warnOnGnSystemicFailure,
  warnOnNormalizeFailure,
} from "../scripts/assert-pipeline-sources.mjs";

const POLICE_FEEDS = [
  "US DOJ Press Releases",
  "Europol News",
  "UK National Crime Agency",
  "UK Serious Fraud Office",
  "UK Crown Prosecution Service",
  "UK Border Force",
  "New Zealand Police News",
];
const GENERAL_FEEDS = [
  "BBC World",
  "NPR World",
  "Al Jazeera",
  "Guardian World",
  "DW All News",
  "France24 English",
  "Politico EU",
  "Yonhap EN",
  "The Diplomat",
  "NHK World News",
];

function internationalEvent(feedLabel: string, category = "地緣政治", authority?: string) {
  return { category, source: { feedLabel, ...(authority ? { authority } : {}) } };
}

function passingInternationalEvents() {
  return [
    ...Array.from({ length: 20 }, (_, i) => internationalEvent(POLICE_FEEDS[i % POLICE_FEEDS.length], "治安", "official")),
    ...Array.from({ length: 50 }, (_, i) => internationalEvent(GENERAL_FEEDS[i % GENERAL_FEEDS.length])),
  ];
}

describe("assertRequiredPipelineSources", () => {
  // CI 本身 GITHUB_ACTIONS=true：測試資料不可冒出真的 ::warning 註記（會被誤認為正式資料來源失敗）。
  // 需要驗證註記格式的測試自行 stubEnv("true")。
  beforeEach(() => vi.stubEnv("GITHUB_ACTIONS", "false"));
  afterEach(() => vi.unstubAllEnvs());

  it("accepts required sources that are ok, including zero weather warnings", () => {
    expect(() =>
      assertRequiredPipelineSources(
        {
          cwa: { ok: true, count: 10 },
          cwaWarnings: { ok: true, count: 0 },
          international: { ok: true, count: 8 },
        },
        ["cwa", "cwaWarnings", "international"],
      ),
    ).not.toThrow();
  });

  it("rejects skipped sources", () => {
    expect(() =>
      assertRequiredPipelineSources(
        {
          cwa: { skipped: true },
          cwaWarnings: { ok: true, count: 0 },
          international: { ok: true, count: 8 },
        },
        ["cwa", "cwaWarnings", "international"],
      ),
    ).toThrow("Required pipeline source cwa was skipped");
  });

  it("rejects failed sources with the upstream error", () => {
    expect(() =>
      assertRequiredPipelineSources(
        {
          cwa: { ok: true, count: 10 },
          cwaWarnings: { ok: true, count: 0 },
          international: { ok: false, error: "缺少 API key" },
        },
        ["cwa", "cwaWarnings", "international"],
      ),
    ).toThrow("Required pipeline source international failed: 缺少 API key");
  });

  it("allows an optional RSS feed failure when the aggregate source succeeded", () => {
    expect(() =>
      assertRequiredPipelineSources(
        {
          international: {
            ok: true,
            count: 20,
            feeds: [{ ok: false, error: "RSS HTTP 403" }, { ok: true, count: 20 }],
          },
        },
        ["international"],
      ),
    ).not.toThrow();
  });

  it("allows stale CWA sources when ALLOW_STALE_CWA is enabled", () => {
    expect(() =>
      assertRequiredPipelineSources(
        {
          cwa: { ok: false, error: "暫時性 API 連線失敗" },
          cwaWarnings: { ok: false, error: "暫時性 API 連線失敗" },
          international: { ok: true, count: 8 },
        },
        ["cwa", "cwaWarnings", "international"],
        { allowStaleCwa: true },
      ),
    ).not.toThrow();
  });

  it("allows a recent marked police carry-over after a BadZipFile parser failure", () => {
    const now = Date.parse("2026-09-29T03:00:00Z");
    const police = {
      ok: false,
      error: "Traceback: zipfile.BadZipFile: File is not a zip file",
      carryOver: { count: 7, lastSuccessAt: "2026-09-28T03:00:00Z" },
    };
    expect(() => assertRequiredPipelineSources({ police, cwa: { ok: true } }, ["police", "cwa"], { now })).not.toThrow();
    expect(() => assertRequiredPipelineSources({ police, cwa: { ok: true } }, ["police", "cwa"], {
      now: now + 15 * 86400_000,
    })).toThrow("Required pipeline source police failed");
  });

  it.each(["missing", "cwa", "cwaWarnings"])("allows recent %s carry-over and rejects expired evidence", (name) => {
    const now = Date.parse("2026-09-29T03:00:00Z");
    const failed = { ok: false, error: "parser failed", carryOver: { count: 2, lastSuccessAt: "2026-09-28T03:00:00Z" } };
    const pipeline = { [name]: failed, international: { ok: true } };
    expect(() => assertRequiredPipelineSources(pipeline, [name, "international"], { now })).not.toThrow();
    expect(() => assertRequiredPipelineSources(pipeline, [name, "international"], { now: now + 73 * 3_600_000 })).toThrow(`Required pipeline source ${name} failed`);
    expect(() => assertRequiredPipelineSources({ ...pipeline, [name]: { ...failed, carryOver: { ...failed.carryOver, count: 0 } } }, [name, "international"], { now })).toThrow();
  });

  it.each(["twnews"])("never relaxes %s even with carry-over", (name) => {
    const failed = { ok: false, carryOver: { count: 7, lastSuccessAt: new Date().toISOString() } };
    expect(() => assertRequiredPipelineSources({ [name]: failed, cwa: { ok: true } }, [name, "cwa"])).toThrow(`Required pipeline source ${name} failed`);
  });

  it("allows international carry-over only within 24 hours and emits an Actions warning", () => {
    const now = Date.parse("2026-09-29T03:00:00Z");
    const lastSuccessAt = "2026-09-28T03:00:00Z";
    const international = { ok: false, error: "RSS offline", carryOver: { count: 7, lastSuccessAt } };
    const pipeline = { international, twnews: { ok: true } };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubEnv("GITHUB_ACTIONS", "true");
    try {
      expect(() => assertRequiredPipelineSources(pipeline, ["international", "twnews"], { now })).not.toThrow();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("international"));
      expect(log).toHaveBeenCalledWith(expect.stringContaining("::warning title=來源沿用舊資料::international"));
      expect(() => assertRequiredPipelineSources(pipeline, ["international", "twnews"], { now: now + 1 })).toThrow("Required pipeline source international failed");
      expect(() => assertRequiredPipelineSources({
        ...pipeline, international: { ...international, carryOver: { count: 0, lastSuccessAt } },
      }, ["international", "twnews"], { now })).toThrow("Required pipeline source international failed");
      expect(() => assertRequiredPipelineSources(pipeline, ["international"], { now })).toThrow("All required pipeline sources failed");
    } finally {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    }
  });

  it("rejects an entirely failed required set even with recent carry-over", () => {
    const failed = { ok: false, error: "offline", carryOver: { count: 7, lastSuccessAt: new Date().toISOString() } };
    const pipeline = { police: failed, missing: failed, cwa: failed, cwaWarnings: failed, twnews: { ok: true } };
    expect(() => assertRequiredPipelineSources(pipeline, ["police", "missing", "cwa", "cwaWarnings"])).toThrow("All required pipeline sources failed");
    expect(() => assertRequiredPipelineSources(pipeline, ["cwa", "cwaWarnings"], { allowStaleCwa: true })).toThrow("All required pipeline sources failed");
    expect(() => assertRequiredPipelineSources(pipeline, ["police"])).toThrow("All required pipeline sources failed");
  });

  it("emits a single-line Actions warning with a bounded error summary", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubEnv("GITHUB_ACTIONS", "true");
    const lastSuccessAt = new Date().toISOString();
    const error = "BadZipFile\n" + "x".repeat(250);
    try {
      assertRequiredPipelineSources({ missing: { ok: false, error, carryOver: { count: 2, lastSuccessAt } }, cwa: { ok: true } }, ["missing", "cwa"]);
      expect(warn).toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith(`::warning title=來源沿用舊資料::missing 本輪失敗（${error.replace(/\s+/g, " ").slice(0, 200)}），沿用 2 筆、上次成功 ${lastSuccessAt}`);
      log.mockClear();
      vi.stubEnv("GITHUB_ACTIONS", "false");
      assertRequiredPipelineSources({ police: { ok: false, error, carryOver: { count: 2, lastSuccessAt } }, cwa: { ok: true } }, ["police", "cwa"]);
      expect(log).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    }
  });

  it("still rejects CWA warnings when allowStaleCwa is off", () => {
    expect(() =>
      assertRequiredPipelineSources(
        {
          cwa: { ok: false, error: "暫時性 API 連線失敗" },
          cwaWarnings: { ok: true, count: 0 },
          international: { ok: true, count: 8 },
        },
        ["cwa", "cwaWarnings", "international"],
        { allowStaleCwa: false },
      ),
    ).toThrow("Required pipeline source cwa failed: 暫時性 API 連線失敗");
  });
});

describe("assertInternationalFeedCoverage", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("accepts international status with enough live feeds and raw items", () => {
    expect(() =>
      assertInternationalFeedCoverage(
        { ok: true, count: 20, okFeeds: 15, rawCount: 120 },
        { minFeeds: 10, minRawItems: 50 },
      ),
    ).not.toThrow();
  });

  it("warns on too few live feeds without blocking a successful accumulated snapshot", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubEnv("GITHUB_ACTIONS", "true");
    expect(() =>
      assertInternationalFeedCoverage(
        { ok: true, count: 20, okFeeds: 4, rawCount: 120 },
        { minFeeds: 10, minRawItems: 50 },
      ),
    ).not.toThrow();
    expect(warn).toHaveBeenCalledWith("International feed coverage too low: 4/10 live feeds");
    expect(log).toHaveBeenCalledWith("::warning title=國際來源覆蓋不足::International feed coverage too low: 4/10 live feeds");
  });

  it("warns on too few raw items without blocking a successful accumulated snapshot", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubEnv("GITHUB_ACTIONS", "true");
    expect(() =>
      assertInternationalFeedCoverage(
        { ok: true, count: 3, okFeeds: 15, rawCount: 12 },
        { minFeeds: 10, minRawItems: 50 },
      ),
    ).not.toThrow();
    expect(warn).toHaveBeenCalledWith("International raw item count too low: 12/50");
    expect(log).toHaveBeenCalledWith("::warning title=國際來源覆蓋不足::International raw item count too low: 12/50");
  });

  it("only annotates Actions runs and leaves failed sources to the required-source gate", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubEnv("GITHUB_ACTIONS", "false");
    assertInternationalFeedCoverage({ ok: true, okFeeds: 0, rawCount: 0 }, { minFeeds: 10, minRawItems: 50 });
    expect(warn).toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    warn.mockClear();
    assertInternationalFeedCoverage({ ok: false }, { minFeeds: 10, minRawItems: 50 });
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("assertInternationalPostFetchGates", () => {
  it("accepts the full post-fetch minimums", () => {
    const events = passingInternationalEvents();
    expect(summarizeInternationalPostFetch(events)).toMatchObject({
      officialPoliceEvents: 20,
      officialPoliceSources: 7,
      generalEvents: 50,
      generalSources: 10,
    });
    expect(() => assertInternationalPostFetchGates(events)).not.toThrow();
  });

  it("rejects insufficient official police event volume", () => {
    const events = passingInternationalEvents().filter((event) => event.category !== "治安").concat(
      Array.from({ length: 19 }, (_, i) => internationalEvent(POLICE_FEEDS[i % POLICE_FEEDS.length], "治安", "official")),
    );
    expect(() => assertInternationalPostFetchGates(events)).toThrow("official police events too low: 19/20");
  });

  it("rejects insufficient official police source diversity", () => {
    const events = passingInternationalEvents().map((event) =>
      event.source.authority === "official" ? { ...event, source: { ...event.source, feedLabel: POLICE_FEEDS[0] } } : event,
    );
    expect(() => assertInternationalPostFetchGates(events)).toThrow("official police sources too low: 1/7");
  });

  it("rejects insufficient general normalized events and sources", () => {
    const events = passingInternationalEvents().filter((event) => !GENERAL_FEEDS.includes(event.source.feedLabel));
    expect(() => assertInternationalPostFetchGates(events)).toThrow("general normalized events too low: 0/50");
    expect(() => assertInternationalPostFetchGates(passingInternationalEvents(), { topic: "general", minGeneralSources: 11 })).toThrow(
      "general sources too low: 10/11",
    );
  });

  it("scopes topic-specific runs to their requested gate", () => {
    const policeOnly = Array.from({ length: 20 }, (_, i) =>
      internationalEvent(POLICE_FEEDS[i % POLICE_FEEDS.length], "治安", "official"),
    );
    expect(() => assertInternationalPostFetchGates(policeOnly, { topic: "police" })).not.toThrow();
    expect(() => assertInternationalPostFetchGates(policeOnly, { topic: "general" })).toThrow(
      "general normalized events too low: 0/50",
    );
  });
});

describe("warnOnNormalizeFailure", () => {
  afterEach(() => vi.restoreAllMocks());

  it("warns and reports the scope when domestic LLM normalize fails wholesale", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failed = warnOnNormalizeFailure({ twnews: { ok: true, normalizeFailed: true } });
    expect(failed).toEqual(["twnews"]);
    expect(warn.mock.calls.some((c) => String(c[0]).includes("twnews 正規化全批失敗"))).toBe(true);
  });

  it("reports both scopes when international and domestic both fail", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failed = warnOnNormalizeFailure({
      international: { ok: true, normalizeFailed: true, bulk: 3000 },
      twnews: { ok: true, normalizeFailed: true, bulk: 2692 },
    });
    expect(failed).toEqual(["international", "twnews"]);
    expect(warn.mock.calls.some((c) => String(c[0]).includes("輕量收錄更新 3000 筆"))).toBe(true);
    expect(warn.mock.calls.some((c) => String(c[0]).includes("輕量收錄更新 2692 筆"))).toBe(true);
  });

  it("stays silent when no normalize failure flag is set", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failed = warnOnNormalizeFailure({ twnews: { ok: true }, international: { ok: true } });
    expect(failed).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });
});


describe("warnOnGnSystemicFailure", () => {
  afterEach(() => vi.restoreAllMocks());

  it("warns when twnews gnHealth reports systemic failure", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const warned = warnOnGnSystemicFailure({
      twnews: { gnHealth: { gnFeeds: 10, gnOk: 4, okRate: 0.4, systemic: true } },
    });

    expect(warned).toBe(true);
    expect(warn.mock.calls.some((c) => String(c[0]).includes("Google News 系統性異常"))).toBe(true);
  });

  it("stays silent when gnHealth is healthy", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const warned = warnOnGnSystemicFailure({
      twnews: { gnHealth: { gnFeeds: 10, gnOk: 10, okRate: 1, systemic: false } },
    });

    expect(warned).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it("stays silent when gnHealth is missing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const warned = warnOnGnSystemicFailure({ twnews: { ok: true } });

    expect(warned).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });
});
