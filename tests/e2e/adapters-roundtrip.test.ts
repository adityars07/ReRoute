import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CLI_BIN = path.resolve("packages/cli/dist/index.js");

const CASES = [
  {
    agent: "codex",
    promptEvent: "UserPromptSubmit",
    prompt: (sid: string, cwd: string, text: string) => ({ session_id: sid, cwd, prompt: text }),
    editEvent: "PostToolUse",
    edit: (sid: string, cwd: string, file: string) => ({ session_id: sid, cwd, tool_name: "apply_patch", tool_input: { file_path: file, patch: "SECRET" } }),
    testEvent: "PostToolUse",
    test: (sid: string, cwd: string, command: string) => ({ session_id: sid, cwd, tool_name: "Bash", tool_input: { command }, tool_response: { exit_code: 0 } }),
    stopEvent: "Stop",
    stop: (sid: string, cwd: string) => ({ session_id: sid, cwd }),
  },
  {
    agent: "cursor",
    promptEvent: "beforeSubmitPrompt",
    prompt: (sid: string, cwd: string, text: string) => ({ conversation_id: sid, workspace_roots: [cwd], prompt: text }),
    editEvent: "afterFileEdit",
    edit: (sid: string, cwd: string, file: string) => ({ conversation_id: sid, workspace_roots: [cwd], file_path: file, edits: [{ new_string: "SECRET" }] }),
    testEvent: "afterShellExecution",
    test: (sid: string, cwd: string, command: string) => ({ conversation_id: sid, workspace_roots: [cwd], command, exit_code: 0 }),
    stopEvent: "stop",
    stop: (sid: string, cwd: string) => ({ conversation_id: sid, workspace_roots: [cwd] }),
  },
  {
    agent: "copilot",
    promptEvent: "userPromptSubmitted",
    prompt: (sid: string, cwd: string, text: string) => ({ sessionId: sid, cwd, prompt: text }),
    editEvent: "postToolUse",
    edit: (sid: string, cwd: string, file: string) => ({ sessionId: sid, cwd, toolName: "edit", toolArgs: { path: file } }),
    testEvent: "postToolUse",
    test: (sid: string, cwd: string, command: string) => ({ sessionId: sid, cwd, toolName: "bash", toolArgs: { command }, result: { success: true } }),
    stopEvent: "sessionEnd",
    stop: (sid: string, cwd: string) => ({ sessionId: sid, cwd }),
  },
  {
    agent: "gemini-cli",
    promptEvent: "BeforeAgent",
    prompt: (sid: string, cwd: string, text: string) => ({ session_id: sid, cwd, prompt: text }),
    editEvent: "AfterTool",
    edit: (sid: string, cwd: string, file: string) => ({ session_id: sid, cwd, tool_name: "write_file", tool_input: { file_path: file, content: "SECRET" } }),
    testEvent: "AfterTool",
    test: (sid: string, cwd: string, command: string) => ({ session_id: sid, cwd, tool_name: "run_shell_command", tool_input: { command }, tool_response: { exit_code: 0 } }),
    stopEvent: "AfterAgent",
    stop: (sid: string, cwd: string) => ({ session_id: sid, cwd }),
  },
  {
    agent: "opencode",
    promptEvent: "chat.message",
    prompt: (sid: string, cwd: string, text: string) => ({ sessionId: sid, cwd, prompt: text }),
    editEvent: "tool.execute.after",
    edit: (sid: string, cwd: string, file: string) => ({ sessionId: sid, cwd, tool: "edit", args: { file_path: file } }),
    testEvent: "tool.execute.after",
    test: (sid: string, cwd: string, command: string) => ({ sessionId: sid, cwd, tool: "bash", args: { command }, exitCode: 0 }),
    stopEvent: "session.idle",
    stop: (sid: string, cwd: string) => ({ sessionId: sid, cwd }),
  },
];

describe("All adapters fixture round-trip e2e", () => {
  let homeDir: string;
  let workDir: string;

  beforeEach(() => {
    homeDir = mkdtempSync(path.join(os.tmpdir(), "reroute-p34-home-"));
    workDir = mkdtempSync(path.join(os.tmpdir(), "reroute-p34-work-"));
  });

  afterEach(() => {
    rmSync(homeDir, { recursive: true, force: true });
    rmSync(workDir, { recursive: true, force: true });
  });

  it.each(CASES)("$agent completes prompt -> edit -> passing test -> stop -> recall", (c) => {
    const sid = `${c.agent}-mono`;
    const run = (event: string, payload: unknown) =>
      spawnSync(process.execPath, [CLI_BIN, "hook", c.agent, event], {
        cwd: workDir,
        input: JSON.stringify(payload),
        env: { ...process.env, REROUTE_HOME: homeDir },
        encoding: "utf8",
      });

    expect(run(c.promptEvent, c.prompt(sid, workDir, `Fix ${c.agent} retry backoff`)).status).toBe(0);
    expect(run(c.editEvent, c.edit(sid, workDir, path.join(workDir, "src/retry.ts"))).status).toBe(0);
    expect(run(c.testEvent, c.test(sid, workDir, "npx vitest run tests/retry.test.ts")).status).toBe(0);
    expect(run(c.stopEvent, c.stop(sid, workDir)).status).toBe(0);

    const recall = run(c.promptEvent, c.prompt(`${sid}-2`, workDir, `${c.agent} retry backoff`));
    expect(recall.status).toBe(0);
    expect(recall.stdout).toContain("src/retry.ts");
    expect(recall.stdout).not.toContain("SECRET");
  });
});
