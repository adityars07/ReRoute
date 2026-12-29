import { readFileSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_CONFIG,
  RouteMatcher,
  RouteRepository,
  openDatabase,
} from "../packages/core/dist/index.js";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(readFileSync(path.join(DIR, "corpus.json"), "utf8"));

const { db, close } = openDatabase({ dbPath: ":memory:" });
try {
  const routes = new RouteRepository(db);
  for (const r of corpus.routes) {
    routes.create({
      id: r.id,
      title: r.title,
      problemSummary: r.problemSummary,
      errorSignature: r.errorSignature,
      repoKey: "bench-repo",
      status: "verified",
      source: "auto",
      agent: "benchmark",
      steps: r.steps,
    });
  }

  const matcher = new RouteMatcher(routes, DEFAULT_CONFIG);
  let r1 = 0;
  let r3 = 0;
  const latencies = [];

  for (const item of corpus.positives) {
    const t0 = performance.now();
    const hits = matcher.match({ query: item.query, repoKey: "bench-repo", limit: 3 });
    latencies.push(performance.now() - t0);
    if (hits[0]?.route.id === item.expectedId) {
      r1 += 1;
    }
    if (hits.some((h) => h.route.id === item.expectedId)) {
      r3 += 1;
    }
  }

  let falsePositives = 0;
  for (const neg of corpus.negatives) {
    const t0 = performance.now();
    const hits = matcher.match({ query: neg.query, repoKey: "bench-repo", limit: 3 });
    latencies.push(performance.now() - t0);
    if (hits.length > 0) {
      falsePositives += 1;
    }
  }

  const avgMs = latencies.reduce((a, b) => a + b, 0) / Math.max(1, latencies.length);
  const posCount = corpus.positives.length;
  const negCount = corpus.negatives.length;

  console.log("ReRoute Matching Benchmark (FTS5 + Token Overlap + Trigram)");
  console.log(`  Corpus:          ${corpus.routes.length} routes, ${posCount} positives, ${negCount} negatives`);
  console.log(`  Threshold:       minScore=${DEFAULT_CONFIG.minScore}`);
  console.log(`  Recall@1:        ${r1}/${posCount} (${((r1 / posCount) * 100).toFixed(1)}%)`);
  console.log(`  Recall@3:        ${r3}/${posCount} (${((r3 / posCount) * 100).toFixed(1)}%)`);
  console.log(`  False positives: ${falsePositives}/${negCount} (${((falsePositives / negCount) * 100).toFixed(1)}%)`);
  console.log(`  Avg latency:     ${avgMs.toFixed(2)} ms/query`);
  console.log("  Note: Measure real agent tool-call savings on your own repos via `reroute stats` and `record_outcome`.");

  if (r1 < posCount || falsePositives > 0) {
    process.exitCode = 1;
  }
} finally {
  close();
}
