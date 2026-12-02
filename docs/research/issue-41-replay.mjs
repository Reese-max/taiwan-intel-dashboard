import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runBenchmark } from "../../scripts/ground-truth-benchmark.mjs";

const expectedIds = Array.from("ABCDEFGHIJ", (group) =>
  Array.from({ length: 5 }, (_, index) => `${group}0${index + 1}`),
).flat();
const auditFiles = [
  "docs/audits/50-persona-round-5-2026-09-17.md",
  ...(process.argv[2] ? [process.argv[2]] : []),
];
console.log(`node=${process.version}`);
for (const file of auditFiles) {
  const bytes = readFileSync(file);
  const ids = Array.from(bytes.toString("utf8").matchAll(/^\|\s*([A-J]0[1-5])\s*\|/gm), ([, id]) => id);
  assert.deepEqual(ids, expectedIds);
  console.log(JSON.stringify({ file, sha256: createHash("sha256").update(bytes).digest("hex"), ids }));
}

const data = "docs/ground-truth/relations";
const publishedBaseline = `${data}/baseline-v1.json`;
const benchmarkArgs = (suffix = "") => [
  `--events=${data}/events-v1.json`,
  `--pairs=${data}/pairs-v1${suffix}.jsonl`,
  `--locations=${data}/locations-v1${suffix}.jsonl`,
];
for (const suffix of ["", "-candidates"]) {
  const args = benchmarkArgs(suffix);
  console.log(`node scripts/ground-truth-benchmark.mjs ${args.join(" ")}`);
  const first = runBenchmark(args);
  const second = runBenchmark(args);
  assert.deepEqual(first, second);
  if (suffix === "" && existsSync(publishedBaseline)) {
    const baseline = JSON.parse(readFileSync(publishedBaseline, "utf8"));
    assert.equal(first.status, "baseline");
    assert.deepEqual(first.inputHashes, baseline.inputHashes);
  } else {
    assert.equal(first.status, "needs_review");
    assert.equal(first.relation.evaluated, 0);
    assert.equal(first.location.role.total, 0);
    assert.equal(first.location.precision.total, 0);
  }
  console.log(JSON.stringify({ identicalReplay: true, ...first }));
}

if (process.argv[3]) {
  const candidate = process.argv[3];
  const artifact = readFileSync(resolve(candidate, data, "baseline-v1.json"));
  const { runBenchmark: runCandidate } = await import(pathToFileURL(resolve(candidate, "scripts/ground-truth-benchmark.mjs")));
  const replay = runCandidate(benchmarkArgs());
  assert.deepEqual(replay, JSON.parse(artifact));
  console.log(JSON.stringify({
    archive: candidate,
    matchesArchivedBaseline: true,
    baselineSha256: createHash("sha256").update(artifact).digest("hex"),
    status: replay.status, counts: replay.counts, inputHashes: replay.inputHashes,
    policyHash: replay.policy.sha256, predictionsHash: replay.predictionsHash,
    sameEvent: replay.relation.sameEvent, falseMerge: replay.relation.falseMerge,
    missedRelation: replay.relation.missedRelation,
    role: replay.location.role, precision: replay.location.precision,
    region: replay.location.region, unknownRate: replay.location.unknownRate,
    errors: replay.errors,
  }));
}
