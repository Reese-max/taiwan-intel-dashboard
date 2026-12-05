import { EventEmitter, once } from "node:events";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// @ts-expect-error — JS ESM module without types
import { createControlServer } from "../scripts/police-control-server.mjs";

function workspace({ withIndex = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "police-preview-"));
  const dist = join(root, "dist");
  mkdirSync(dist);
  if (withIndex) writeFileSync(join(dist, "index.html"), "<h1>preview</h1>");
  return { root, dist, dispose: () => rmSync(root, { recursive: true, force: true }) };
}

function fakeChild() {
  const child = new EventEmitter() as any;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  return child;
}

async function startServer(opts: Record<string, unknown> = {}) {
  const server = createControlServer({ port: 0, ...opts });
  await once(server, "listening");
  const address = server.address() as { address: string; port: number };
  return { server, address, base: `http://127.0.0.1:${address.port}` };
}

describe("police-control-server", () => {
  const servers: Array<ReturnType<typeof createControlServer>> = [];
  afterEach(() => {
    while (servers.length) {
      const server = servers.pop();
      server?.closeAllConnections?.();
      server?.close();
    }
  });

  const track = <T>(s: T): T => (servers.push(s as any), s);

  it("只綁 127.0.0.1，不對外開放", async () => {
    const f = workspace();
    try {
      const { server, address } = await startServer({ root: f.root });
      track(server);
      expect(address.address).toBe("127.0.0.1");
    } finally {
      f.dispose();
    }
  });

  it("畸形 percent-encoding 回 400，伺服器繼續服務", async () => {
    const f = workspace();
    try {
      const { server, base } = await startServer({ root: f.root });
      track(server);
      const bad = await fetch(`${base}/%E0%A4%A`);
      expect(bad.status).toBe(400);
      const ok = await fetch(`${base}/`);
      expect(ok.status).toBe(200);
      expect(await ok.text()).toContain("preview");
    } finally {
      f.dispose();
    }
  });

  it("dist 前綴的兄弟目錄不放行（../dist-esbuild 回 403）", async () => {
    const f = workspace();
    try {
      mkdirSync(join(f.root, "dist-esbuild"));
      writeFileSync(join(f.root, "dist-esbuild", "secret.txt"), "secret");
      const { server, base } = await startServer({ root: f.root });
      track(server);
      const slash = await fetch(`${base}/..%2fdist-esbuild%2fsecret.txt`);
      expect(slash.status).toBe(403);
      // 反斜線只在 Windows 是路徑分隔符（→403）；POSIX 上是檔名字元、留在 dist 內回退 index.html。兩者都不可讀到兄弟目錄內容。
      const backslash = await fetch(`${base}/..%5cdist-esbuild%5csecret.txt`);
      expect(await backslash.text()).not.toBe("secret");
      const ok = await fetch(`${base}/index.html`);
      expect(ok.status).toBe(200);
    } finally {
      f.dispose();
    }
  });

  it("dist/index.html 不存在時回 404，進程不崩潰", async () => {
    const f = workspace({ withIndex: false });
    try {
      const { server, base } = await startServer({ root: f.root });
      track(server);
      const res = await fetch(`${base}/`);
      expect(res.status).toBe(404);
      const again = await fetch(`${base}/missing.txt`);
      expect(again.status).toBe(404);
    } finally {
      f.dispose();
    }
  });

  it("POST /api/retry-police-source 拒絕非本機 Origin（403），允許 localhost 與 127.0.0.1", async () => {
    const f = workspace();
    try {
      const spawnImpl = vi.fn(() => {
        const child = fakeChild();
        setImmediate(() => child.emit("close", 0));
        return child;
      });
      const { server, base, address } = await startServer({ root: f.root, spawnImpl });
      track(server);
      const post = (origin?: string) =>
        fetch(`${base}/api/retry-police-source`, {
          method: "POST",
          headers: origin ? { origin } : {},
        });
      expect((await post("https://evil.example")).status).toBe(403);
      expect(spawnImpl).not.toHaveBeenCalled();
      expect((await post(`http://localhost:${address.port}`)).status).toBe(200);
      expect((await post(`http://127.0.0.1:${address.port}`)).status).toBe(200);
      expect((await post()).status).toBe(200);
      expect(spawnImpl).toHaveBeenCalledTimes(3);
    } finally {
      f.dispose();
    }
  });

  it("同一時間只允許一個子程序：執行中再收到回 409", async () => {
    const f = workspace();
    try {
      const child = fakeChild();
      const spawnImpl = vi.fn(() => child);
      const { server, base } = await startServer({ root: f.root, spawnImpl });
      track(server);
      const first = fetch(`${base}/api/retry-police-source`, { method: "POST" });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(spawnImpl).toHaveBeenCalledTimes(1);
      const second = await fetch(`${base}/api/retry-police-source`, { method: "POST" });
      expect(second.status).toBe(409);
      child.emit("close", 0);
      const firstRes = await first;
      expect(firstRes.status).toBe(200);
      expect((await firstRes.json()).ok).toBe(true);
    } finally {
      f.dispose();
    }
  });
});
