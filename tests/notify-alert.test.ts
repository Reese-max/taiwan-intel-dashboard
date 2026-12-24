import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
// @ts-expect-error — JS ESM module without types
import { alertOutcome, notifyAlert, sendTelegram } from "../scripts/notify-alert.mjs";

const OWNER = "Reese-max";
const T0 = Date.parse("2026-12-24T03:00:00Z");
const HOUR = 3600e3;
const FAIL = { check: { result: "failure" } };
const OK = { check: { result: "success" } };
const BLOCKED = { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" };

type Issue = { number: number; state: string; body: string; title: string; labels: string[]; assignees: { login: string }[]; user: { login: string }; pull_request?: unknown };

// 記憶體版 GitHub 與 Telegram：只實作通知腳本會用到的端點。
function world() {
  const issues: Issue[] = [];
  const comments: { number: number; body: string }[] = [];
  const telegram: string[] = [];
  const config = { telegram: { ok: true } as object | "timeout", githubDown: false, dropAssignee: false };
  const fetchImpl = async (url: string, init: { method?: string; body?: string } = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    if (url.startsWith("https://api.telegram.org/")) {
      if (config.telegram === "timeout") throw new DOMException("timed out", "TimeoutError");
      telegram.push(body.text);
      return Response.json(config.telegram);
    }
    if (config.githubDown) return Response.json({}, { status: 503 });
    const path = url.replace(`https://api.github.com/repos/${OWNER}/taiwan-intel-dashboard`, "");
    const method = init.method ?? "GET";
    if (method === "GET" && path.startsWith("/issues?")) {
      const query = new URLSearchParams(path.split("?")[1]);
      return Response.json(issues.filter((i) => i.state === query.get("state") && i.labels.includes(query.get("labels")!)));
    }
    if (method === "POST" && path === "/labels") return Response.json({}, { status: issues.length ? 422 : 201 });
    if (method === "POST" && path === "/issues") {
      const issue = {
        ...body, number: issues.length + 101, state: "open", user: { login: "github-actions[bot]" },
        assignees: config.dropAssignee ? [] : body.assignees.map((login: string) => ({ login })),
      };
      issues.push(issue);
      return Response.json(issue, { status: 201 });
    }
    const [, number, sub] = /^\/issues\/(\d+)(\/comments)?$/.exec(path) ?? [];
    if (method === "POST" && sub) {
      comments.push({ number: Number(number), body: body.body });
      return Response.json({}, { status: 201 });
    }
    if (method === "PATCH" && number) return Response.json(Object.assign(issues.find((i) => i.number === Number(number))!, body));
    throw new Error(`unexpected request ${method} ${path}`);
  };
  let runId = 0;
  const run = (needs: object, now = T0, key = "production-health") => notifyAlert({
    key, needs, now, fetchImpl, runId: ++runId, name: "正式站巡檢", repository: `${OWNER}/taiwan-intel-dashboard`,
    githubToken: "gh", telegram: { token: "TOKEN", chatId: "987654" }, sleepImpl: async () => {},
  });
  return { issues, comments, telegram, config, run };
}

describe("alertOutcome", () => {
  it.each([
    [{ a: { result: "success" }, b: { result: "success" } }, "success", ""],
    [{ a: { result: "failure" }, b: { result: "skipped" } }, "failure", "a 失敗"],
    [{ a: { result: "cancelled" }, b: { result: "skipped" } }, "failure", "a 逾時或中止"],
    [{ a: { result: "success" }, b: { result: "skipped" } }, "none", ""],
    [{}, "none", ""],
  ])("%j → %s", (needs, status, reason) => {
    expect(alertOutcome(needs)).toEqual({ status, reason });
  });
});

describe("notifyAlert", () => {
  it("第一次失敗開一則指派給擁有者的 issue 並發一則 Telegram", async () => {
    const w = world();
    expect(await w.run(FAIL)).toEqual({ action: "opened", errors: [] });
    expect(w.issues).toHaveLength(1);
    expect(w.issues[0]).toMatchObject({ state: "open", labels: ["alert:production-health"], assignees: [{ login: OWNER }] });
    expect(w.issues[0].body).toMatch(/check 失敗[\s\S]*actions\/runs\/1\n[\s\S]*累計失敗：1 次/);
    expect(w.telegram).toHaveLength(1);
    expect(w.telegram[0]).toMatch(/執行失敗：check 失敗[\s\S]*runs\/1[\s\S]*issues\/101/);
    // 公開 repo：issue 不得帶出 token 或 chat id
    expect(JSON.stringify(w.issues)).not.toMatch(/TOKEN|987654/);
  });

  it("持續失敗只更新同一則內文，Telegram 滿 24 小時才再提醒一則", async () => {
    const w = world();
    for (let h = 0; h <= 49; h += 1) await w.run(FAIL, T0 + h * HOUR);
    expect(w.issues).toHaveLength(1);
    expect(w.comments).toEqual([]);
    expect(w.issues[0].body).toMatch(/runs\/50\n[\s\S]*首次失敗：2026-12-24 11:00（台北時間）\n- 最近失敗：2026-12-26 12:00[\s\S]*累計失敗：50 次/);
    expect(w.telegram).toHaveLength(3); // 第 0、24、48 小時
    expect(w.telegram[1]).toMatch(/仍未恢復（累計 25 次）/);
  });

  it("恢復時留言、關閉並發一則 Telegram；之後正常不再動作；再失敗開新的 issue", async () => {
    const w = world();
    await w.run(FAIL);
    expect(await w.run(OK, T0 + HOUR)).toEqual({ action: "recovered", errors: [] });
    expect(w.issues[0].state).toBe("closed");
    expect(w.comments).toHaveLength(1);
    expect(w.telegram).toHaveLength(2);
    expect(w.telegram[1]).toMatch(/已恢復正常/);
    expect(await w.run(OK, T0 + 2 * HOUR)).toEqual({ action: "none", errors: [] });
    expect(w.telegram).toHaveLength(2);
    await w.run(FAIL, T0 + 3 * HOUR);
    expect(w.issues.map((i) => i.state)).toEqual(["closed", "open"]);
    expect(w.telegram).toHaveLength(3);
  });

  it("Telegram 被封鎖：issue 照開並回報錯誤；下一輪再試，送達後才停止", async () => {
    const w = world();
    w.config.telegram = BLOCKED;
    const first = await w.run(FAIL);
    expect(w.issues).toHaveLength(1);
    expect(first.errors).toEqual(["通知：Telegram 未送達：error_code=403 Forbidden: bot was blocked by the user"]);
    w.config.telegram = { ok: true };
    expect((await w.run(FAIL, T0 + HOUR)).errors).toEqual([]);
    await w.run(FAIL, T0 + 2 * HOUR);
    expect(w.telegram).toHaveLength(2); // 一則被拒、一則送達
    expect(w.issues[0].body).toContain("累計失敗：3 次");
  });

  it("Telegram 被封鎖時，沒有告警的正常執行不發送也不報錯；有告警時仍先關閉 issue", async () => {
    const w = world();
    w.config.telegram = BLOCKED;
    expect(await w.run(OK)).toEqual({ action: "none", errors: [] });
    expect(w.telegram).toEqual([]);
    await w.run(FAIL);
    expect((await w.run(OK)).errors).toHaveLength(1);
    expect(w.issues[0].state).toBe("closed");
  });

  it("GitHub API 失敗不擋 Telegram", async () => {
    const w = world();
    w.config.githubDown = true;
    const r = await w.run(FAIL);
    expect(w.telegram).toHaveLength(1);
    expect(r.errors).toEqual(["告警 issue：GitHub API HTTP 503"]);
  });

  it("指派沒生效要報錯", async () => {
    const w = world();
    w.config.dropAssignee = true;
    expect((await w.run(FAIL)).errors.join()).toMatch(/未能指派/);
  });

  it("外人開的同標籤 issue、另一個 workflow 的告警都不影響狀態；重複的告警恢復時一併關閉", async () => {
    const w = world();
    const base = { state: "open", body: "", title: "", labels: ["alert:production-health"], assignees: [] };
    w.issues.push({ ...base, number: 1, user: { login: "someone" } });
    await w.run(FAIL, T0, "update-and-deploy");
    expect((await w.run(FAIL)).action).toBe("opened");
    w.issues.push({ ...base, number: 2, user: { login: "github-actions[bot]" } });
    await w.run(OK);
    const state = Object.fromEntries(w.issues.map((i) => [i.number, i.state]));
    expect(state).toEqual({ 1: "open", 102: "open", 103: "closed", 2: "closed" });
    expect(w.telegram.filter((t) => t.includes("已恢復"))).toHaveLength(1);
  });

  it("只有略過、沒有失敗的執行不改變狀態", async () => {
    const w = world();
    await w.run(FAIL);
    expect(await w.run({ check: { result: "skipped" } })).toEqual({ action: "none", errors: [] });
    expect(w.issues[0].state).toBe("open");
  });
});

describe("sendTelegram", () => {
  const send = (fetchImpl: unknown, over = {}) => sendTelegram("x", { token: "123:SECRET", chatId: "987654", fetchImpl, ...over });
  it("缺設定、逾時、非 JSON 與空回應都算未送達", async () => {
    await expect(send(null, { token: "" })).rejects.toThrow(/未設定/);
    await expect(send(async () => { throw new DOMException("x", "TimeoutError"); })).rejects.toThrow(/TimeoutError/);
    await expect(send(async () => new Response(""))).rejects.toThrow(/未送達/);
    await expect(send(async () => Response.json({}))).rejects.toThrow(/error_code=無/);
  });
  it("錯誤訊息遮掉 token 與 chat id", async () => {
    const error = await send(async () => Response.json({ ok: false, error_code: 400, description: "bad 123:SECRET chat 987654\n::x" })).catch((e: Error) => e);
    expect(error.message).toBe("Telegram 未送達：error_code=400 bad *** chat *** ::x");
  });
});

describe("告警 workflow 契約", () => {
  const load = (file: string) => YAML.parse(readFileSync(`.github/workflows/${file}`, "utf8"));
  it.each([["production-health", ["check"]], ["update-and-deploy", ["operating-state", "fetch", "save-state", "audit", "build-approved", "deploy"]]])(
    "%s：成功與失敗都執行、整個 run 被取消時不執行，issues: write 只給通知 job", (key, needs) => {
      const workflow = load(`${key}.yml`);
      const { notify, ...others } = workflow.jobs;
      expect([notify.needs].flat()).toEqual(needs);
      expect(notify.if).toBe("${{ always() && !cancelled() && github.ref == 'refs/heads/main' }}");
      expect(notify.permissions).toEqual({ contents: "read", issues: "write" });
      expect(notify.steps.at(-1).run).toBe(`node scripts/notify-alert.mjs ${key}`);
      expect(notify.steps.at(-1).env.NEEDS).toBe("${{ toJSON(needs) }}");
      expect(JSON.stringify([workflow.permissions ?? {}, others])).not.toMatch(/"issues"|TELEGRAM/);
      // 同一 workflow 的 run 必須排隊，否則兩個 run 可能同時開 issue。
      expect(workflow.concurrency.group).toMatch(/^[a-z-]+$/);
    });

  it("測試訊息只能在 main 手動勾選後發送，且沒有 issue 權限", () => {
    const workflow = load("alert-test.yml");
    expect(Object.keys(workflow.on)).toEqual(["workflow_dispatch"]);
    expect(workflow.on.workflow_dispatch.inputs.send.default).toBe(false);
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(workflow.jobs.test.if).toBe("${{ inputs.send && github.ref == 'refs/heads/main' }}");
    expect(workflow.jobs.test.steps.at(-1).run).toBe("node scripts/notify-alert.mjs --test");
  });
});
