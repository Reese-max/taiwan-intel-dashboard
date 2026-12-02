-- /api/ask 限流計數表（D1 binding ASK_DB）。bucket 只含 IP 雜湊或日期，不存原始 IP。
CREATE TABLE IF NOT EXISTS ask_usage (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
