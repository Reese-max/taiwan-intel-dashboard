import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("fetch-live JSON 快照讀寫", () => {
  let root: string;
  afterEach(() => {
    delete process.env.FETCH_LIVE_DATA_DIR;
    if (root) rmSync(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  const importModule = async (): Promise<any> => {
    process.env.FETCH_LIVE_DATA_DIR = root;
    vi.resetModules();
    return await import("../scripts/fetch-live.mjs");
  };

  it("writeJson 原子寫入：內容完整且不留暫存檔", async () => {
    root = mkdtempSync(join(tmpdir(), "fetch-live-io-"));
    const mod = await importModule();
    mod.writeJson("sample.json", { ok: true });
    expect(readdirSync(root)).toEqual(["sample.json"]);
    expect(JSON.parse(readFileSync(join(root, "sample.json"), "utf8"))).toEqual({ ok: true });
  });

  it("readOld 解析失敗時 console.warn 指出損毀檔案並回 []", async () => {
    root = mkdtempSync(join(tmpdir(), "fetch-live-io-"));
    writeFileSync(join(root, "international.json"), "{corrupt");
    const mod = await importModule();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(mod.readOld("international.json")).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("international.json"));
  });
});
