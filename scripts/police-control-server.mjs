import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createReadStream, existsSync, realpathSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const PORT = Number(process.env.PORT || 4173);
// 本機 preview 只綁 loopback，不對區網開放靜態檔與控制端點。
const HOST = "127.0.0.1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj, null, 2);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(body);
}

export function createControlServer({ root = ROOT, port = PORT, host = HOST, spawnImpl = spawn } = {}) {
  const dist = join(root, "dist");
  // 同一時間只跑一個 retry 子程序，避免重複點按或並發請求疊加。
  let busy = false;

  function serveStatic(req, res) {
    const url = new URL(req.url || "/", `http://localhost:${port}`);
    let relative;
    try {
      relative = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    } catch {
      // 畸形 percent-encoding 回 400，不讓整個進程崩潰。
      res.writeHead(400);
      res.end("Bad Request");
      return;
    }
    const filePath = normalize(join(dist, relative));
    const distRoot = normalize(dist);
    // 只放行 DIST 本身或其子路徑；startsWith 無分隔符會放行 ../dist-esbuild 這種同前綴兄弟目錄。
    if (filePath !== distRoot && !filePath.startsWith(distRoot + sep)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    const target = existsSync(filePath) && statSync(filePath).isFile() ? filePath : join(dist, "index.html");
    if (!existsSync(target)) {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }
    const type = MIME[extname(target)] || "application/octet-stream";
    res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
    createReadStream(target)
      // 萬一檔案在檢查後被移除，error 事件只斷線不崩潰。
      .on("error", () => res.destroy())
      .pipe(res);
  }

  function retryPolice(req, res) {
    // 帶 Origin 的跨站 POST（使用者瀏覽的其他網站）只允許本機 preview 來源。
    const boundPort = server.address()?.port ?? port;
    const origin = req.headers.origin;
    if (origin && origin !== `http://localhost:${boundPort}` && origin !== `http://127.0.0.1:${boundPort}`) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    if (busy) {
      sendJson(res, 409, { ok: false, error: "另一個 retry 仍在執行中" });
      return;
    }
    busy = true;
    let done = false;
    const finish = (status, obj) => {
      if (done) return;
      done = true;
      busy = false;
      sendJson(res, status, obj);
    };
    const child = spawnImpl(process.execPath, ["--env-file=.env", "scripts/fetch-live.mjs", "--sources=police"], {
      cwd: root,
      env: process.env,
      shell: false,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      finish(500, { ok: false, error: String(error?.message || error) });
    });
    child.on("close", (code) => {
      finish(code === 0 ? 200 : 500, {
        ok: code === 0,
        code,
        stdout: stdout.slice(-6000),
        stderr: stderr.slice(-6000),
      });
    });
  }

  const server = createServer((req, res) => {
    if (req.method === "POST" && req.url?.startsWith("/api/retry-police-source")) {
      retryPolice(req, res);
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405);
      res.end("Method Not Allowed");
      return;
    }
    serveStatic(req, res);
  });

  server.listen(port, host, () => {
    console.log(`Police control preview: http://localhost:${server.address().port}`);
  });
  return server;
}

// realpath：經 junction／symlink 路徑啟動時 argv[1] 與 import.meta.url（已解析實體路徑）不同，直接比對會靜默不啟動。
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createControlServer();
}
