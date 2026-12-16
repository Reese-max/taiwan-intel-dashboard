import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSite, markGovintelFeedGeneratorFailed } from "../scripts/build-site.mjs";

const feed = {
  schema_version: 1,
  generated_at: "2026-12-01T00:00:00.000Z",
  stale: false,
  status: "ok",
  stale_reasons: [],
  items: [{ title: "t" }],
};

test("marks an existing feed stale without changing its data", () => {
  const dir = mkdtempSync(join(tmpdir(), "feed-failure-"));
  try {
    const path = join(dir, "govintel-discovery.json");
    writeFileSync(path, JSON.stringify(feed));
    assert.equal(markGovintelFeedGeneratorFailed(dir), true);
    const result = JSON.parse(readFileSync(path, "utf8"));
    assert.equal(result.stale, true);
    assert.equal(result.status, "stale");
    assert.deepEqual(result.stale_reasons, ["generator_failed"]);
    assert.equal(result.generated_at, feed.generated_at);
    assert.deepEqual(result.items, feed.items);
    assert.equal(existsSync(join(dir, "govintel-discovery.json.tmp")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("does not duplicate an existing generator failure reason", () => {
  const dir = mkdtempSync(join(tmpdir(), "feed-failure-"));
  try {
    const path = join(dir, "govintel-discovery.json");
    writeFileSync(path, JSON.stringify({ ...feed, stale_reasons: ["data_too_old", "generator_failed"] }));
    assert.equal(markGovintelFeedGeneratorFailed(dir), true);
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")).stale_reasons, ["data_too_old", "generator_failed"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("does not create a missing feed", () => {
  const dir = mkdtempSync(join(tmpdir(), "feed-failure-"));
  try {
    assert.equal(markGovintelFeedGeneratorFailed(dir), false);
    assert.equal(existsSync(join(dir, "govintel-discovery.json")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("leaves invalid JSON unchanged", () => {
  const dir = mkdtempSync(join(tmpdir(), "feed-failure-"));
  try {
    const path = join(dir, "govintel-discovery.json");
    writeFileSync(path, "not json");
    const before = readFileSync(path);
    assert.equal(markGovintelFeedGeneratorFailed(dir), false);
    assert.deepEqual(readFileSync(path), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function setupIntegration(root) {
  const dataDir = join(root, "public", "data");
  const fixtureDir = join(root, "tests", "fixtures");
  const fixturePath = join(fixtureDir, "govintel-domestic.json");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(fixtureDir, { recursive: true });
  for (const name of ["domestic.json", "international.json"]) {
    writeFileSync(join(dataDir, name), '[{"id":"x","title":"x"}]');
  }
  writeFileSync(fixturePath, '[{"id":"f","title":"f"}]');
  const path = join(dataDir, "govintel-discovery.json");
  writeFileSync(path, JSON.stringify(feed));
  return { dataDir, fixturePath, path };
}

test("build continues and marks the feed when discovery fails", () => {
  const dir = mkdtempSync(join(tmpdir(), "feed-failure-"));
  try {
    const { dataDir, fixturePath, path } = setupIntegration(dir);
    const lines = [];
    const spawn = (_command, args) => ({ status: args.at(-1).endsWith("govintel-discovery.mjs") ? 1 : 0 });
    const log = (line) => lines.push(line);
    assert.equal(buildSite({ root: process.cwd(), prepareOptions: { dataDir, fixturePath }, spawn, log }), 0);
    const result = JSON.parse(readFileSync(path, "utf8"));
    assert.equal(result.status, "stale");
    assert.ok(result.stale_reasons.includes("generator_failed"));
    assert.ok(lines.join("\n").includes("generator_failed"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("successful builds leave the feed unchanged", () => {
  const dir = mkdtempSync(join(tmpdir(), "feed-failure-"));
  try {
    const { dataDir, fixturePath, path } = setupIntegration(dir);
    const before = readFileSync(path);
    const spawn = () => ({ status: 0 });
    const log = () => {};
    assert.equal(buildSite({ root: process.cwd(), prepareOptions: { dataDir, fixturePath }, spawn, log }), 0);
    assert.deepEqual(readFileSync(path), before);
    assert.equal(JSON.parse(readFileSync(path, "utf8")).status, "ok");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
