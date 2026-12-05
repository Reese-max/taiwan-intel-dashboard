import { existsSync, readFileSync, readdirSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// 原子寫入：先寫同目錄暫存檔再 rename 覆蓋，中途中斷不會留下半截 JSON。
export function writeJsonAtomic(filePath, content) {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, content, "utf8");
  renameSync(tmp, filePath);
}

// 讀 JSON 失敗時回 fallback，並 warn 指出損毀檔案（避免 last-good carry-over 靜默失效）。
export function readJsonOr(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    console.warn(`  ⚠ ${filePath} 損毀無法解析（${error.message}），改用預設值`);
    return fallback;
  }
}

export function emptyDirContents(dir) {
  if (!existsSync(dir)) return;

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const target = join(dir, entry.name);
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      emptyDirContents(target);
      rmdirSync(target);
    } else {
      unlinkSync(target);
    }
  }
}
