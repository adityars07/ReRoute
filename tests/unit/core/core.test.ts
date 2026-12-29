import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CaptureService,
  DEFAULT_CONFIG,
  RouteMatcher,
  RouteRepository,
  SessionRepository,
  buildExportBundle,
  importExportBundle,
  openDatabase,
} from "@reroute/core";

describe("core better-sqlite3 capture, matching, and Zod transfer", () => {
  let closeDb: () => void;
  let routes: RouteRepository;
  let sessions: SessionRepository;
  let capture: CaptureService;
  let matcher: RouteMatcher;

  beforeEach(() => {
    const handle = openDatabase({ dbPath: ":memory:" });
    closeDb = handle.close;
    routes = new RouteRepository(handle.db);
    sessions = new SessionRepository(handle.db);
    capture = new CaptureService(sessions, routes, DEFAULT_CONFIG);
    matcher = new RouteMatcher(routes, DEFAULT_CONFIG);
  });

  afterEach(() => {
    closeDb();
  });

  it("auto-saves verified route only when real tests pass after last edit", () => {
    capture.recordEvent({ sessionId: "s1", agent: "claude-code", cwd: "/repo", kind: "prompt", summary: "Fix OAuth refresh race" });
    capture.recordEvent({ sessionId: "s1", agent: "claude-code", cwd: "/repo", kind: "edit", target: "/repo/src/auth.ts" });
    capture.recordEvent({ sessionId: "s1", agent: "claude-code", cwd: "/repo", kind: "test", command: "pnpm test", exitStatus: 1, errorText: "401 invalid_grant token=sk-proj-abcdefghijklmnopqrstuvwxyz" });
    capture.recordEvent({ sessionId: "s1", agent: "claude-code", cwd: "/repo", kind: "edit", target: "/repo/src/auth.ts" });
    capture.recordEvent({ sessionId: "s1", agent: "claude-code", cwd: "/repo", kind: "test", command: "pnpm test", exitStatus: 0 });

    const res = capture.finalizeSession("s1");
    expect(res.saved).toBe(true);
    expect(res.route?.status).toBe("verified");
    expect(res.route?.errorSignature).not.toContain("sk-proj-");
    expect(sessions.getEvents("s1")).toEqual([]);
  });

  it("rejects edit-after-pass, fake test commands, and test-without-edit", () => {
    capture.recordEvent({ sessionId: "s2", agent: "test", cwd: "/repo", kind: "edit", target: "/repo/a.ts" });
    capture.recordEvent({ sessionId: "s2", agent: "test", cwd: "/repo", kind: "test", command: "npm test", exitStatus: 0 });
    capture.recordEvent({ sessionId: "s2", agent: "test", cwd: "/repo", kind: "edit", target: "/repo/a.ts" });
    expect(capture.finalizeSession("s2").saved).toBe(false);

    capture.recordEvent({ sessionId: "s3", agent: "test", cwd: "/repo", kind: "edit", target: "/repo/a.ts" });
    capture.recordEvent({ sessionId: "s3", agent: "test", cwd: "/repo", kind: "test", command: 'echo "npm test passed"', exitStatus: 0 });
    expect(capture.finalizeSession("s3").saved).toBe(false);

    capture.recordEvent({ sessionId: "s4", agent: "test", cwd: "/repo", kind: "test", command: "pytest", exitStatus: 0 });
    expect(capture.finalizeSession("s4").saved).toBe(false);
  });

  it("matches strongly relevant routes, drops weak matches, and validates exports with Zod", () => {
    routes.create({
      id: "rt_fts5",
      title: "Fix SQLite FTS5 syntax error on punctuation",
      problemSummary: "Colons in query break MATCH expression",
      errorSignature: "fts5: syntax error",
      repoKey: "repoA",
      status: "verified",
      source: "auto",
      steps: [{ kind: "edit", target: "packages/core/src/matching/keyword.ts", summary: "quote tokens" }],
    });

    expect(matcher.match({ query: "SQLite FTS5 syntax error colons", repoKey: "repoA" })).toHaveLength(1);
    expect(matcher.match({ query: "Kubernetes ingress TLS certificate", repoKey: "repoA" })).toEqual([]);

    const bundle = buildExportBundle(routes);
    const other = openDatabase({ dbPath: ":memory:" });
    try {
      const otherRepo = new RouteRepository(other.db);
      const summary = importExportBundle(otherRepo, bundle);
      expect(summary.imported).toBe(1);
      expect(otherRepo.getById("rt_fts5")?.status).toBe("unverified");
      expect(() => importExportBundle(otherRepo, { bad: true })).toThrow();
    } finally {
      other.close();
    }
  });
});
