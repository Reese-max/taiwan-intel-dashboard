import type { IntelEvent } from "../types/event";
import { esc } from "../utils/escape";

type AskEvent = { id: string; title: string; time?: string; place?: string; category?: string; summary?: string };

function truncate(value: string, max: number): string {
  return [...value].slice(0, max).join("");
}

export function renderAskAnswer(answer: string, events: AskEvent[]): { answerHtml: string; citationHtml: string; citations: number[] } {
  const citations = new Set<number>();
  const answerHtml = esc(answer).replace(/\[(\d+)\]/g, (match, raw: string) => {
    const number = Number(raw), event = events[number - 1];
    if (!Number.isSafeInteger(number) || !event) return match;
    citations.add(number);
    return `<button type="button" class="rel-link" data-rel="${esc(event.id)}" aria-label="引用 ${number}：${esc(event.title)}">[${number}]</button>`;
  });
  const ordered = [...citations].sort((a, b) => a - b);
  const citationHtml = ordered.map(number => {
    const event = events[number - 1]!;
    return `<li><span>[${number}]</span> <button type="button" class="rel-link" data-rel="${esc(event.id)}">${esc(event.title)}</button></li>`;
  }).join("");
  return { answerHtml, citationHtml, citations: ordered };
}

function toAskEvent(event: IntelEvent): AskEvent {
  return {
    id: truncate(event.id, 120),
    title: truncate(event.title, 200),
    time: truncate(event.timestamp || "", 80),
    place: truncate(event.region || "", 80),
    category: truncate(event.category || "", 80),
    summary: truncate(event.summary || "", 300),
  };
}

export function createAskAi(container: HTMLElement, onFocus: (id: string) => void) {
  let version = 0;
  let query = "";
  let results: IntelEvent[] = [];
  let hadResults = false;
  let controller: AbortController | undefined;

  container.addEventListener("click", event => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const focusButton = target.closest<HTMLButtonElement>("button[data-rel]");
    if (focusButton?.dataset.rel) { onFocus(focusButton.dataset.rel); return; }
    if (target.closest("button[data-ask]")) void ask();
  });

  function shell(body: string): void {
    container.innerHTML = `<h2>問 AI（依站內搜尋結果回答）</h2>${body}`;
  }

  function button(disabled = false): string {
    return `<button type="button" class="ask-ai-button" data-ask${disabled ? " disabled" : ""}>用 AI 回答</button>`;
  }

  async function ask(): Promise<void> {
    if (!query.trim() || !results.length) return;
    const requestVersion = version;
    const sourceEvents = results.slice(0, 20).map(toAskEvent);
    const sources = sourceEvents;
    controller = new AbortController();
    const activeController = controller;
    // 比 worker 的 25 秒上游逾時長，讓 worker 先回可讀的錯誤。
    const timer = setTimeout(() => activeController.abort(), 30_000);
    shell('<p class="empty" role="status">AI 回答產生中…</p>' + button(true));
    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: query.trim(), events: sources }),
        signal: activeController.signal,
      });
      const payload = await response.json().catch(() => null);
      if (requestVersion !== version) return;
      if (!response.ok || typeof payload?.answer !== "string") {
        const message = typeof payload?.error === "string" ? truncate(payload.error, 80) : "AI 暫時無法回答，仍可查看站內結果";
        shell(`<p class="empty" role="status">${esc(message)}</p>${button()}`);
        return;
      }
      const rendered = renderAskAnswer(payload.answer, sources);
      shell(`<article class="event-card ask-ai-answer"><p>${rendered.answerHtml}</p>${rendered.citationHtml ? `<ol>${rendered.citationHtml}</ol>` : ""}<p class="empty">AI 依站內 ${sources.length} 則事件產生，可能有誤，請點引用核對原始報導</p></article>${button()}`);
    } catch {
      if (requestVersion === version) shell(`<p class="empty" role="status">AI 暫時無法回答，仍可查看站內結果</p>${button()}`);
    } finally {
      clearTimeout(timer);
      if (controller === activeController) controller = undefined;
    }
  }

  return (nextQuery: string | undefined, nextResults: IntelEvent[]): void => {
    const next = nextQuery?.trim() ?? "";
    const changed = next !== query;
    const hasResults = nextResults.length > 0;
    // 同一查詢的重新整理（聚焦、定時刷新）不中斷進行中的回答；只有查詢改變才作廢。
    if (changed) {
      version++;
      controller?.abort();
      controller = undefined;
    }
    results = nextResults;
    if (!changed && controller) { hadResults = hasResults; return; }
    container.hidden = !next;
    if (!next) { query = ""; container.innerHTML = ""; return; }
    query = next;
    if (changed || !container.innerHTML || hadResults !== hasResults) {
      const noResults = !hasResults;
      shell(`${noResults ? '<p class="empty" role="status">站內沒有相關事件可供回答</p>' : ""}${button(noResults)}`);
    }
    hadResults = hasResults;
  };
}
