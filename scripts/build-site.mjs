// build 協調器（#47）：準備 build 輸入 → build-network → govintel-discovery → build-static → 清掉合成暫存。
//
// 有正式資料時 prepare 直接回 public/data，本檔依序執行建置及 feed 腳本。
// 乾淨 checkout 的輸入與產物都在 tmpdir，repo 的 public/data 與 dist 全程不被寫入。
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareCleanCheckoutBuild } from "./prepare-build-data.mjs";
import { isMainModule } from "./lib/is-main.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BUILD_STEPS = ["build-network.mjs", "govintel-discovery.mjs", "build-static.mjs"];
const OPTIONAL_STEPS = new Set(["govintel-discovery.mjs"]);

export function markGovintelFeedGeneratorFailed(dataDir) {
  const path = join(dataDir, "govintel-discovery.json");
  if (!existsSync(path)) return false;
  let feed;
  try {
    feed = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return false;
  }
  if (feed === null || typeof feed !== "object" || Array.isArray(feed)) return false;
  const reasons = Array.isArray(feed.stale_reasons) ? feed.stale_reasons.filter((reason) => typeof reason === "string") : [];
  if (!reasons.includes("generator_failed")) reasons.push("generator_failed");
  feed.stale = true;
  feed.status = "stale";
  feed.stale_reasons = reasons;
  writeFileSync(path + ".tmp", JSON.stringify(feed) + "\n", "utf8");
  renameSync(path + ".tmp", path);
  return true;
}

export function buildSite({ root = ROOT, prepareOptions, spawn = spawnSync, log = console.log, env = process.env, previewSnapshot = false } = {}) {
  const prepared = prepareCleanCheckoutBuild(prepareOptions);
  let buildCwd;
  try {
    // 一定用明確的 env：外部殘留的 BUILD_DATA_DIR／BUILD_SYNTHETIC_INPUT 不得蓋過本輪
    // prepare 的驗證結果（否則會拿未驗證的目錄當輸入，甚至跳過 dist 鏡射）。
    const { BUILD_DATA_DIR: _ambientDir, BUILD_SYNTHETIC_INPUT: _ambientFlag, BUILD_PREVIEW_SNAPSHOT: _ambientPreview, ...inherited } = env;
    if (previewSnapshot && prepared.seeded) throw new Error("Preview requires a verified restored snapshot");
    if (previewSnapshot) inherited.BUILD_PREVIEW_SNAPSHOT = "1";
    // BUILD_SYNTHETIC_INPUT 讓 build-network 不把合成產物鏡射進 checkout/dist/data。
    const childEnv = prepared.seeded
      ? { ...inherited, BUILD_DATA_DIR: prepared.dataDir, BUILD_SYNTHETIC_INPUT: "1" }
      : inherited;
    if (prepared.seeded) {
      // build-static 會清空 cwd/dist 並複製全部資料；合成 build 的輸出也必須隔離，
      // 避免 fixture 進入可部署的 checkout/dist 或覆蓋開發者先前建置的正式快照。
      buildCwd = mkdtempSync(join(tmpdir(), "taiwan-intel-site-"));
      for (const entry of ["src", "static", "node_modules"]) {
        symlinkSync(resolve(root, entry), join(buildCwd, entry), process.platform === "win32" ? "junction" : "dir");
      }
      log(
        `public/data 沒有事件快照 → 改用暫存合成輸入建置（${prepared.dataDir}，輸入與產物結束後自動刪除；public/data 與 dist 不會被寫入）`,
      );
    }
    for (const step of BUILD_STEPS) {
      const result = spawn(process.execPath, [join(root, "scripts", step)], {
        stdio: "inherit",
        env: OPTIONAL_STEPS.has(step) ? { ...childEnv, DISCOVERY_DATA_DIR: prepared.dataDir } : childEnv,
        ...(buildCwd ? { cwd: buildCwd } : {}),
      });
      if (OPTIONAL_STEPS.has(step) && (result.error || result.status !== 0)) {
        const markedStale = markGovintelFeedGeneratorFailed(prepared.dataDir);
        const staleNote = markedStale ? "，已將上一版 feed 標為 stale（generator_failed）" : "";
        log(`警告：govintel-discovery 產生失敗（${result.error?.message ?? `exit ${result.status}`}），網站照常建置，本輪不更新警政新聞 feed` + staleNote);
        continue;
      }
      if (result.error) throw result.error;
      // 前段失敗就不再跑下一段，失敗碼原樣回傳（npm script 才能紅）
      if (result.status !== 0) return result.status ?? 1;
    }
    return 0;
  } finally {
    try {
      if (buildCwd) rmSync(buildCwd, { recursive: true, force: true });
    } finally {
      prepared.cleanup?.();
    }
  }
}

if (isMainModule(import.meta.url)) {
  try {
    const exitCode = buildSite({ previewSnapshot: process.argv.includes("--preview-snapshot") });
    if (exitCode !== 0) process.exitCode = exitCode;
  } catch (error) {
    console.error(`build 失敗：${error.message}`);
    process.exitCode = 1;
  }
}
