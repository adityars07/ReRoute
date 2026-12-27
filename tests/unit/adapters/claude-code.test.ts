import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { claudeCodeAdapter } from "../../../src/adapters/claude-code.js";
import type { MatchResult } from "../../../src/core/types.js";

describe("claudeCodeAdapter", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "reroute-claude-test-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("merges hooks idempotently while preserving existing config and user hooks", () => {
    const claudeDir = path.join(tmpDir, ".claude");
    mkdirSync(claudeDir, { recursive: true });
    const settingsPath = path.join(claudeDir, "settings.json");
    writeFileSync(
      settingsPath,
      JSON.stringify(
        {
          permissions: { allow: ["Bash(git status)"] },
          hooks: {
            PostToolUse: [
              {
                matcher: "Edit",
                hooks: [{ type: "command", command: "echo user-custom-hook" }],
              },
            ],
          },
        },
        null,
        2,
      ),
      "utf8",
    );

    claudeCodeAdapter.install({
      cwd: tmpDir,
      global: false,
      dryRun: false,
      commandPrefix: "reroute",
    });

    // Run twice to verify idempotency
    claudeCodeAdapter.install({
      cwd: tmpDir,
      global: false,
      dryRun: false,
      commandPrefix: "reroute",
    });

    const parsed = JSON.parse(readFileSync(settingsPath, "utf8")) as {
      permissions: { allow: string[] };
      hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>>;
    };
    expect(parsed.permissions.allow).toEqual(["Bash(git status)"]);
    const postHooks = parsed.hooks["PostToolUse"] ?? [];
    expect(postHooks.some((g) => g.hooks[0]?.command === "echo user-custom-hook")).toBe(true);
    // 1 preserved + 3 ReRoute PostToolUse groups (Edit|Write|MultiEdit, Read|Grep|Glob, Bash)
    expect(postHooks).toHaveLength(4);

    const doc = claudeCodeAdapter.doctor(tmpDir, false);
    expect(doc.hooksInstalled).toBe(true);
    expect(doc.issues).toEqual([]);
  });

  it("never extracts file contents from Edit/Write hook payloads", () => {
    const action = claudeCodeAdapter.parseHookEvent(
      "PostToolUse",
      {
        session_id: "sess-1",
        cwd: tmpDir,
        tool_name: "Edit",
        tool_input: {
          file_path: path.join(tmpDir, "src", "secret.ts"),
          old_string: "SUPER_SECRET_OLD_FILE_CONTENT",
          new_string: "SUPER_SECRET_NEW_FILE_CONTENT",
          content: "FULL_FILE_BODY",
        },
      },
      tmpDir,
    );

    expect(action.event?.kind).toBe("edit");
    const serialized = JSON.stringify(action);
    expect(serialized).not.toContain("SUPER_SECRET_OLD_FILE_CONTENT");
    expect(serialized).not.toContain("SUPER_SECRET_NEW_FILE_CONTENT");
    expect(serialized).not.toContain("FULL_FILE_BODY");
  });

  it("formats UserPromptSubmit recall output under hookSpecificOutput.additionalContext", () => {
    const fakeMatch: MatchResult = {
      score: 0.84,
      breakdown: {
        keywordScore: 0.8,
        tokenOverlapScore: 0.85,
        embeddingScore: 0,
        repoBoost: 1.12,
        statusWeight: 1,
        outcomeWeight: 1,
      },
      route: {
        id: "rt_123",
        title: "Fix date timezone parsing",
        problemSummary: "UTC shift on ISO date-only strings",
        errorSignature: "AssertionError: off by one day",
        repoKey: "abc",
        status: "verified",
        source: "auto",
        agent: "claude-code",
        testCommandLabel: "vitest run",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        lastUsedAt: null,
        useCount: 0,
        successCount: 0,
        failureCount: 0,
        confidence: 0.72,
        steps: [
          { id: 1, routeId: "rt_123", seq: 1, kind: "edit", target: "src/date.ts", summary: "edit", exitStatus: null },
        ],
      },
    };

    const output = claudeCodeAdapter.formatRecallOutput("UserPromptSubmit", [fakeMatch]);
    expect(output).not.toBeNull();
    const parsed = JSON.parse(output ?? "{}") as {
      hookSpecificOutput?: { hookEventName?: string; additionalContext?: string };
    };
    expect(parsed.hookSpecificOutput?.hookEventName).toBe("UserPromptSubmit");
    expect(parsed.hookSpecificOutput?.additionalContext).toContain("rt_123");
    expect(claudeCodeAdapter.formatRecallOutput("UserPromptSubmit", [])).toBeNull();
  });
});
