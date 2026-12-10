import type { IntelEvent } from "../types/event";
import { esc } from "../utils/escape";
import { isOfficialRecord, type AskPlan, type AskStats } from "../search";
import { searchOfficialLinkHtml } from "../utils/policeKnowledgeLinks";

type AskEvent = { id: string; title: string; time?: string; place?: string; category?: string; summary?: string; source?: string; reports?: string };
type Turn = { question: string; events: IntelEvent[]; notes?: Record<string, string>; stats?: AskStats; fallback: boolean; reusedPrevious?: boolean; history: { question: string; answer: string }[]; status: "loading" | "success" | "error" | "empty"; answer?: string; error?: string };
type Retrieval = { events: IntelEvent[]; notes?: Record<string, string>; stats?: AskStats; fallback: boolean; reusedPrevious?: boolean };
type History = { question: string; answer: string }[];
type Planner = (question: string, history: History, signal: AbortSignal) => Promise<AskPlan | null>;

/** 請 AI 把問題轉成檢索條件；任何失敗都回 null，由呼叫端改用關鍵字檢索。 */
export async function fetchAskPlan(question: string, history: History, signal: AbortSignal): Promise<AskPlan | null> {
  try {
    const response = await fetch("/api/ask-plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(history.length ? { question, history } : { question }), signal });
    if (!response.ok) return null;
    const plan = await response.json();
    return plan && Array.isArray(plan.keywords) ? plan as AskPlan : null;
  } catch {
    return null;
  }
}

function truncate(value: string, max: number): string { return [...value].slice(0, max).join(""); }
// 台灣無日光節約時間，固定 UTC+8；不用 Intl 以免各環境插入不同空白字元。
function formatTaipei(time: number): string {
  const d = new Date(time + 8 * 3_600_000), pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
function formatEventTime(value: string): string {
  const time = Date.parse(value);
  return Number.isFinite(time) ? formatTaipei(time) : "時間未提供";
}
function toAskEvent(event: IntelEvent, note?: string): AskEvent {
  return { id: truncate(event.id, 120), title: truncate(event.title, 200), time: truncate(event.timestamp || "", 80), place: truncate(event.region || "", 80), category: truncate(event.category || "", 80), summary: truncate(event.summary || "", 300), ...(note ? { reports: truncate(note, 160) } : {}), source: truncate(`${event.source?.name || ""}${event.source?.authority === "official" || isOfficialRecord(event) ? "（官方）" : ""}`, 80) };
}

function linkedText(text: string, events: AskEvent[], citations: Set<number>): string {
  // 「[編號]」是模型照抄提示詞的佔位字，和無效編號一樣刪掉。
  return esc(text).replace(/\[(\d+|編號)\]/g, (_match, raw: string) => {
    const number = Number(raw), event = events[number - 1];
    if (!Number.isSafeInteger(number) || !event) return "";
    citations.add(number);
    return `<button type="button" class="rel-link" data-rel="${esc(event.id)}" aria-label="引用 ${number}：${esc(event.title)}">[${number}]</button>`;
  });
}

export function renderAskAnswer(answer: string, events: AskEvent[]): { answerHtml: string; citationHtml: string; citations: number[] } {
  const citations = new Set<number>();
  const lines = answer.split(/\r?\n/);
  const blocks: string[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length) {
      blocks.push(`<ul>${bullets.map(item => `<li>${linkedText(item, events, citations)}</li>`).join("")}</ul>`);
      bullets = [];
    }
  };
  for (const line of lines) {
    const bullet = /^\s*[-•]\s+(.*)$/.exec(line);
    if (bullet) { bullets.push(bullet[1]); continue; }
    flush();
    if (line.trim()) blocks.push(`<p>${linkedText(line, events, citations)}</p>`);
  }
  flush();
  const ordered = [...citations].sort((a, b) => a - b);
  const citationHtml = ordered.map(number => `<li><span>[${number}]</span> <button type="button" class="rel-link" data-rel="${esc(events[number - 1]!.id)}" aria-label="引用 ${number}：${esc(events[number - 1]!.title)}">${esc(events[number - 1]!.title)}</button></li>`).join("");
  return { answerHtml: blocks.join(""), citationHtml, citations: ordered };
}

export function formatCitationTimeRange(events: AskEvent[]): string {
  const times = events.map(event => Date.parse(event.time || "")).filter(Number.isFinite).sort((a, b) => a - b);
  if (!times.length) return "";
  const first = formatTaipei(times[0]!);
  return times.length === 1 || times[0] === times[times.length - 1] ? `引用事件時間：${first}` : `引用事件時間：${first}–${formatTaipei(times[times.length - 1]!)}`;
}

async function ask(body: unknown, signal: AbortSignal, onDelta: (text: string) => void): Promise<{ answer?: string; error?: string }> {
  const response = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    return { error: typeof payload?.error === "string" ? truncate(payload.error, 80) : "AI 暫時無法回答，請稍後再試" };
  }
  if (!response.headers.get("content-type")?.includes("application/x-ndjson") || !response.body) {
    const payload = await response.json().catch(() => null);
    return typeof payload?.answer === "string" ? { answer: payload.answer } : { error: typeof payload?.error === "string" ? truncate(payload.error, 80) : "AI 暫時無法回答，請稍後再試" };
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = "", answer = "", error: string | undefined, done = false;
  const consume = (line: string) => {
    if (!line.trim()) return;
    try {
      const item = JSON.parse(line);
      if (item.type === "delta" && typeof item.text === "string") { answer += item.text; onDelta(item.text); }
      else if (item.type === "done") done = true;
      else if (item.type === "error") { done = true; error = typeof item.error === "string" ? truncate(item.error, 80) : "AI 暫時無法回答，請稍後再試"; }
    } catch { /* ignore malformed NDJSON lines */ }
  };
  while (!done) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    const lines = buffer.split("\n"); buffer = lines.pop() || ""; lines.forEach(consume);
  }
  buffer += decoder.decode();
  if (buffer) consume(buffer);
  return error ? { error } : done ? { answer } : { error: "AI 暫時無法回答，請稍後再試" };
}

export function createAskAi(container: HTMLElement, onFocus: (id: string) => void, retrieve: (question: string, previousEvents?: IntelEvent[], plan?: AskPlan | null) => Retrieval, isMobile: () => boolean, planner?: Planner) {
  const turns: Turn[] = [];
  let search = "";
  let open = false;
  let opener: HTMLElement | null = null;
  let sending = false;
  let controller: AbortController | undefined;
  let expandedSources = new Set<number>();
  container.innerHTML = `<header class="ask-panel-head"><div><h2 id="ask-panel-title">問 AI</h2><p>依站內近期事件回答並附來源；會參考同一段對話最近 3 題</p></div><div class="ask-panel-actions"><button type="button" data-clear aria-label="開始新對話">新對話</button><button type="button" data-close aria-label="關閉問 AI"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div></header><div class="ask-panel-content"><div class="ask-suggestions"></div><div class="ask-turns"></div><div class="ask-live" aria-live="polite"></div></div><form class="ask-composer"><textarea aria-label="輸入問題" placeholder="輸入問題，Enter 送出" maxlength="200" rows="1"></textarea><button type="submit" aria-label="送出問題">送出</button></form>`;
  container.setAttribute("role", "dialog");
  container.setAttribute("aria-labelledby", "ask-panel-title");
  container.hidden = true;
  const textarea = container.querySelector<HTMLTextAreaElement>("textarea")!;

  function render(): void {
    container.setAttribute("aria-modal", String(isMobile()));
    const suggestions = container.querySelector<HTMLElement>(".ask-suggestions")!;
    const turnsEl = container.querySelector<HTMLElement>(".ask-turns")!;
    const live = container.querySelector<HTMLElement>(".ask-live")!;
    suggestions.innerHTML = turns.length ? "" : [search ? `依目前搜尋回答：${search}` : "", "今天有哪些高風險事件？", "最近有哪些詐騙案件？", "最近有颱風或豪雨災情嗎？", "最近國防與共軍有什麼動態？"].filter(Boolean).map((q, i) => `<button type="button" data-suggestion="${i}">${esc(q)}</button>`).join("");
    turnsEl.innerHTML = turns.map((turn, index) => {
      const events = turn.events.map(event => toAskEvent(event));
      const officialLink = searchOfficialLinkHtml(turn.question);
      let response = "";
      if (turn.fallback) response += `<p class="ask-fallback">${turn.reusedPrevious ? `找不到直接相符的事件，沿用上一題的 ${turn.events.length} 則事件回答` : `找不到直接相符的事件，改依目前列表前 ${turn.events.length} 則回答`}</p>`;
      if (turn.status === "loading" && !turn.answer) response += `<p class="empty">${turn.events.length ? "AI 回答產生中…" : "正在找相關事件…"}</p>`;
      else if (turn.status === "empty") { response += `<p class="empty">站內沒有可供回答的事件</p>`; if (officialLink) response += `<p class="ask-official-link">${officialLink}</p>`; }
      else if (turn.status === "error") response += `<p class="empty">${esc(turn.error || "AI 暫時無法回答，請稍後再試")}</p><button class="ask-neutral" type="button" data-retry="${index}">重試</button>`;
      else if (turn.answer !== undefined) {
        const rendered = renderAskAnswer(turn.answer, events);
        const citations = rendered.citations;
        const visible = expandedSources.has(index) ? citations : citations.slice(0, 3);
        const sourceCards = visible.map(n => { const event = events[n - 1]!; return `<article class="ask-source-card"><div><span>[${n}]</span> <button type="button" class="rel-link" data-rel="${esc(event.id)}" aria-label="引用 ${n}：${esc(event.title)}">${esc(event.title)}</button></div><small>${esc(formatEventTime(event.time || ""))}・${esc(event.place || "地點未提供")}</small></article>`; }).join("");
        const more = Math.max(0, citations.length - 3);
        response += `${citations.length ? `<div class="ask-sources">${sourceCards}${more ? `<button type="button" class="ask-neutral" data-expand="${index}" aria-expanded="${expandedSources.has(index)}">${expandedSources.has(index) ? "收合來源" : `顯示其他 ${more} 則來源`}</button>` : ""}</div>` : ""}`;
        const timeRange = formatCitationTimeRange(citations.map(n => events[n - 1]!));
        response += `${timeRange ? `<p class="ask-time-range">${esc(timeRange)}</p>` : ""}<div class="ask-answer-body">${rendered.answerHtml}</div><p class="empty ask-disclaimer">AI 依站內 ${turn.events.length} 則事件${turn.stats ? "與統計" : ""}產生，可能有誤，請點引用核對原始報導${turn.stats ? "；數字是站內收錄的新聞與公告數，不是官方統計" : ""}</p>`;
        if (turn.status === "success" && officialLink) response += `<p class="ask-official-link">${officialLink}</p>`;
      }
      return `<article class="ask-turn" data-turn-index="${index}"><p class="ask-question">${esc(turn.question)}</p><div class="ask-response">${response}</div></article>`;
    }).join("");
    const latest = turns.at(-1);
    const liveMessage = latest?.status === "loading" ? "AI 回答產生中…" : latest?.status === "error" ? latest.error || "AI 暫時無法回答，請稍後再試" : latest?.status === "empty" ? "站內沒有可供回答的事件" : latest?.status === "success" ? "AI 回答完成" : "";
    live.textContent = liveMessage;
    if (liveMessage) live.setAttribute("role", "status"); else live.removeAttribute("role");
    const submit = container.querySelector<HTMLButtonElement>(".ask-composer button")!;
    submit.disabled = false;
    submit.type = sending ? "button" : "submit";
    submit.className = sending ? "ask-neutral" : "";
    if (sending) { submit.dataset.stop = ""; submit.setAttribute("aria-label", "停止回答"); submit.textContent = "停止"; }
    else { delete submit.dataset.stop; submit.removeAttribute("aria-label"); submit.textContent = "送出"; }
    suggestions.querySelectorAll<HTMLButtonElement>("button").forEach(button => { button.disabled = sending; });
    requestAnimationFrame(() => { const content = container.querySelector<HTMLElement>(".ask-panel-content")!; content.scrollTop = content.scrollHeight; });
  }

  function show(trigger: HTMLElement | null): void {
    if (trigger) opener = trigger;
    open = true;
    container.hidden = false;
    container.classList.add("is-open");
    document.body.classList.toggle("ask-panel-open", isMobile());
    render();
    requestAnimationFrame(() => textarea.focus());
    for (const button of document.querySelectorAll<HTMLElement>("[data-ask-trigger]")) button.setAttribute("aria-expanded", "true");
  }
  function close(): void {
    open = false;
    container.classList.remove("is-open");
    container.hidden = true;
    document.body.classList.remove("ask-panel-open");
    for (const button of document.querySelectorAll<HTMLElement>("[data-ask-trigger]")) button.setAttribute("aria-expanded", "false");
    opener?.focus();
  }
  async function requestTurn(turn: Turn, index: number): Promise<void> {
    if (sending || !turn.events.length) return;
    sending = true; controller = new AbortController(); turn.status = "loading"; turn.answer = ""; turn.error = undefined; render();
    const body = { question: turn.question, events: turn.events.map(event => toAskEvent(event, turn.notes?.[event.id])), ...(turn.stats ? { stats: turn.stats } : {}), history: turn.history, stream: true };
    try {
      const result = await ask(body, controller.signal, text => {
        turn.answer = (turn.answer || "") + text;
        const article = container.querySelectorAll<HTMLElement>(".ask-turn")[index];
        const answer = article?.querySelector<HTMLElement>(".ask-answer-body");
        if (!answer || !article) { render(); return; } // 第一段字：從「產生中」換成回答區
        const events = turn.events.map(event => toAskEvent(event)), rendered = renderAskAnswer(turn.answer!, events);
        answer.innerHTML = rendered.answerHtml;
        const response = article.querySelector<HTMLElement>(".ask-response")!;
        let sources = response.querySelector<HTMLElement>(".ask-sources");
        if (!rendered.citations.length) sources?.remove();
        else {
          if (!sources) { sources = document.createElement("div"); sources.className = "ask-sources"; response.insertBefore(sources, response.querySelector(".ask-time-range") || answer); }
          const visible = expandedSources.has(index) ? rendered.citations : rendered.citations.slice(0, 3);
          const cards = visible.map(n => { const event = events[n - 1]!; return `<article class="ask-source-card"><div><span>[${n}]</span> <button type="button" class="rel-link" data-rel="${esc(event.id)}" aria-label="引用 ${n}：${esc(event.title)}">${esc(event.title)}</button></div><small>${esc(formatEventTime(event.time || ""))}・${esc(event.place || "地點未提供")}</small></article>`; }).join("");
          const more = Math.max(0, rendered.citations.length - 3);
          sources.innerHTML = cards + (more ? `<button type="button" class="ask-neutral" data-expand="${index}" aria-expanded="${expandedSources.has(index)}">${expandedSources.has(index) ? "收合來源" : `顯示其他 ${more} 則來源`}</button>` : "");
        }
        const range = formatCitationTimeRange(rendered.citations.map(n => events[n - 1]!));
        let rangeElement = response.querySelector<HTMLElement>(".ask-time-range");
        if (range) {
          if (!rangeElement) { rangeElement = document.createElement("p"); rangeElement.className = "ask-time-range"; response.insertBefore(rangeElement, answer); }
          rangeElement.textContent = range;
        } else rangeElement?.remove();
      });
      if (result.error) { turn.status = "error"; turn.error = result.error; }
      else { turn.status = "success"; turn.answer = result.answer || ""; }
    } catch {
      if (controller?.signal.aborted) { turn.status = "success"; turn.answer = (turn.answer || "") + "\uFF08\u5DF2\u505C\u6B62\uFF09"; }
      else { turn.status = "error"; turn.error = "AI \u66AB\u6642\u7121\u6CD5\u56DE\u7B54\uFF0C\u8ACB\u7A0D\u5F8C\u518D\u8A66"; }
    } finally { sending = false; controller = undefined; render(); }
  }
  async function send(question: string): Promise<void> {
    const clean = question.trim(); if (!clean || sending) return;
    textarea.value = ""; textarea.style.height = "auto";
    const previous = [...turns].reverse().find(item => item.status === "success" && item.answer !== undefined);
    const history = turns.filter(item => item.status === "success" && item.answer !== undefined).slice(-3).map(item => ({ question: item.question, answer: truncate(item.answer!, 800) }));
    const turn: Turn = { question: clean, events: [], fallback: false, history, status: "loading" };
    turns.push(turn); if (turns.length > 10) turns.shift(); expandedSources.clear();
    let plan: AskPlan | null = null;
    if (planner) {
      sending = true; controller = new AbortController(); render();
      plan = await planner(clean, history, controller.signal);
      const stopped = controller.signal.aborted;
      sending = false; controller = undefined;
      // 擬條件時按停止：撤回這一題，問題放回輸入框。
      // 按「新對話」時這一題已被清掉，不必放回。
      if (stopped) { const index = turns.indexOf(turn); if (index >= 0) { turns.splice(index, 1); textarea.value = clean; } render(); return; }
    }
    const result = planner ? retrieve(clean, previous?.events, plan) : retrieve(clean, previous?.events), selected = result.reusedPrevious && previous ? previous.events : result.events;
    Object.assign(turn, { events: selected.slice(0, 20), notes: result.reusedPrevious && previous ? previous.notes : result.notes, stats: result.reusedPrevious ? undefined : result.stats, fallback: result.fallback, reusedPrevious: result.reusedPrevious, status: selected.length ? "loading" : "empty" });
    render();
    if (turn.status !== "empty") await requestTurn(turn, turns.indexOf(turn));
  }
  container.addEventListener("click", event => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("[data-stop]")) { controller?.abort(); return; }
    const ref = target.closest<HTMLButtonElement>("button[data-rel]");
    if (ref?.dataset.rel) { onFocus(ref.dataset.rel); if (isMobile()) close(); return; }
    if (target.closest("[data-close]")) { close(); return; }
    if (target.closest("[data-clear]")) { controller?.abort(); turns.splice(0); expandedSources.clear(); render(); return; }
    const suggestion = target.closest<HTMLButtonElement>("[data-suggestion]");
    if (suggestion && !sending) void send(suggestion.textContent?.replace(/^依目前搜尋回答：/, "") || "");
    const retry = target.closest<HTMLButtonElement>("[data-retry]");
    if (retry && !sending) { const index = Number(retry.dataset.retry), turn = turns[index]; if (turn) void requestTurn(turn, index); }
    const expand = target.closest<HTMLButtonElement>("[data-expand]");
    if (expand) { const i = Number(expand.dataset.expand); expandedSources.has(i) ? expandedSources.delete(i) : expandedSources.add(i); render(); }
  });
  container.querySelector<HTMLFormElement>(".ask-composer")!.addEventListener("submit", event => { event.preventDefault(); void send(textarea.value); });
  textarea.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    void send(textarea.value);
  });
  textarea.addEventListener("input", () => { textarea.style.height = "auto"; textarea.style.height = `${Math.min(textarea.scrollHeight, parseFloat(getComputedStyle(textarea).lineHeight || "24") * 4)}px`; });
  container.addEventListener("keydown", event => { if (event.key === "Escape" && open) { event.preventDefault(); close(); } });

  return {
    open(trigger: HTMLElement | null, question?: string, submit = false): void { show(trigger); if (question) { textarea.value = question; if (submit) void send(question); } },
    updateSearch(value: string): void { search = value.trim(); if (!turns.length) render(); },
    isOpen: () => open,
    close,
  };
}
