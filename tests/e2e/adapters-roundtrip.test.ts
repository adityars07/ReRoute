import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CLI_BIN = path.resolve("dist/cli/index.js");

interface FixtureCase {
  agent: string;
  promptEvent: string;
  promptPayload: (sid: string, cwd: string, prompt: string) => Record<string, unknown>;
  editEvent: string;
  editPayload: (sid: string, cwd: string, file: string) => Record<string, unknown>;
  testEvent: string;
  testPayload: (sid: string, cwd: string, command: string) => Record<string, unknown>;
  stopEvent: string;
  stopPayload: (sid: string, cwd: string) => Record<string, unknown>;
}

const CASES: FixtureCase[] = [
  {
    agent: "codex",
    promptEvent: "UserPromptSubmit",
    promptPayload: (session_id, cwd, prompt) => ({ session_id, cwd, prompt }),
    editEvent: "PostToolUse",
    editPayload: (session_id, cwd, file_path) => ({
      session_id, cwd, tool_name: "apply_patch", tool_input: { file_path, patch: "SECRET" },
    }),
    testEvent: "PostToolUse",
    testPayload: (session_id, cwd, command) => ({
      session_id, cwd, tool_name: "Bash", tool_input: { command }, tool_response: { exit_code: 0 },
    }),
    stopEvent: "Stop",
    stopPayload: (session_id, cwd) => ({ session_id, cwd }),
  },
  {
    agent: "cursor",
    promptEvent: "beforeSubmitPrompt",
    promptPayload: (conversation_id, cwd, prompt) => ({ conversation_id, workspace_roots: [cwd], prompt }),
    editEvent: "afterFileEdit",
    editPayload: (conversation_id, cwd, file_path) => ({
      conversation_id, workspace_roots: [cwd], file_path, edits: [{ new_string: "SECRET" }],
    }),
    testEvent: "afterShellExecution",
    testPayload: (conversation_id, cwd, command) => ({
      conversation_id, workspace_roots: [cwd], command, exit_code: 0,
    }),
    stopEvent: "stop",
    stopPayload: (conversation_id, cwd) => ({ conversation_id, workspace_roots: [cwd] }),
  },
  {
    agent: "copilot",
    promptEvent: "userPromptSubmitted",
    promptPayload: (sessionId, cwd, prompt) => ({ sessionId, cwd, prompt }),
    editEvent: "postToolUse",
    editPayload: (sessionId, cwd, file) => ({
      sessionId, cwd, toolName: "edit", toolArgs: { path: file, content: "SECRET" },
    }),
    testEvent: "postToolUse",
    testPayload: (sessionId, cwd, command) => ({
      sessionId, cwd, toolName: "bash", toolArgs: { command }, result: { success: true },
    }),
    stopEvent: "sessionEnd",
    stopPayload: (sessionId, cwd) => ({ sessionId, cwd }),
  },
  {
    agent: "gemini-cli",
    promptEvent: "BeforeAgent",
    promptPayload: (session_id, cwd, prompt) => ({ session_id, cwd, prompt }),
    editEvent: "AfterTool",
    editPayload: (session_id, cwd, file_path) => ({
      session_id, cwd, tool_name: "write_file", tool_input: { file_path, content: "SECRET" },
    }),
    testEvent: "AfterTool",
    testPayload: (session_id, cwd, command) => ({
      session_id, cwd, tool_name: "run_shell_command", tool_input: { command }, tool_response: { exit_code: 0 },
    }),
    stopEvent: "AfterAgent",
    stopPayload: (session_id, cwd) => ({ session_id, cwd }),
  },
  {
    agent: "opencode",
    promptEvent: "chat.message",
    promptPayload: (sessionId, cwd, prompt) => ({ sessionId, cwd, prompt }),
    editEvent: "tool.execute.after",
    editPayload: (sessionId, cwd, file_path) => ({
      sessionId, cwd, tool: "edit", args: { file_path },
    }),
    testEvent: "tool.execute.after",
    testPayload: (sessionId, cwd, command) => ({
      sessionId, cwd, tool: "bash", args: { command }, exitCode: 0,
    }),
    stopEvent: "session.idle",
    stopPayload: (sessionId, cwd) => ({ sessionId, cwd }),
  },
];

describe("All adapters fixture round-trip e2e", () => {
  let homeDir: string;
  let workDir: string;

  beforeEach(() => {
    homeDir = mkdtempSync(path.join(os.tmpdir(), "reroute-all-home-"));
    workDir = mkdtempSync(path.join(os.tmpdir(), "reroute-all-work-"));
  });

  afterEach(() => {
    rmSync(homeDir, { recursive: true, force: true });
    rmSync(workDir, { recursive: true, force: true });
  });

  it.each(CASES)("$agent completes prompt -> edit -> passing test -> stop -> recall", (c) => {
    const sid = `${c.agent}-e2e`;
    const run = (event: string, payload: Record<string, unknown>) =>
      spawnSync(process.execPath, [CLI_BIN, "hook", c.agent, event], {
        cwd: workDir,
        input: JSON.stringify(payload),
        env: { ...process.env, REROUTE_HOME: homeDir },
        encoding: "utf8",
      });

    expect(run(c.promptEvent, c.promptPayload(sid, workDir, `Fix ${c.agent} retry backoff overflow`)).status).toBe(0);
    expect(run(c.editEvent, c.editPayload(sid, workDir, path.join(workDir, "src/retry.ts"))).status).toBe(0);
    expect(run(c.testEvent, c.testPayload(sid, workDir, "npx vitest run tests/retry.test.ts")).status).toBe(0);
    expect(run(c.stopEvent, c.stopPayload(sid, workDir)).status).toBe(0);

    const recall = run(c.promptEvent, c.promptPayload(`${sid}-2`, workDir, `${c.agent} retry backoff overflow`));
    expect(recall.status).toBe(0);
    expect(recall.stdout).toContain("src/retry.ts");
    expect(recall.stdout).not.toContain("SECRET");
  });
});
