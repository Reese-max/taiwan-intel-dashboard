import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const helperUrl = pathToFileURL(resolve("scripts/lib/is-main.mjs")).href;

function runNode(args: string[]) {
  return execFileSync(process.execPath, args, { encoding: "utf8" }).trim();
}

describe("isMainModule", () => {
  it("直接執行、經 junction／symlink 目錄執行都判為主模組；被 import 時不是", () => {
    const root = mkdtempSync(join(tmpdir(), "is-main-"));
    try {
      const real = join(root, "real");
      mkdirSync(real);
      writeFileSync(
        join(real, "probe.mjs"),
        `import { isMainModule } from ${JSON.stringify(helperUrl)};\nconsole.log(String(isMainModule(import.meta.url)));\n`,
      );
      const alias = join(root, "alias");
      // Windows 無 symlink 權限時目錄連結改用 junction（不需權限）。
      symlinkSync(real, alias, process.platform === "win32" ? "junction" : "dir");

      expect(runNode([join(real, "probe.mjs")])).toBe("true");
      expect(runNode([join(alias, "probe.mjs")])).toBe("true");
      expect(runNode(["--input-type=module", "-e", `await import(${JSON.stringify(pathToFileURL(join(real, "probe.mjs")).href)})`])).toBe("false");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
