const DAYS = new Set(["1", "2", "3", "7", "30"]);
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”" };

function plainText(value) {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, key) => {
      if (!key.startsWith("#")) return ENTITIES[key.toLowerCase()] ?? entity;
      const code = key[1].toLowerCase() === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
    }).replace(/<[^>]*>/g, "").trim();
}

function parseRss(xml) {
  if (!/<rss\b/i.test(xml) || !/<channel\b/i.test(xml)) throw new Error("上游不是 RSS");
  const items = [];
  for (const [, body] of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const tag = name => plainText(body.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}>`, "i"))?.[1] ?? "");
    const source = tag("source");
    // Google News 會在標題尾加「 - 來源」；去掉才能和站內標題比對重複。
    const fullTitle = tag("title");
    const title = source && fullTitle.endsWith(` - ${source}`) ? fullTitle.slice(0, -(source.length + 3)).trim() : fullTitle;
    let link;
    try {
      link = new URL(tag("link"));
      if (!["http:", "https:"].includes(link.protocol)) continue;
    } catch { continue; }
    if (!title) continue;
    const date = Date.parse(tag("pubDate"));
    items.push({ title, link: link.href, pubDate: Number.isFinite(date) ? new Date(date).toISOString() : null, source });
    if (items.length === 30) break;
  }
  return items;
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });
}

const ASK_HEADERS = { "Cache-Control": "no-store" };
const ASK_ERROR = "AI 暫時無法回答";
const textLength = value => [...value].length;

function validQuestion(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const question = value.question;
  if (typeof question !== "string" || textLength(question.trim()) < 1 || textLength(question.trim()) > 200 || /[\p{Cc}\p{Cf}]/u.test(question)) return false;
  if (value.history !== undefined && (!Array.isArray(value.history) || value.history.length > 3 || !value.history.every(turn =>
    turn && typeof turn === "object" && !Array.isArray(turn) &&
    typeof turn.question === "string" && textLength(turn.question) >= 1 && textLength(turn.question) <= 200 && !/[\p{Cc}\p{Cf}]/u.test(turn.question) &&
    typeof turn.answer === "string" && textLength(turn.answer) >= 1 && textLength(turn.answer) <= 800 && !/[\p{Cc}\p{Cf}]/u.test(turn.answer.replace(/\n/g, ""))))) return false;
  return true;
}

function validAskPayload(value) {
  if (!validQuestion(value)) return false;
  if (!Array.isArray(value.events) || value.events.length < 1 || value.events.length > 20) return false;
  return value.events.every(event => {
    if (!event || typeof event !== "object" || Array.isArray(event)) return false;
    if (typeof event.id !== "string" || !textLength(event.id) || textLength(event.id) > 120) return false;
    if (typeof event.title !== "string" || !textLength(event.title) || textLength(event.title) > 200) return false;
    return [["time", 80], ["place", 80], ["category", 80], ["summary", 300], ["source", 80], ["reports", 160]].every(([key, max]) =>
      event[key] === undefined || (typeof event[key] === "string" && textLength(event[key]) <= max));
  });
}

const count = value => Number.isInteger(value) && value >= 0 && value <= 1_000_000;
const shortText = (value, max) => typeof value === "string" && textLength(value) >= 1 && textLength(value) <= max && !/[\p{Cc}\p{Cf}]/u.test(value);

function validStats(stats) {
  if (!stats || typeof stats !== "object" || Array.isArray(stats)) return false;
  return count(stats.incidents) && count(stats.reports) &&
    (stats.days === null || (Number.isInteger(stats.days) && stats.days >= 1 && stats.days <= 365)) &&
    (stats.region === null || shortText(stats.region, 20)) &&
    Array.isArray(stats.terms) && stats.terms.length <= 8 && stats.terms.every(term => shortText(term, 200)) &&
    Array.isArray(stats.byRegion) && stats.byRegion.length <= 5 && stats.byRegion.every(item => item && shortText(item.name, 20) && count(item.count)) &&
    Array.isArray(stats.byDay) && stats.byDay.length <= 31 && stats.byDay.every(item => item && /^\d{4}-\d{2}-\d{2}$/.test(item.day) && count(item.count) && count(item.total));
}

const md = (day) => `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`;
function statsText(stats) {
  const scope = [stats.terms.length ? `關鍵詞：${stats.terms.join("、")}` : "", stats.region ? `地區：${stats.region}` : "", stats.days ? `近 ${stats.days} 天` : ""].filter(Boolean).join("；");
  return [
    `站內統計（系統從站內現有資料計算，同一事件的多則報導已合併）${scope ? `，條件：${scope}` : ""}`,
    // 一般新聞只保留約 5 天，問「這個月」時要讓模型知道數字只涵蓋較短的期間；只差一兩天（問一週、有 5–6 天）不提，免得每題開頭都在道歉。
    // 總數另含更早零星的官方公告（byDay 只列收錄量夠的日子），所以不能說總數只代表這幾天。
    stats.days && stats.byDay.length && stats.byDay.length < stats.days - 2 ? `注意：站內新聞只保留 ${md(stats.byDay[0].day)} 起的 ${stats.byDay.length} 天，不足所問的 ${stats.days} 天；更早的只有零星官方公告，所以總數會比實際少` : "",
    // 實測沒給期間時，模型會從「近 7 天」自己推出不存在的日期（如 12/8）。
    stats.byDay.length ? `每日統計期間：${md(stats.byDay[0].day)}～${md(stats.byDay.at(-1).day)}` : "",
    `符合事件 ${stats.incidents} 起（報導 ${stats.reports} 則）`,
    stats.byRegion.length ? `地區分布（起）：${stats.byRegion.map(item => `${item.name === "全國" ? "全國（未標縣市，不是縣市）" : item.name} ${item.count}`).join("、")}` : "",
    // 比例先算好：讓模型自己抄大數字或做除法會抄錯（實測把 951 寫成 95）。
    stats.byDay.length ? `每日符合報導數（占當日站內收錄報導的比例）：${stats.byDay.map(item => `${md(item.day)} ${item.count} 則（${item.total ? (item.count / item.total * 100).toFixed(1) : "0.0"}%）`).join("、")}` : "",
  ].filter(Boolean).join("\n");
}

async function checkAskLimits(request, env, prefix = "") {
  if (!env?.ASK_DB) return json({ error: "問答功能尚未設定" }, 503, ASK_HEADERS);

  try {
    const now = Date.now();
    const nowSeconds = Math.floor(now / 1000);
    const date = new Date(now);
    const day = date.toISOString().slice(0, 10);
    const window = Math.floor(now / 600_000);
    const windowEnd = (window + 1) * 600_000;
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const ipDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${ip}|${day}`));
    const ipHash = [...new Uint8Array(ipDigest)].map(byte => byte.toString(16).padStart(2, "0")).join("").slice(0, 32);

    // 表結構由 migrations/ask-usage/ 建立；缺表時下方查詢丟例外，fail closed 回 503。
    const ipBucket = `${prefix}ip:${ipHash}:${window}`;
    const ipUsage = await env.ASK_DB.prepare("INSERT INTO ask_usage (bucket, count, expires) VALUES (?1, 1, ?2) ON CONFLICT(bucket) DO UPDATE SET count = count + 1 RETURNING count")
      .bind(ipBucket, Math.floor(windowEnd / 1000)).first();
    if (!ipUsage || typeof ipUsage.count !== "number") throw new Error("問答限流計數失敗");
    if (ipUsage.count > (Number(env.ASK_IP_LIMIT) || 5)) {
      return json({ error: "提問太頻繁，請稍後再試" }, 429, {
        ...ASK_HEADERS,
        "Retry-After": String(Math.max(1, Math.ceil((windowEnd - now) / 1000))),
      });
    }

    const nextMidnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
    const dayUsage = await env.ASK_DB.prepare("INSERT INTO ask_usage (bucket, count, expires) VALUES (?1, 1, ?2) ON CONFLICT(bucket) DO UPDATE SET count = count + 1 RETURNING count")
      .bind(`${prefix}day:${day}`, Math.floor((nextMidnight + 86_400_000) / 1000)).first();
    if (!dayUsage || typeof dayUsage.count !== "number") throw new Error("問答限流計數失敗");
    if (dayUsage.count === 1) {
      try {
        await env.ASK_DB.prepare("DELETE FROM ask_usage WHERE expires < ?1").bind(nowSeconds).run();
      } catch { /* 清理失敗不影響本次請求。 */ }
    }
    if (dayUsage.count > (Number(env.ASK_DAILY_LIMIT) || 200)) {
      return json({ error: "今日 AI 問答次數已達上限，請明天再試" }, 429, {
        ...ASK_HEADERS,
        "Retry-After": String(Math.max(1, Math.ceil((nextMidnight - now) / 1000))),
      });
    }
  } catch {
    return json({ error: "問答功能暫時無法使用" }, 503, ASK_HEADERS);
  }

  return null;
}

async function ask(request, env) {
  if (request.method !== "POST") return json({ error: "請使用 POST" }, 405, { ...ASK_HEADERS, Allow: "POST" });
  let bytes;
  try { bytes = await request.arrayBuffer(); } catch { return json({ error: "請求內容格式錯誤" }, 400, ASK_HEADERS); }
  if (bytes.byteLength > 48 * 1024) return json({ error: "請求內容不得超過 48 KiB" }, 400, ASK_HEADERS);
  let payload;
  try { payload = JSON.parse(new TextDecoder().decode(bytes)); } catch { return json({ error: "請提供有效的 JSON" }, 400, ASK_HEADERS); }
  if (!validAskPayload(payload)) return json({ error: "問題或事件資料格式不符" }, 400, ASK_HEADERS);
  if (!env?.LLM_API_KEY) return json({ error: "問答功能尚未設定" }, 503, ASK_HEADERS);
  const limitResponse = await checkAskLimits(request, env);
  if (limitResponse) return limitResponse;

  const events = payload.events;
  // 統計只是輔助：格式不符就不給 AI，不讓整題失敗。
  const stats = validStats(payload.stats) ? payload.stats : null;
  const streaming = payload.stream === true;
  const model = env.LLM_MODEL || "MiniMax-M3";
  const base = (env.LLM_BASE_URL || "https://api.minimax.io/v1").replace(/\/$/, "");
  const eventList = events.map((event, index) => `${index + 1}. ${event.title}${event.time ? `｜時間：${event.time}` : ""}${event.place ? `｜地點：${event.place}` : ""}${event.category ? `｜類別：${event.category}` : ""}${event.summary ? `｜摘要：${event.summary}` : ""}${event.source ? `｜來源：${event.source}` : ""}${event.reports ? `｜報導概況：${event.reports}` : ""}`).join("\n");
  const body = {
    model,
    messages: [
      { role: "system", content: "請用繁體中文回答，清單中的英文標題或摘要也用繁體中文轉述。只能根據提供的事件清單回答，每個論點後面都要用 [編號] 引用。同一事件有多則報導時合併成一點，並一起引用其編號。沿用清單中的用詞，不得改變事件性質，也不得加入清單沒有的細節（例如罪名、人數、金額）。清單無法回答時，請直接說「站內資料沒有足夠資訊」，不得用自身知識補充或編造，不推測個人資料。來源標「官方」的是政府機關的第一手資料，有的話優先引用，並寫出機關名稱。問到後續發展時，第一句先寫「截至 M/D（最新報導日期），共 N 家媒體報導」，N 用最相關那一則事件「報導概況」裡的媒體數，不要把多則事件的媒體數相加（不同事件可能是同幾家媒體），報導概況寫「官方公告」的就說「共 N 則官方公告」，不要說成媒體，再依「報導概況」的最新報導說明進展；問到真假或可信度時，依最相關那一則事件的「報導概況」說明幾家媒體報導（不要相加多則事件）、有無官方來源，只有單一媒體且無官方來源時要提醒尚待證實。以條列回答，最多 6 點，總長 300 字以內。" },
      { role: "user", content: `問題：${payload.question.trim()}\n\n${stats ? `${statsText(stats)}\n\n` : ""}站內事件清單${stats ? "（只列最相關的幾起）" : ""}：\n${eventList}` },
    ],
    max_tokens: 600,
    temperature: 0.2,
    stream: streaming,
    ...(/minimax/i.test(base) && !/^minimax-m3\.1-flash/i.test(model) ? { thinking: { type: "disabled" } } : {}),
  };
  if (stats) body.messages[0].content += "問到數量、地區分布或增減時，只能用「站內統計」的數字，不要自己數事件清單，也不要自己計算比例或推算日期，提到期間就用統計的「每日統計期間」；統計數字後面不加 [ ] 引用。要說明這是站內收錄的新聞與公告數量，不是官方案件統計。統計有「注意」說明涵蓋期間較短時，要在回答開頭說明實際涵蓋的日期。每天收錄的總量不同，比較增減要看每日的百分比，不能只比筆數。";
  body.messages[0].content += "\u5148\u524d\u7684\u5c0d\u8a71\u53ea\u7528\u4f86\u7406\u89e3\u8ffd\u554f\u6307\u7684\u662f\u4ec0\u9ebc\uff1b\u56de\u7b54\u5167\u5bb9\u4ecd\u53ea\u80fd\u6839\u64da\u672c\u6b21\u63d0\u4f9b\u7684\u4e8b\u4ef6\u6e05\u55ae\uff0c\u5f15\u7528\u7de8\u865f\u4e5f\u53ea\u5c0d\u61c9\u672c\u6b21\u6e05\u55ae\u3002";
  body.messages.splice(1, 0, ...(payload.history || []).flatMap(turn => [
    { role: "user", content: turn.question },
    { role: "assistant", content: turn.answer.replace(/\[\d+\]/g, "") },
  ]));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.LLM_API_KEY}` },
      body: JSON.stringify(body), signal: controller.signal, redirect: "manual",
    });
    if (response.status >= 300 && response.status < 400) return json({ error: ASK_ERROR, detail: String(response.status) }, 502, ASK_HEADERS);
    if (!response.ok) return json({ error: ASK_ERROR, detail: String(response.status) }, 502, ASK_HEADERS);
    if (streaming) {
      clearTimeout(timer);
      return streamAskResponse(response, controller, events);
    }
    let result;
    try { result = await response.json(); } catch { return json({ error: ASK_ERROR }, 502, ASK_HEADERS); }
    let answer = result?.choices?.[0]?.message?.content;
    if (typeof answer !== "string") return json({ error: ASK_ERROR }, 502, ASK_HEADERS);
    answer = answer.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
    if (!answer || /<think>/i.test(answer)) return json({ error: ASK_ERROR }, 502, ASK_HEADERS);
    const citations = new Set();
    answer = answer.replace(/\[(\d+)\]/g, (match, raw) => {
      const number = Number(raw);
      if (Number.isSafeInteger(number) && number >= 1 && number <= events.length) {
        citations.add(number);
        return match;
      }
      return "";
    });
    if (!answer.trim()) return json({ error: ASK_ERROR }, 502, ASK_HEADERS);
    return json({ answer, citations: [...citations].sort((a, b) => a - b) }, 200, ASK_HEADERS);
  } catch (error) {
    return json({ error: ASK_ERROR, ...(error?.name === "AbortError" ? { detail: "timeout" } : {}) }, 502, ASK_HEADERS);
  } finally {
    clearTimeout(timer);
  }
}

function streamAskResponse(response, upstreamController, events) {
  const reader = response.body?.getReader();
  if (!reader) return json({ error: ASK_ERROR }, 502, ASK_HEADERS);
  const encoder = new TextEncoder();
  let cancelled = false, closed = false;
  const output = new ReadableStream({
    start(controller) {
      const emit = value => { if (!cancelled && !closed) controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`)); };
      const finish = value => { if (!closed && !cancelled) { emit(value); closed = true; controller.close(); } };
      void (async () => {
        let buffer = "", text = "", pending = "", inThink = false, sawDelta = false, fallback = "", truncated = false;
        const decoder = new TextDecoder();
        const filter = input => {
          let output = "";
          for (const char of input) {
            pending += char;
            while (pending) {
              const lower = pending.toLowerCase(), opening = "<think>", closing = "</think>";
              if (!inThink && lower.startsWith(opening)) { pending = pending.slice(opening.length); inThink = true; continue; }
              if (inThink && lower.startsWith(closing)) { pending = pending.slice(closing.length); inThink = false; continue; }
              if ((!inThink && opening.startsWith(lower)) || (inThink && closing.startsWith(lower))) break;
              if (!inThink) output += pending[0];
              pending = pending.slice(1);
            }
          }
          return output;
        };
        const line = value => {
          if (!value.startsWith("data:")) return false;
          const data = value.slice(5).trim();
          if (data === "[DONE]") return true;
          let item;
          try { item = JSON.parse(data); } catch { return false; }
          const choice = item?.choices?.[0];
          if (choice?.finish_reason === "length") truncated = true;
          if (typeof choice?.delta?.content === "string") {
            sawDelta = true;
            const visible = filter(choice.delta.content);
            text += visible;
            if (visible) emit({ type: "delta", text: visible });
          }
          if (typeof choice?.message?.content === "string") fallback = choice.message.content;
          return false;
        };
        let timedOut = false;
        const timeout = setTimeout(() => { timedOut = true; upstreamController.abort(); void reader.cancel().catch(() => {}); }, 60_000);
        try {
          let ended = false;
          while (!cancelled && !ended) {
            const chunk = await reader.read();
            if (chunk.done) break;
            buffer += decoder.decode(chunk.value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";
            for (const item of lines) if (line(item.replace(/\r$/, ""))) { ended = true; break; }
          }
          if (timedOut) { finish({ type: "error", error: ASK_ERROR }); return; }
          buffer += decoder.decode();
          if (buffer) line(buffer.replace(/\r$/, ""));
          if (!sawDelta && fallback) {
            const visible = filter(fallback);
            text += visible;
            if (visible) emit({ type: "delta", text: visible });
          }
          if (pending && !inThink) { text += pending; emit({ type: "delta", text: pending }); pending = ""; }
          if (truncated || inThink || !text.trim()) { finish({ type: "error", error: ASK_ERROR }); return; }
          const citations = [...new Set([...text.matchAll(/\[(\d+)\]/g)].map(match => Number(match[1])).filter(n => Number.isSafeInteger(n) && n >= 1 && n <= events.length))].sort((a, b) => a - b);
          finish({ type: "done", citations });
        } catch {
          if (!cancelled) finish({ type: "error", error: ASK_ERROR });
        } finally {
          clearTimeout(timeout);
          if (cancelled) { try { await reader.cancel(); } catch { /* upstream already closed */ } }
          else reader.releaseLock();
        }
      })();
    },
    async cancel() {
      cancelled = true;
      upstreamController.abort();
      try { await reader.cancel(); } catch { /* upstream already closed */ }
    },
  });
  return new Response(output, { status: 200, headers: { ...ASK_HEADERS, "Content-Type": "application/x-ndjson; charset=utf-8" } });
}

const PLAN_PROMPT = "你是台灣治安與公共安全新聞的檢索助手。把使用者的問題轉成檢索條件，只輸出一個 JSON 物件，不要其他文字：{\"keywords\":[],\"region\":null,\"place\":null,\"days\":null,\"highRisk\":false}。keywords：3 到 8 個可能出現在新聞標題或摘要裡的中文詞（每個 2 到 6 字），包含問題的主題詞和新聞常用的同義說法，例如「被騙錢」要給「詐騙」「詐團」「車手」「假投資」；不要放地名、時間詞、疑問詞，也不要放「案件」「事件」「新聞」「警方」「民眾」「手法」這類泛詞；問題只問整體近況（例如「今天發生什麼事」）時給空陣列。region：問題指定的縣市（例如「臺北市」「高雄」）；問題只說鄉鎮市區或地標時，填它所屬的縣市（例如「板橋」填「新北市」），沒有就 null。place：問題提到的鄉鎮市區或地標，去掉「區」「鄉」「鎮」字尾（例如「中壢區」給「中壢」），只說縣市時為 null。days：問題指定的時間範圍天數（今天 1、昨天 2、最近或這週 7、這個月 30），沒有就 null。highRisk：只有問題明確提到「高風險」「重大」「嚴重」時才為 true，其餘一律 false。追問時參考先前的問題判斷主題。";

// 只收合格欄位；不合格的值一律丟掉，不讓模型輸出影響前端檢索以外的東西。
function cleanPlan(raw) {
  const text = (raw.replace(/<think>[\s\S]*?<\/think>/gi, "").match(/\{[\s\S]*\}/) || [])[0];
  let plan;
  try { plan = JSON.parse(text); } catch { return null; }
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) return null;
  const okText = (value, max) => typeof value === "string" && value.trim() && textLength(value.trim()) <= max && !/[\p{Cc}\p{Cf}]/u.test(value);
  const keywords = Array.isArray(plan.keywords) ? [...new Set(plan.keywords.filter(k => okText(k, 12)).map(k => k.trim()))].slice(0, 8) : [];
  return {
    keywords,
    region: okText(plan.region, 10) ? plan.region.trim() : null,
    // 「台灣」、縣市名不是鄉鎮區（竹北市、斗六市這類縣轄市要保留），拿來比對內文會篩掉沒寫地名的官方資料（如共機動態）。
    place: okText(plan.place, 8) && !/^[台臺]灣$|全國|國內|^(新北|桃園|[台臺][北中南東]|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|澎湖|金門|連江)[市縣]$/.test(plan.place.trim()) ? plan.place.trim() : null,
    days: Number.isInteger(plan.days) && plan.days >= 1 && plan.days <= 30 ? plan.days : null,
    highRisk: plan.highRisk === true,
  };
}

// 同一題給同一組條件：模型即使 temperature 0 也會每次挑不同的詞或天數，重問同一題會看到不同的數字。
// 金鑰含提示詞，改提示詞後舊快取自然失效。有對話紀錄的追問依賴上下文，不快取。
const PLAN_CACHE_SECONDS = 86400;
async function planCacheKey(question) {
  const text = `${PLAN_PROMPT}\n${question.trim().replace(/臺/g, "台").replace(/[\s？?。！!]+$/u, "")}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return `https://ask-plan.cache/${[...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("")}`;
}

async function askPlan(request, env) {
  if (request.method !== "POST") return json({ error: "請使用 POST" }, 405, { ...ASK_HEADERS, Allow: "POST" });
  let bytes;
  try { bytes = await request.arrayBuffer(); } catch { return json({ error: "請求內容格式錯誤" }, 400, ASK_HEADERS); }
  if (bytes.byteLength > 16 * 1024) return json({ error: "請求內容不得超過 16 KiB" }, 400, ASK_HEADERS);
  let payload;
  try { payload = JSON.parse(new TextDecoder().decode(bytes)); } catch { return json({ error: "請提供有效的 JSON" }, 400, ASK_HEADERS); }
  if (!validQuestion(payload)) return json({ error: "問題格式不符" }, 400, ASK_HEADERS);
  if (!env?.LLM_API_KEY) return json({ error: "問答功能尚未設定" }, 503, ASK_HEADERS);
  const cache = typeof caches === "undefined" ? null : caches.default;
  const cacheKey = cache && !payload.history?.length ? await planCacheKey(payload.question) : null;
  if (cacheKey) {
    const cached = cleanPlan(await (await cache.match(cacheKey).catch(() => null))?.text() ?? "");
    if (cached) return json(cached, 200, ASK_HEADERS);
  }
  // 檢索步驟另用一組計次：使用者看到的每題上限不變，模型呼叫上限是原本的兩倍。
  const limitResponse = await checkAskLimits(request, env, "plan:");
  if (limitResponse) return limitResponse;

  const model = env.LLM_MODEL || "MiniMax-M3";
  const base = (env.LLM_BASE_URL || "https://api.minimax.io/v1").replace(/\/$/, "");
  const previous = (payload.history || []).map(turn => turn.question).join("\n");
  const body = {
    model,
    messages: [
      { role: "system", content: PLAN_PROMPT },
      { role: "user", content: `${previous ? `先前的問題：\n${previous}\n\n` : ""}本次問題：${payload.question.trim()}` },
    ],
    max_tokens: 200,
    temperature: 0,
    stream: false,
    ...(/minimax/i.test(base) && !/^minimax-m3\.1-flash/i.test(model) ? { thinking: { type: "disabled" } } : {}),
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.LLM_API_KEY}` },
      body: JSON.stringify(body), signal: controller.signal, redirect: "manual",
    });
    if (!response.ok) return json({ error: ASK_ERROR, detail: String(response.status) }, 502, ASK_HEADERS);
    const content = (await response.json().catch(() => null))?.choices?.[0]?.message?.content;
    const plan = typeof content === "string" ? cleanPlan(content) : null;
    if (plan && cacheKey) await cache.put(cacheKey, new Response(JSON.stringify(plan), { headers: { "Cache-Control": `max-age=${PLAN_CACHE_SECONDS}` } })).catch(() => {});
    return plan ? json(plan, 200, ASK_HEADERS) : json({ error: ASK_ERROR }, 502, ASK_HEADERS);
  } catch (error) {
    return json({ error: ASK_ERROR, ...(error?.name === "AbortError" ? { detail: "timeout" } : {}) }, 502, ASK_HEADERS);
  } finally {
    clearTimeout(timer);
  }
}

// 和 build-static.mjs 寫進 _headers 的 /data/*.json 規則一致（_headers 的萬用字元比對不到 .json.br）。
const DATA_CACHE_CONTROL = "public, max-age=120, stale-while-revalidate=600";
const FEED_PATH = "/data/govintel-discovery.json";
// 警察工作知識查詢（GitHub Pages 與統一入口 police-knowledge.pages.dev）在瀏覽器直接讀警政新聞 feed；只開這個檔、只開這兩個來源。
const FEED_CORS_DEFAULT_ORIGIN = "https://reese-max.github.io";
const FEED_CORS_ORIGINS = ["https://reese-max.github.io", "https://police-knowledge.pages.dev"];

// 用戶端是否接受 br：要明列 br 且 q 值大於 0（br;q=0 表示拒絕）。
function acceptsBrotli(header) {
  return (header || "").split(",").some(part => {
    const [coding, ...params] = part.trim().toLowerCase().split(";").map(item => item.trim());
    if (coding !== "br") return false;
    const q = params.find(param => param.startsWith("q="));
    return !q || Number(q.slice(2)) > 0;
  });
}

// 請求 Origin 精確命中白名單才回傳原值；其餘（含未帶 Origin）一律回預設來源，不做後綴或子網域比對、不用 *。
function feedCorsOrigin(request) {
  const origin = request.headers.get("Origin");
  return typeof origin === "string" && FEED_CORS_ORIGINS.includes(origin) ? origin : FEED_CORS_DEFAULT_ORIGIN;
}

// ASSETS 回應的 headers 可能不可變，複製一份再加 CORS。
function withFeedCors(response, origin) {
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", origin);
  const vary = headers.get("Vary");
  if (!vary) headers.set("Vary", "Origin");
  else if (!vary.split(",").some(token => token.trim().toLowerCase() === "origin")) headers.set("Vary", `${vary}, Origin`);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// 大型資料檔建置時已另存最高壓縮比的 .json.br；Cloudflare 即時壓縮的 br 壓縮率低，domestic.json 會大約 45%。
async function serveData(request, env) {
  const url = new URL(request.url);
  const isFeed = url.pathname === FEED_PATH;
  const corsOrigin = isFeed ? feedCorsOrigin(request) : null;
  if (request.method !== "GET" || !url.pathname.endsWith(".json") || request.headers.has("Range") ||
    !acceptsBrotli(request.headers.get("Accept-Encoding"))) return isFeed ? withFeedCors(await env.ASSETS.fetch(request), corsOrigin) : env.ASSETS.fetch(request);
  const asset = await env.ASSETS.fetch(new Request(`${url.origin}${url.pathname}.br${url.search}`, { headers: request.headers }));
  if (asset.status !== 200 && asset.status !== 304) return isFeed ? withFeedCors(await env.ASSETS.fetch(request), corsOrigin) : env.ASSETS.fetch(request);
  const headers = new Headers(asset.headers);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Content-Encoding", "br");
  headers.set("Cache-Control", DATA_CACHE_CONTROL);
  headers.set("Vary", isFeed ? "Accept-Encoding, Origin" : "Accept-Encoding");
  if (isFeed) headers.set("Access-Control-Allow-Origin", corsOrigin);
  return new Response(asset.status === 304 ? null : asset.body, { status: asset.status, headers, encodeBody: "manual" });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/ask") return ask(request, env);
    if (url.pathname === "/api/ask-plan") return askPlan(request, env);
    if (url.pathname.startsWith("/data/")) return serveData(request, env);
    if (url.pathname !== "/api/search") return env.ASSETS.fetch(request);
    if (request.method !== "GET") return json({ error: "僅接受 GET" }, 405, { Allow: "GET" });
    const raw = url.searchParams.get("q") ?? "";
    const query = raw.trim().replace(/\s+/gu, " ");
    const daysText = url.searchParams.get("days");
    if (!query || [...raw.trim()].length > 120 || /[\p{Cc}\p{Cf}]/u.test(raw) || !DAYS.has(daysText)) {
      return json({ error: "查詢須為 1–120 字且不得含控制字元；天數須為 1、2、3、7 或 30" }, 400);
    }
    const days = Number(daysText);
    const key = new Request(`${url.origin}/api/search?${new URLSearchParams({ q: query, days: daysText })}`);
    const cache = globalThis.caches?.default;
    try {
      const cached = await cache?.match(key);
      if (cached) {
        const response = new Response(cached.body, cached);
        response.headers.set("Cache-Control", "public, max-age=300");
        return response;
      }
    } catch { /* 快取不可用時仍可查詢上游。 */ }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let items = [];
    let upstream = "ok";
    let upstreamDetail;
    try {
      // Google 依 Cloudflare 出口 IP 回 429／503（2026-11-25 實測）；改經自有主機固定轉發，轉發端只組 Google News RSS 搜尋網址。
      const params = new URLSearchParams({ q: query, days: daysText });
      const response = await fetch(`https://video-mcp-a1.tail930e77.ts.net/gnews?${params}`, {
        signal: controller.signal,
        redirect: "manual",
        // 轉發端以共享密鑰（Pages secret GNEWS_RELAY_KEY）拒絕非本站呼叫。
        headers: env?.GNEWS_RELAY_KEY ? { "X-Relay-Key": env.GNEWS_RELAY_KEY } : {},
      });
      // 不跟隨轉址（上游寫死防 SSRF）；只回報狀態碼與轉址主機供診斷。
      if (response.status >= 300 && response.status < 400) {
        let host = "";
        try { host = new URL(response.headers.get("location") || "").hostname; } catch { /* 無效 location */ }
        throw new Error(`redirect ${response.status}${host ? ` ${host}` : ""}`);
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      items = parseRss(await response.text());
    } catch (error) {
      upstream = "error";
      upstreamDetail = error?.name === "AbortError" ? "timeout" : String(error?.message || "error").slice(0, 80);
    } finally {
      clearTimeout(timer);
    }
    const response = json({ query, days, fetchedAt: new Date().toISOString(), items, upstream, ...(upstreamDetail ? { upstreamDetail } : {}) }, 200, { "Cache-Control": "public, max-age=300" });
    if (upstream === "ok" && cache) {
      const cached = response.clone();
      cached.headers.set("Cache-Control", "public, max-age=600");
      try { await cache.put(key, cached); } catch { /* 快取寫入失敗不影響搜尋結果。 */ }
    }
    return response;
  },
};
