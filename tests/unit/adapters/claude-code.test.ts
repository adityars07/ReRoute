import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { claudeCodeAdapter } from "@reroute/adapters";

describe("claudeCodeAdapter", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "reroute-cc-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("merges hooks idempotently while preserving user config and hooks", () => {
    const dir = path.join(tmpDir, ".claude");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, "settings.json"),
      JSON.stringify({
        permissions: { allow: ["Bash(git status)"] },
        hooks: { PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "echo keep" }] }] },
      }),
      "utf8",
    );

    claudeCodeAdapter.install({ cwd: tmpDir, global: false, dryRun: false, commandPrefix: "reroute" });
    claudeCodeAdapter.install({ cwd: tmpDir, global: false, dryRun: false, commandPrefix: "reroute" });

    const parsed = JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8")) as {
      permissions: { allow: string[] };
      hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>>;
    };
    expect(parsed.permissions.allow).toEqual(["Bash(git status)"]);
    expect(parsed.hooks["PostToolUse"]).toHaveLength(4);
    expect(claudeCodeAdapter.doctor(tmpDir, false).hooksInstalled).toBe(true);
  });

  it("never extracts file contents from Edit/Write payloads", () => {
    const action = claudeCodeAdapter.parseHookEvent(
      "PostToolUse",
      {
        session_id: "s1",
        cwd: tmpDir,
        tool_name: "Edit",
        tool_input: { file_path: path.join(tmpDir, "src/a.ts"), new_string: "SECRET_BODY", content: "FULL" },
      },
      tmpDir,
    );
    expect(action.event?.kind).toBe("edit");
    expect(JSON.stringify(action)).not.toContain("SECRET_BODY");
    expect(JSON.stringify(action)).not.toContain("FULL");
  });
});
