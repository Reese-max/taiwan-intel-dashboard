import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

const src = readFileSync(new URL("../scripts/build-static.mjs", import.meta.url), "utf8");

const start = src.indexOf("<title>找不到頁面｜警察工作知識查詢｜新聞</title>");
const end = start >= 0 ? src.indexOf("</html>", start) : -1;
const html = start >= 0 && end >= 0 ? src.slice(start, end + "</html>".length) : "";

const scriptBody = (/<script>([\s\S]*?)<\/script>/.exec(html) ?? [])[1] ?? "";

function run(hostname: string) {
  const home = {
    href: "/",
    setAttribute(name: string, value: string) {
      if (name === "href") this.href = value;
    },
  };
  const kb = {
    href: "https://reese-max.github.io/taichung-police-intel/",
    setAttribute(name: string, value: string) {
      if (name === "href") this.href = value;
    },
  };
  const document = {
    querySelector(sel: string) {
      const m = /^a\[href="([^"]*)"\]$/.exec(sel);
      return m ? ([home, kb].find((l) => l.href === m[1]) ?? null) : null;
    },
  };
  new Function("location", "document", scriptBody)({ hostname }, document);
  return { home: home.href, kb: kb.href };
}

describe("404 page unified host links", () => {
  it("contains the 404 page markup", () => {
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(html).toContain('<a href="/">返回首頁</a>');
    expect(html).toContain(
      '<a href="https://reese-max.github.io/taichung-police-intel/">警察工作知識查詢</a>',
    );
  });

  it("has exactly one inline script after </main>", () => {
    expect(html.match(/<script>/g)).toHaveLength(1);
    const mainEnd = html.indexOf("</main>");
    expect(mainEnd).toBeGreaterThanOrEqual(0);
    expect(mainEnd).toBeLessThan(html.indexOf("<script>"));
  });

  it("rewrites links to relative paths on the unified host", () => {
    expect(run("police-knowledge.pages.dev")).toEqual({
      home: "/news",
      kb: "/taichung-police-intel/",
    });
  });

  it("rewrites links on unified host subdomains", () => {
    expect(run("abc123.police-knowledge.pages.dev")).toEqual({
      home: "/news",
      kb: "/taichung-police-intel/",
    });
  });

  it("matches the unified host case-insensitively", () => {
    expect(run("POLICE-KNOWLEDGE.PAGES.DEV")).toEqual({
      home: "/news",
      kb: "/taichung-police-intel/",
    });
  });

  it("leaves links unchanged on other hosts", () => {
    const unchanged = {
      home: "/",
      kb: "https://reese-max.github.io/taichung-police-intel/",
    };
    expect(run("taiwan-intel-dashboard.pages.dev")).toEqual(unchanged);
    expect(run("evilpolice-knowledge.pages.dev")).toEqual(unchanged);
    expect(run("police-knowledge.pages.dev.evil.com")).toEqual(unchanged);
  });

  it("does not throw on an empty hostname", () => {
    expect(run("")).toEqual({
      home: "/",
      kb: "https://reese-max.github.io/taichung-police-intel/",
    });
  });
});
