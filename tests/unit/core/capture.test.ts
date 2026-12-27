import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CaptureService } from "../../../src/core/capture.js";
import { DEFAULT_CONFIG } from "../../../src/core/config.js";
import { openDatabase } from "../../../src/core/storage/db.js";
import { RouteRepository } from "../../../src/core/storage/route-repo.js";
import { SessionRepository } from "../../../src/core/storage/session-repo.js";

describe("CaptureService verification invariants", () => {
  let closeDb: () => void;
  let routes: RouteRepository;
  let sessions: SessionRepository;
  let capture: CaptureService;

  beforeEach(() => {
    const handle = openDatabase({ dbPath: ":memory:" });
    closeDb = handle.close;
    routes = new RouteRepository(handle.db);
    sessions = new SessionRepository(handle.db);
    capture = new CaptureService(sessions, routes, DEFAULT_CONFIG);
  });

  afterEach(() => {
    closeDb();
  });

  it("auto-saves as verified when real tests pass strictly after the last edit", () => {
    capture.recordEvent({
      sessionId: "s1",
      agent: "claude-code",
      cwd: "/repo",
      kind: "prompt",
      summary: "Fix auth token refresh loop when clock skew exceeds 5s",
    });
    capture.recordEvent({
      sessionId: "s1",
      agent: "claude-code",
      cwd: "/repo",
      kind: "read",
      target: "/repo/src/auth/refresh.ts",
    });
    capture.recordEvent({
      sessionId: "s1",
      agent: "claude-code",
      cwd: "/repo",
      kind: "test",
      command: "npx vitest run tests/auth.test.ts",
      exitStatus: 1,
      errorText: "AssertionError: token refresh loop detected with API_KEY=sk-proj-abcdefghijklmnopqrstuvwxyz",
    });
    capture.recordEvent({
      sessionId: "s1",
      agent: "claude-code",
      cwd: "/repo",
      kind: "edit",
      target: "/repo/src/auth/refresh.ts",
    });
    capture.recordEvent({
      sessionId: "s1",
      agent: "claude-code",
      cwd: "/repo",
      kind: "test",
      command: "npx vitest run tests/auth.test.ts",
      exitStatus: 0,
    });

    const result = capture.finalizeSession("s1");
    expect(result.saved).toBe(true);
    expect(result.route?.status).toBe("verified");
    expect(result.route?.source).toBe("auto");
    expect(result.route?.errorSignature).not.toContain("sk-proj-");
    expect(result.route?.errorSignature).toContain("[REDACTED]");
    // Ephemeral session events are cleared after finalization
    expect(sessions.getEvents("s1")).toEqual([]);
  });

  it("refuses to auto-save when a file is edited AFTER the last passing test run", () => {
    capture.recordEvent({ sessionId: "s2", agent: "test", cwd: "/repo", kind: "edit", target: "/repo/a.ts" });
    capture.recordEvent({ sessionId: "s2", agent: "test", cwd: "/repo", kind: "test", command: "npm test", exitStatus: 0 });
    capture.recordEvent({ sessionId: "s2", agent: "test", cwd: "/repo", kind: "edit", target: "/repo/a.ts" });

    const res = capture.finalizeSession("s2");
    expect(res.saved).toBe(false);
    expect(res.reason).toContain("edited after");
    expect(routes.list()).toHaveLength(0);
  });

  it("refuses to auto-save when no real test command ran (e.g. echo pass)", () => {
    capture.recordEvent({ sessionId: "s3", agent: "test", cwd: "/repo", kind: "edit", target: "/repo/a.ts" });
    capture.recordEvent({ sessionId: "s3", agent: "test", cwd: "/repo", kind: "test", command: 'echo "npm test passed"', exitStatus: 0 });

    const res = capture.finalizeSession("s3");
    expect(res.saved).toBe(false);
    expect(routes.list()).toHaveLength(0);
  });

  it("refuses to auto-save when tests passed without any prior file edit", () => {
    capture.recordEvent({ sessionId: "s4", agent: "test", cwd: "/repo", kind: "test", command: "pytest", exitStatus: 0 });

    const res = capture.finalizeSession("s4");
    expect(res.saved).toBe(false);
    expect(res.reason).toContain("no file edit");
  });

  it("refuses to auto-save when a test fails after an earlier passing run", () => {
    capture.recordEvent({ sessionId: "s5", agent: "test", cwd: "/repo", kind: "edit", target: "/repo/a.ts" });
    capture.recordEvent({ sessionId: "s5", agent: "test", cwd: "/repo", kind: "test", command: "pytest tests/a.py", exitStatus: 0 });
    capture.recordEvent({ sessionId: "s5", agent: "test", cwd: "/repo", kind: "test", command: "pytest", exitStatus: 1 });

    const res = capture.finalizeSession("s5");
    expect(res.saved).toBe(false);
    expect(res.reason).toContain("failed after");
  });
});
