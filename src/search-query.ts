import { SEARCH_ALIASES, SEARCH_TOPICS } from "./search-topics";
import type { IntelEvent } from "./types/event";

// 名稱裡含時間詞或填充詞的媒體，整段當關鍵字，不拆出時間窗（長的放前面）。
const LITERAL_NAMES = ["NOWnews今日新聞", "今日新聞"];

// 沒空格的「縣市＋關鍵詞」（如「高雄車禍」）拆成兩個詞；剩餘不到兩字（如「台中市」「高雄港」）不拆。
const REGION_PREFIX = /^((?:[台臺][北中南東]|新北|桃園|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|澎湖|金門|連江|馬祖)[市縣]?)(.{2,})$/u;
const splitRegion = (term: string): string[] => { const m = REGION_PREFIX.exec(term); return m ? [m[1], m[2]] : [term]; };

// 句首「有人」（如「有人被砍」）整個去掉，但「有人員」只去「有」；句首單字「有」（如「有車禍」）去掉；剩不到兩字（如「有毒」「有」「有人潮」）照字面保留。
const stripLeadingHave = (term: string): string => {
  if (/^有人(?!員).{2,}$/u.test(term)) return term.slice(2);
  return /^有.{2,}$/u.test(term) ? term.slice(1) : term;
};

// 句尾單字「了」（如「車禍了」）只在去掉後仍剩兩字以上時才去掉；「為了」「除了」照字面保留。
const stripTrailingLe = (term: string): string => /^.{2,}了$/u.test(term) ? term.slice(0, -1) : term;

// 句尾「案件／事件／案子」只在去掉後仍剩兩字以上時才去掉；單獨一個「案」只在剩下的是主題或口語別名時才去掉（如「詐騙案」→「詐騙」），「命案」「弊案」「竊案」仍照字面。
const stripCaseSuffix = (term: string): string => {
  const m = /^(.{2,}?)(?:案件|事件|案子)$/u.exec(term);
  if (m) return m[1];
  const rest = term.endsWith("案") ? term.slice(0, -1) : "";
  return rest && (Object.hasOwn(SEARCH_TOPICS, rest) || Object.hasOwn(SEARCH_ALIASES, rest)) ? rest : term;
};

// 沒空格的「鄉鎮市區＋事件詞」（如「淡水砍人」「三峽車禍」）也拆成兩個詞；但只在剩下的是已知主題、口語別名或同義詞時才拆，
// 「中山高車禍」「淡水老街」「南港展覽館」等照字面保留；「市」不當可省略後綴，避免「淡水市場」被誤拆成「淡水市＋場」。
const DISTRICT_NAMES = [
  "中正", "大同", "中山", "松山", "大安", "萬華", "信義", "士林", "北投", "內湖", "南港", "文山",
  "板橋", "三重", "中和", "永和", "新莊", "新店", "樹林", "鶯歌", "三峽", "淡水", "汐止", "瑞芳",
  "土城", "蘆洲", "五股", "泰山", "林口", "深坑", "石碇", "坪林", "三芝", "石門", "八里", "平溪",
  "雙溪", "貢寮", "金山", "萬里", "烏來",
  "中壢", "平鎮", "八德", "楊梅", "蘆竹", "大溪", "龜山", "大園", "觀音", "新屋", "龍潭",
  "豐原", "大里", "太平", "清水", "沙鹿", "大甲", "東勢", "梧棲", "烏日", "神岡", "大肚", "大雅",
  "后里", "霧峰", "潭子", "龍井", "外埔", "石岡", "新社", "北屯", "西屯", "南屯",
  "新營", "鹽水", "白河", "麻豆", "佳里", "學甲", "西港", "七股", "新化", "善化", "永康", "歸仁",
  "關廟", "仁德", "安南", "安平", "玉井",
  "鳳山", "岡山", "旗山", "美濃", "林園", "大寮", "大樹", "仁武", "大社", "鳥松", "橋頭", "燕巢",
  "路竹", "茄萣", "鹽埕", "鼓山", "左營", "楠梓", "三民", "前金", "苓雅", "前鎮", "旗津", "小港",
  "竹北", "竹東", "竹南", "頭份", "員林", "鹿港", "斗六", "虎尾", "朴子", "羅東", "礁溪", "蘇澳",
  "吉安", "恆春", "東港", "潮州", "埔里", "草屯", "馬公",
];
const DISTRICT_PREFIX = new RegExp(`^(${DISTRICT_NAMES.join("|")})(?:區|鎮|鄉)?(.{2,})$`, "u");

// 句首介系詞「在」只在後面接縣市或鄉鎮市區名時去掉（如「在台北」「在淡水」）；「在野黨」「在地」「在職」「現在」等照字面保留。
const AT_PLACE = new RegExp(`^在(?=(?:[台臺][北中南東]|新北|桃園|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|澎湖|金門|連江|馬祖|${DISTRICT_NAMES.join("|")}))`, "u");
const stripLeadingAt = (term: string): string => term.replace(AT_PLACE, "");

const TOPIC_WORDS = new Set([
  ...Object.keys(SEARCH_TOPICS),
  ...Object.keys(SEARCH_ALIASES),
  ...Object.values(SEARCH_TOPICS).flat(),
]);
const isTopicWord = (word: string): boolean => TOPIC_WORDS.has(word);

// 站內只收國內事件，「台灣／全台／國內／全國」是多餘的範圍詞。
const COUNTRY_WORD = "(?:全台灣|全臺灣|台灣|臺灣|全台|全臺|全國|國內)";
const COUNTRY_PREFIX = new RegExp(`^在?${COUNTRY_WORD}(.{2,})$`, "u");
const COUNTRY_ONLY = new RegExp(`^在?${COUNTRY_WORD}$`, "u");
// 句首範圍詞只在剩下的（去掉有／了／多寡結尾／案件後）是已知主題、別名或同義詞時才去掉；「台灣大哥大」「台灣大學」「國內線」照字面保留。
const stripCountryPrefix = (term: string): string => {
  const m = COUNTRY_PREFIX.exec(term);
  if (!m) return term;
  const cleaned = stripCaseSuffix(stripTrendSuffix(stripLeadingHave(stripTrailingLe(m[1]))));
  return isTopicWord(cleaned) ? m[1] : term;
};

// 句尾問多寡與趨勢的說法兩層去掉：先整段比對「越來越多／多不多／嚴不嚴重／很多／最多」等結尾（剩下的至少兩字，懶惰比對讓最長結尾優先）；
// 再比對單字「多／嚴重／增加」結尾，只在剩下的是已知主題詞時才去（「車禍多」→「車禍」），「厄瓜多」「台北多」「許多」照字面保留。
const stripTrendSuffix = (term: string): string => {
  const m = /^(.{2,}?)(?:是不是越來越多|是不是越來越嚴重|越來越多|越來越嚴重|是不是變多|變多|變嚴重|多不多|嚴不嚴重|很嚴重|很多|好多|最多|比較多)$/u.exec(term);
  if (m) return m[1];
  const tail = /^(.{2,}?)(?:嚴重|增加|多)$/u.exec(term);
  return tail && isTopicWord(tail[1]) ? tail[1] : term;
};

const splitDistrict = (term: string): string[] => {
  const m = DISTRICT_PREFIX.exec(term);
  if (!m) return [term];
  const rest = stripCaseSuffix(stripTrendSuffix(stripLeadingHave(m[2])));
  return isTopicWord(rest) ? [m[1], rest] : [term];
};

// 句首「被／遭」（如「被性侵」「遭偷拍」）也比對去掉它後的詞（至少兩字）：新聞多寫「遭」而口語說「被」；
// 「被害」「被告」排除（被害人、被告人仍照字面），已知別名或主題（被騙、被砍、被詐騙）維持原展開不走到這裡。
const PASSIVE_PREFIX = /^[被遭](?![害告])(.{2,})$/u;

// 口語別名（如「小偷」）先映射到主題名（「竊盜」），再展開成該主題的同義詞清單（含主題名本身）。
const expandTopic = (word: string): string[] => {
  const topic = Object.hasOwn(SEARCH_ALIASES, word) ? SEARCH_ALIASES[word] : word;
  return [topic, ...(Object.hasOwn(SEARCH_TOPICS, topic) ? SEARCH_TOPICS[topic] : [])];
};

// 泛問語清完後剩下的單字殘渣（如「有什麼事」剩「事」、「發生什麼事了」剩「了」、「出事了嗎」剩「出事」）整個丟掉；
// 只做完全比對，「事故」「事件」「出事地點」「申請」等詞照字面保留。
const LEFTOVER_FILLERS = new Set(["請", "了", "事", "事情", "出事", "在", "變多", "越來越多", "越來越嚴重", "變嚴重", "多不多", "嚴不嚴重", "很嚴重", "很多", "好多", "最多", "比較多"]);

export interface SearchQuery {
  raw: string;
  terms: string[];
  expanded: string[];
  /** 每個詞（含其主題同義詞）一組；搜尋時各組都要命中。 */
  groups: string[][];
  windowDays: number | null;
}

export function parseSearchQuery(text: string): SearchQuery {
  const windows: number[] = [];
  const timeWords: Record<string, number> = {
    今天: 1, 今日: 1, 昨天: 2,
    剛剛: 1, 剛才: 1, 今早: 1, 今晚: 1, 昨晚: 2, 這兩天: 2, 前天: 3,
    最近: 7, 近期: 7, 這幾天: 7, 本週: 7, 這週: 7, 這禮拜: 7,
    近日: 7, 這陣子: 7, 最近幾天: 7, 這星期: 7, 本星期: 7,
    上週: 14, 上禮拜: 14, 上星期: 14,
    本月: 30, 這個月: 30,
  };
  const literals: string[] = [];
  const protectedText = LITERAL_NAMES.reduce((acc, name) => acc.split(name).join(` ${literals.push(name) - 1} `), text);
  const cleaned = protectedText
    // 時間詞換成時間窗（天），多個命中取最小窗口；「最近幾天」放在「最近」前面，長詞先匹配，避免剩下「幾天」變成關鍵字。
    .replace(/近\s*(\d+)\s*天|(\d+)\s*天內|剛剛|剛才|今早|今晚|昨晚|這兩天|前天|近日|這陣子|最近幾天|這星期|本星期|上週|上禮拜|上星期|今天|今日|昨天|最近|近期|這幾天|本週|這週|這禮拜|本月|這個月/gu, (word, before, after) => {
      windows.push(before || after ? Math.max(1, Math.min(30, Number(before || after))) : timeWords[word]);
      return " ";
    })
    // 移除「請問」「有沒有」等問句贅字、「我想知道／告訴我」等請求語、「可以／能不能／麻煩／拜託／謝謝」等客套請求詞、「關於／有關」話題標記、句尾「最新／報導／狀況」等泛稱，與「幾起／多少／哪裡／在哪（裡／邊）」等計數及何處問法，以及「附近／那邊／這邊／那裡／這裡」等地點贅字，與「發生什麼事／出了什麼事／怎麼了／怎麼回事／怎麼樣了／後來」等泛問語（「什麼事」以 lookahead 避開「事件」，單獨的「出事」不放進來，以免誤傷「傳出事故」），讓整句發問也能拆成關鍵字（多字詞放前面，避免被較短選項截斷；單獨的「請」不放進來，以免誤傷「申請」「請願」）。
    .replace(/請問|出了什麼事情|出了什麼事|出了甚麼事|出什麼事|出甚麼事|什麼事情|什麼事(?!件)|甚麼事情|甚麼事(?!件)|怎麼回事|怎麼樣了|怎麼樣|怎麼了|怎樣了|後來|可不可以|能不能|能否|可以|我想問|想問|麻煩|拜託|謝謝|我想知道|想知道|告訴我|我要看|關於|有關|最新|報導|情況|狀況|情形|是不是有人(?!員)|是不是有|有沒有人(?!員)|有沒有|是否有人(?!員)|是否有|哪裡有|我想看|想看|有哪些|有什麼|有甚麼|給我|幫我|相關|新聞|消息|發生了|發生|一下|的|嗎|呢|有幾起|有幾件|有多少起|有多少件|有多少|幾起|幾件|多少起|多少件|多少|在哪裡|在哪邊|在哪兒|在哪|哪裡|哪邊|附近|那邊|這邊|那裡|這裡/gu, " ")
    // 保留「查獲」等實際關鍵字；單字指令只在詞首或獨立出現時移除。
    .replace(/(^|[\s\p{P}])(?:查(?!獲|緝|扣)|找)/gu, "$1");
  const allTerms = [...new Set(cleaned.split(/[\s\p{P}\p{S}]+/u).filter(Boolean)
    .map(term => term.replace(/(\d+)/gu, (_, i) => literals[Number(i)]))
    .map(stripCountryPrefix)
    .map(stripLeadingAt).flatMap(splitRegion).map(stripTrailingLe).map(stripLeadingHave).map(stripTrendSuffix).map(stripCaseSuffix).flatMap(splitDistrict)
    // 「請告訴我…」「請幫我查…」清完請求語後只剩單字「請」；泛問語清完也可能剩「事／了／事情／出事」，這些殘字丟掉，「申請」「事故」「事件」等照字面保留。
    .filter(term => !LEFTOVER_FILLERS.has(term)))];
  const scoped = allTerms.filter(term => !COUNTRY_ONLY.test(term));
  const terms = scoped.length ? scoped : allTerms;
  // 只有主題名（如「交通」）才擴大成同義詞；具體詞（如「車禍」）照字面搜，避免被放大成整個主題。
  // 口語說法（如「小偷」）先映射到主題名（「竊盜」）再擴充；首詞仍是使用者輸入的詞。
  // 未知詞以「被／遭」開頭（如「被性侵」）時，同組再加去掉它後的詞（「性侵」）及其主題同義詞，對上「遭性侵」的寫法。
  const groups = terms.map(term => {
    const known = Object.hasOwn(SEARCH_ALIASES, term) || Object.hasOwn(SEARCH_TOPICS, term);
    const rest = known ? undefined : PASSIVE_PREFIX.exec(term)?.[1];
    return [...new Set([term, ...expandTopic(term), ...(rest ? [rest, ...expandTopic(rest)] : [])])];
  });
  return { raw: text, terms, expanded: [...new Set(groups.flat())], groups, windowDays: windows.length ? Math.min(...windows) : null };
}

// 異體字視為同字：臺／台、汙／污、祕／秘、啓／啟、裏／裡（如「貪汙」對上「貪污」、「祕密」對上「秘密」）。
const VARIANT_FOLD: Record<string, string> = { 臺: "台", 汙: "污", 祕: "秘", 啓: "啟", 裏: "裡" };
export const fold = (text: string) => text.toLocaleLowerCase("zh-TW").replace(/[臺汙祕啓裏]/gu, ch => VARIANT_FOLD[ch]);

/** 事件是否符合解析後的搜尋：時間窗內，且每個詞（含同義詞）都命中。回傳不符原因，符合回 null。 */
export function searchMismatch(e: IntelEvent, parsed: SearchQuery, now = Date.now()): "time" | "terms" | null {
  if (parsed.windowDays !== null) {
    const timestamp = Date.parse(e.timestamp);
    if (!(timestamp >= now - parsed.windowDays * 86_400_000 && timestamp <= now)) return "time";
  }
  // 機關新聞稿摘要常附機關署名（如「…交通警察大隊」），主題比對時一併去掉。
  const content = fold(`${e.title} ${(e.summary ?? "").replaceAll(e.source.name, "")} ${e.region} ${e.category}`);
  const withSource = `${content} ${fold(e.source.name)}`;
  // 每組首詞就是使用者輸入的詞；主題組只搜內容，具體詞仍可搜尋媒體或機關名。
  const hit = parsed.groups.every(group => {
    const hay = (Object.hasOwn(SEARCH_TOPICS, group[0]) || Object.hasOwn(SEARCH_ALIASES, group[0])) ? content : withSource;
    return group.some(term => hay.includes(fold(term)));
  });
  return hit ? null : "terms";
}
