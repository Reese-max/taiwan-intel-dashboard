import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const serverSource = readFileSync(
  fileURLToPath(new URL("../server/index.mjs", import.meta.url)),
  "utf8",
);

describe("本機預覽伺服器品牌名稱", () => {
  it("不再出現舊名稱", () => {
    expect(serverSource).not.toContain("台灣情報儀表板");
  });

  it("啟動訊息使用新品牌", () => {
    expect(serverSource).toContain("警察工作知識查詢｜新聞：http://127.0.0.1:");
  });

  it("仍綁定 loopback 位址", () => {
    expect(serverSource).toContain('server.listen(PORT, "127.0.0.1"');
  });
});
