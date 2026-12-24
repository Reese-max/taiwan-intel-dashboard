// 失敗通知：以「有沒有開著的告警 issue」當狀態。第一次失敗開 issue 並指派給 repo 擁有者、發一則 Telegram；
// 持續失敗只更新同一則 issue 的內文，Telegram 每 24 小時最多提醒一次；恢復時留言、關閉並發一則 Telegram。
// 兩個管道互不阻擋：其中一個失敗時另一個照做，最後才以非零結束。
// 用法：NEEDS='${{ toJSON(needs) }}' node scripts/notify-alert.mjs production-health
//       node scripts/notify-alert.mjs --test   （只發一則 Telegram 測試訊息，不碰 issue）
import { setTimeout as sleep } from "node:timers/promises";
import { githubRequest } from "./dispatch-next-refresh.mjs";
import { isMainModule } from "./lib/is-main.mjs";

export const REMINDER_INTERVAL_MS = 24 * 60 * 60_000;
const ISSUE_AUTHOR = "github-actions[bot]";
const STATE = /<!-- alert-state (\{.*?\}) -->/;

// 整個 run 被取消（新版本取代或手動取消）時，workflow 以 !cancelled() 不啟動通知 job；
// 走到這裡還有單一 job 是 cancelled，代表它逾時，要當成失敗。
export function alertOutcome(needs) {
  const entries = Object.entries(needs ?? {});
  const failed = entries.filter(([, job]) => job?.result === "failure" || job?.result === "cancelled");
  if (failed.length) {
    return { status: "failure", reason: failed.map(([name, job]) => `${name} ${job.result === "failure" ? "失敗" : "逾時或中止"}`).join("、") };
  }
  return { status: entries.length && entries.every(([, job]) => job?.result === "success") ? "success" : "none", reason: "" };
}

const taipei = (iso) => `${new Date(Date.parse(iso) + 8 * 3600e3).toISOString().slice(0, 16).replace("T", " ")}（台北時間）`;

export function renderIssueBody({ name, reason, runUrl, state }) {
  return [
    `「${name}」執行失敗。持續失敗時只更新這段內文；恢復後會自動留言並關閉。`,
    "",
    `- 原因：${reason}`,
    `- 最近一次執行：${runUrl}`,
    `- 首次失敗：${taipei(state.firstSeen)}`,
    `- 最近失敗：${taipei(state.lastSeen)}`,
    `- 累計失敗：${state.count} 次`,
    "",
    `<!-- alert-state ${JSON.stringify(state)} -->`,
  ].join("\n");
}

function readState(body, nowIso) {
  let saved = {};
  try { saved = JSON.parse(STATE.exec(body ?? "")?.[1] ?? "{}"); } catch { /* 內文被改壞就重新計數。 */ }
  return {
    count: Number.isInteger(saved.count) ? saved.count : 0,
    firstSeen: Number.isFinite(Date.parse(saved.firstSeen)) ? saved.firstSeen : nowIso,
    lastTelegramAt: Number.isFinite(Date.parse(saved.lastTelegramAt)) ? saved.lastTelegramAt : null,
  };
}

// 只有 ok:true 算送達。錯誤訊息只含 Telegram 的 error_code／description 或連線錯誤代碼，不含 token 與 chat id。
export async function sendTelegram(text, { token, chatId, fetchImpl = fetch }) {
  if (!token || !chatId) throw new Error("Telegram 未送達：TELEGRAM_BOT_TOKEN／TELEGRAM_CHAT_ID 未設定");
  let result;
  try {
    const response = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(15_000),
    });
    result = await response.json();
  } catch (error) {
    throw new Error(`Telegram 未送達：${error?.cause?.code || error?.name || "連線失敗"}`);
  }
  if (result?.ok === true) return;
  const description = String(result?.description ?? "無說明").replaceAll(token, "***").replaceAll(String(chatId), "***").replace(/\s+/g, " ");
  throw new Error(`Telegram 未送達：error_code=${result?.error_code ?? "無"} ${description}`);
}

export async function notifyAlert({
  key,
  needs,
  name = process.env.GITHUB_WORKFLOW,
  repository = process.env.GITHUB_REPOSITORY,
  runId = process.env.GITHUB_RUN_ID,
  githubToken = process.env.GITHUB_TOKEN,
  telegram = { token: process.env.TG_TOKEN, chatId: process.env.TG_CHAT },
  now = Date.now(),
  fetchImpl = fetch,
  sleepImpl = sleep,
}) {
  const { status, reason } = alertOutcome(needs);
  if (status === "none") return { action: "none", errors: [] };

  const api = `https://api.github.com/repos/${repository}`;
  // POST 不重試：回應遺失時重送會多開一則 issue 或多留一次言。
  const request = async (path, method = "GET", body) =>
    (await githubRequest(`${api}${path}`, { token: githubToken, fetchImpl, sleepImpl, method, body, attempts: method === "POST" ? 1 : 3 })).json();
  const label = `alert:${key}`;
  const [owner, project] = repository.split("/");
  const runUrl = `https://github.com/${repository}/actions/runs/${runId}`;
  const nowIso = new Date(now).toISOString();
  const errors = [];
  const attempt = async (what, task) => {
    try { return await task(); } catch (error) { errors.push(`${what}：${error.message}`); }
  };
  const telegramSend = (text) => attempt("通知", async () => { await sendTelegram(text, { ...telegram, fetchImpl }); return true; });
  // 公開 repo 任何人都能開 issue，但只有維護者能加標籤；再核對作者，避免外人偽造告警狀態。
  const findOpen = async () => (await request(`/issues?state=open&labels=${encodeURIComponent(label)}&sort=created&direction=asc&per_page=100`))
    .filter((issue) => issue.user?.login === ISSUE_AUTHOR && !issue.pull_request);

  if (status === "success") {
    const open = await attempt("查詢告警 issue", findOpen);
    if (!open?.length) return { action: "none", errors };
    for (const { number } of open) {
      await attempt(`留言 #${number}`, () => request(`/issues/${number}/comments`, "POST", { body: `已恢復正常：${runUrl}` }));
      await attempt(`關閉 #${number}`, () => request(`/issues/${number}`, "PATCH", { state: "closed", state_reason: "completed" }));
    }
    await telegramSend(`✅ ${project}「${name}」已恢復正常\n${runUrl}`);
    return { action: "recovered", errors };
  }

  let issue;
  let state = { ...readState("", nowIso), count: 1, lastSeen: nowIso };
  const save = () => request(`/issues/${issue.number}`, "PATCH", { body: renderIssueBody({ name, reason, runUrl, state }) });
  let action = "updated";
  await attempt("告警 issue", async () => {
    [issue] = await findOpen();
    if (issue) {
      const saved = readState(issue.body, nowIso);
      state = { ...saved, count: saved.count + 1, lastSeen: nowIso };
      await save();
      return;
    }
    action = "opened";
    // 標籤是辨識狀態的依據，先確定存在（422＝已存在）；建不出來就不開 issue，免得每輪都多開一則。
    await request("/labels", "POST", { name: label, color: "d73a4a", description: "自動告警，請勿手動加減" }).catch((error) => {
      if (!/HTTP 422$/.test(error.message)) throw error;
    });
    issue = await request("/issues", "POST", {
      title: `[告警] ${name}執行失敗`,
      body: renderIssueBody({ name, reason, runUrl, state }),
      labels: [label],
      assignees: [owner],
    });
    if (!issue.assignees?.some(({ login }) => login === owner)) throw new Error(`#${issue.number} 未能指派給 repo 擁有者`);
  });

  // 只記「送達」的時間：沒送達的下一輪失敗會再試，送達後 24 小時內不再發。issue 狀態讀不到時寧可多發。
  if (!state.lastTelegramAt || now - Date.parse(state.lastTelegramAt) >= REMINDER_INTERVAL_MS) {
    const headline = state.count > 1 ? `仍未恢復（累計 ${state.count} 次）` : "執行失敗";
    if (await telegramSend(`⚠️ ${project}「${name}」${headline}：${reason}\n${runUrl}${issue ? `\n追蹤：https://github.com/${repository}/issues/${issue.number}` : ""}`)) {
      state.lastTelegramAt = nowIso;
      if (issue) await attempt("記錄通知時間", save);
    }
  }
  return { action, errors };
}

async function main() {
  const [key] = process.argv.slice(2);
  if (key === "--test") {
    await sendTelegram("🔔 taiwan-intel-dashboard 告警測試：收到這則代表 Telegram 通知正常。", { token: process.env.TG_TOKEN, chatId: process.env.TG_CHAT });
    console.log("Telegram 測試訊息已送達（ok:true）");
    return;
  }
  if (!/^[a-z-]+$/.test(key ?? "")) throw new Error("用法：notify-alert.mjs <workflow 代號> | --test");
  const { action, errors } = await notifyAlert({ key, needs: JSON.parse(process.env.NEEDS ?? "") });
  console.log(`NOTIFY_ALERT ${action}`);
  for (const error of errors) console.error(`::error::${error}`);
  if (errors.length) process.exitCode = 1;
}

if (isMainModule(import.meta.url)) {
  main().catch((error) => {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
