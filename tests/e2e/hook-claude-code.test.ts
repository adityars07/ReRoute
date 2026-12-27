import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CLI_BIN = path.resolve("dist/cli/index.js");

function runHook(event: string, payload: string, rerouteHome: string, cwd: string): {
  status: number | null;
  stdout: string;
} {
  const res = spawnSync(process.execPath, [CLI_BIN, "hook", "claude-code", event], {
    cwd,
    input: payload,
    env: { ...process.env, REROUTE_HOME: rerouteHome },
    encoding: "utf8",
  });
  return { status: res.status, stdout: res.stdout };
}

describe("Claude Code hook round-trip e2e", () => {
  let homeDir: string;
  let workDir: string;

  beforeEach(() => {
    homeDir = mkdtempSync(path.join(os.tmpdir(), "reroute-hook-home-"));
    workDir = mkdtempSync(path.join(os.tmpdir(), "reroute-hook-work-"));
  });

  afterEach(() => {
    rmSync(homeDir, { recursive: true, force: true });
    rmSync(workDir, { recursive: true, force: true });
  });

  it("captures edit -> fail -> edit -> pass -> stop and recalls on a similar prompt", () => {
    const sid = "claude-e2e-1";

    expect(
      runHook(
        "UserPromptSubmit",
        JSON.stringify({ session_id: sid, cwd: workDir, prompt: "Fix parser crash on empty CSV header row" }),
        homeDir,
        workDir,
      ).status,
    ).toBe(0);

    expect(
      runHook(
        "PostToolUse",
        JSON.stringify({
          session_id: sid,
          cwd: workDir,
          tool_name: "Edit",
          tool_input: {
            file_path: path.join(workDir, "src", "csv-parser.ts"),
            new_string: "DO_NOT_STORE_THIS_CODE_CONTENT",
          },
        }),
        homeDir,
        workDir,
      ).status,
    ).toBe(0);

    expect(
      runHook(
        "PostToolUseFailure",
        JSON.stringify({
          session_id: sid,
          cwd: workDir,
          tool_name: "Bash",
          tool_input: { command: "npx vitest run tests/csv.test.ts" },
          error: "TypeError: Cannot read properties of undefined (token=sk-proj-abcdefghijklmnopqrstuvwxyz1234)",
        }),
        homeDir,
        workDir,
      ).status,
    ).toBe(0);

    expect(
      runHook(
        "PostToolUse",
        JSON.stringify({
          session_id: sid,
          cwd: workDir,
          tool_name: "Edit",
          tool_input: { file_path: path.join(workDir, "src", "csv-parser.ts") },
        }),
        homeDir,
        workDir,
      ).status,
    ).toBe(0);

    expect(
      runHook(
        "PostToolUse",
        JSON.stringify({
          session_id: sid,
          cwd: workDir,
          tool_name: "Bash",
          tool_input: { command: "npx vitest run tests/csv.test.ts" },
          tool_response: { stdout: "1 passed", stderr: "" },
        }),
        homeDir,
        workDir,
      ).status,
    ).toBe(0);

    expect(
      runHook("Stop", JSON.stringify({ session_id: sid, cwd: workDir }), homeDir, workDir).status,
    ).toBe(0);

    // Check saved route via CLI list
    const listRes = spawnSync(process.execPath, [CLI_BIN, "list", "--json"], {
      cwd: workDir,
      env: { ...process.env, REROUTE_HOME: homeDir },
      encoding: "utf8",
    });
    const list = JSON.parse(listRes.stdout) as Array<{ id: string; status: string }>;
    expect(list).toHaveLength(1);
    expect(list[0]?.status).toBe("verified");

    const showRes = spawnSync(process.execPath, [CLI_BIN, "show", list[0]?.id ?? "", "--json"], {
      cwd: workDir,
      env: { ...process.env, REROUTE_HOME: homeDir },
      encoding: "utf8",
    });
    expect(showRes.stdout).not.toContain("DO_NOT_STORE_THIS_CODE_CONTENT");
    expect(showRes.stdout).not.toContain("sk-proj-");

    // Similar prompt recalls it via hookSpecificOutput.additionalContext
    const recall = runHook(
      "UserPromptSubmit",
      JSON.stringify({ session_id: "claude-e2e-2", cwd: workDir, prompt: "CSV parser crash when header row is empty" }),
      homeDir,
      workDir,
    );
    expect(recall.status).toBe(0);
    const recallJson = JSON.parse(recall.stdout) as {
      hookSpecificOutput?: { hookEventName?: string; additionalContext?: string };
    };
    expect(recallJson.hookSpecificOutput?.hookEventName).toBe("UserPromptSubmit");
    expect(recallJson.hookSpecificOutput?.additionalContext).toContain("src/csv-parser.ts");

    // Bad JSON on stdin must NEVER block the agent
    expect(runHook("UserPromptSubmit", "{not valid json", homeDir, workDir).status).toBe(0);
  });
});
