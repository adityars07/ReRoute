import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  CaptureService,
  DEFAULT_CONFIG,
  RouteMatcher,
  RouteRepository,
  SessionRepository,
  openDatabase,
} from "../packages/core/dist/index.js";

const tmpHome = mkdtempSync(path.join(os.tmpdir(), "reroute-demo-"));
const dbPath = path.join(tmpHome, "reroute.db");

console.log("=== ReRoute Demo (isolated local SQLite) ===");
console.log(`Temp DB: ${dbPath}\n`);

const { db, close } = openDatabase({ dbPath });
try {
  const routes = new RouteRepository(db);
  const sessions = new SessionRepository(db);
  const capture = new CaptureService(sessions, routes, DEFAULT_CONFIG);
  const matcher = new RouteMatcher(routes, DEFAULT_CONFIG);

  // 1. Cold session: prompt -> edit -> failing test -> edit -> passing test -> finalize
  capture.recordEvent({
    sessionId: "demo-1",
    agent: "claude-code",
    cwd: "/example/app",
    kind: "prompt",
    summary: "Fix OAuth refresh token 401 race condition on concurrent requests",
  });
  capture.recordEvent({
    sessionId: "demo-1",
    agent: "claude-code",
    cwd: "/example/app",
    kind: "edit",
    target: "/example/app/src/auth/refresh.ts",
    summary: "add single-flight refresh lock",
  });
  capture.recordEvent({
    sessionId: "demo-1",
    agent: "claude-code",
    cwd: "/example/app",
    kind: "test",
    command: "npx vitest run tests/auth.test.ts",
    exitStatus: 1,
    errorText: "401 Unauthorized: invalid_grant with token=sk-proj-abcdefghijklmnopqrstuvwxyz1234",
  });
  capture.recordEvent({
    sessionId: "demo-1",
    agent: "claude-code",
    cwd: "/example/app",
    kind: "edit",
    target: "/example/app/src/auth/refresh.ts",
    summary: "clear cached promise in finally block",
  });
  capture.recordEvent({
    sessionId: "demo-1",
    agent: "claude-code",
    cwd: "/example/app",
    kind: "test",
    command: "npx vitest run tests/auth.test.ts",
    exitStatus: 0,
  });

  const finalized = capture.finalizeSession("demo-1");
  console.log("1. Auto-save after passing test run:", finalized.saved ? `SAVED (${finalized.route?.status})` : finalized.reason);
  console.log("   Redacted error signature:", finalized.route?.errorSignature);

  // 2. Weak match check
  const unrelated = matcher.match({ query: "Configure Kubernetes ingress TLS certificate" });
  console.log(`2. Weak unrelated query matches: ${unrelated.length} (expected 0)`);

  // 3. Warm recall
  const hits = matcher.match({ query: "concurrent OAuth refresh token 401 invalid_grant" });
  console.log(`3. Warm recall matches: ${hits.length}`);
  if (hits[0]) {
    console.log(`   Top hit: ${hits[0].route.id} (score ${hits[0].score.toFixed(2)}) — ${hits[0].route.title}`);
    routes.recordOutcome(hits[0].route.id, "success", "demo-2", 5);
  }

  console.log("\n4. Stats:", routes.getStats());
} finally {
  close();
  rmSync(tmpHome, { recursive: true, force: true });
}
