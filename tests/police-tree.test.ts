import { describe, expect, it } from "vitest";
import * as policeTree from "../scripts/lib/police-tree.mjs";

const { taiwanLocalDate } = policeTree;

// police-tree.json 已退役（無前端／worker 讀取）；保留 taiwanLocalDate，daily-rollup 與 fetch-live 仍在用。
describe("police-tree module", () => {
  it("taiwanLocalDate 以台灣時間（UTC+8）切日", () => {
    expect(taiwanLocalDate("2026-06-16T22:30:00.000Z")).toBe("2026-06-17");
    expect(taiwanLocalDate("2026-06-16T15:59:59.999Z")).toBe("2026-06-16");
    expect(taiwanLocalDate("2026-06-16T16:00:00.000Z")).toBe("2026-06-17");
    expect(taiwanLocalDate("2025-01-01T00:00:00+08:00")).toBe("2025-01-01");
  });

  it("taiwanLocalDate 遇到無效時間回傳空字串", () => {
    expect(taiwanLocalDate("not-a-date")).toBe("");
    expect(taiwanLocalDate("")).toBe("");
  });

  it("來源樹產生器已退役，不再匯出", () => {
    expect(Object.keys(policeTree)).toEqual(["taiwanLocalDate"]);
  });
});
