import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { codexAdapter, mergeCodexConfigToml } from "../../../src/adapters/codex.js";
import { cursorAdapter } from "../../../src/adapters/cursor.js";

describe("codexAdapter", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "reroute-codex-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("preserves existing config.toml and hooks.json idempotently", () => {
    const codexDir = path.join(tmpDir, ".codex");
    mkdirSync(codexDir, { recursive: true });
    writeFileSync(
      path.join(codexDir, "config.toml"),
      'model = "o4-mini"\n\n[mcp_servers.other]\ncommand = "npx"\nargs = ["-y", "other"]\n',
      "utf8",
    );
    writeFileSync(
      path.join(codexDir, "hooks.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo keep" }] }],
        },
      }),
      "utf8",
    );

    codexAdapter.install({ cwd: tmpDir, global: false, dryRun: false, commandPrefix: "reroute" });
    codexAdapter.install({ cwd: tmpDir, global: false, dryRun: false, commandPrefix: "reroute" });

    const toml = readFileSync(path.join(codexDir, "config.toml"), "utf8");
    expect(toml).toContain('model = "o4-mini"');
    expect(toml).toContain("[mcp_servers.other]");
    expect(toml).toContain("[mcp_servers.reroute]");

    const doc = codexAdapter.doctor(tmpDir, false);
    expect(doc.hooksInstalled).toBe(true);
    expect(doc.mcpConfigured).toBe(true);
    expect(doc.issues).toEqual([]);

    // Re-merging node prefix updates cleanly without duplication
    const updated = mergeCodexConfigToml(toml, 'node "/tmp/dist/cli/index.js"');
    expect(updated.content.match(/\[mcp_servers\.reroute\]/g)).toHaveLength(1);
    expect(updated.content).toContain("[mcp_servers.other]");
  });

  it("parses Codex hook events without leaking file/patch contents", () => {
    const edit = codexAdapter.parseHookEvent(
      "PostToolUse",
      {
        session_id: "cx-1",
        cwd: tmpDir,
        tool_name: "apply_patch",
        tool_input: { file_path: path.join(tmpDir, "src/app.ts"), patch: "SECRET_DIFF_CONTENT" },
      },
      tmpDir,
    );
    expect(edit.event?.kind).toBe("edit");
    expect(JSON.stringify(edit)).not.toContain("SECRET_DIFF_CONTENT");

    const test = codexAdapter.parseHookEvent(
      "PostToolUse",
      {
        session_id: "cx-1",
        cwd: tmpDir,
        tool_name: "Bash",
        tool_input: { command: "cargo test" },
        tool_response: { exit_code: 0 },
      },
      tmpDir,
    );
    expect(test.event?.kind).toBe("test");
    expect(test.event?.passed).toBe(true);
  });
});

describe("cursorAdapter", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "reroute-cursor-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("merges hooks.json and mcp.json idempotently preserving existing entries", () => {
    const dir = path.join(tmpDir, ".cursor");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, "hooks.json"),
      JSON.stringify({ version: 1, hooks: { stop: [{ command: "echo user-stop" }] } }),
      "utf8",
    );
    writeFileSync(
      path.join(dir, "mcp.json"),
      JSON.stringify({ mcpServers: { existing: { command: "echo" } } }),
      "utf8",
    );

    cursorAdapter.install({ cwd: tmpDir, global: false, dryRun: false, commandPrefix: "reroute" });
    cursorAdapter.install({ cwd: tmpDir, global: false, dryRun: false, commandPrefix: "reroute" });

    const hooks = JSON.parse(readFileSync(path.join(dir, "hooks.json"), "utf8")) as {
      version: number;
      hooks: Record<string, Array<{ command: string }>>;
    };
    expect(hooks.version).toBe(1);
    expect(hooks.hooks["stop"]).toHaveLength(2);
    expect(hooks.hooks["stop"]?.some((h) => h.command === "echo user-stop")).toBe(true);

    const mcp = JSON.parse(readFileSync(path.join(dir, "mcp.json"), "utf8")) as {
      mcpServers: Record<string, unknown>;
    };
    expect(mcp.mcpServers["existing"]).toBeDefined();
    expect(mcp.mcpServers["reroute"]).toBeDefined();

    const doc = cursorAdapter.doctor(tmpDir, false);
    expect(doc.hooksInstalled).toBe(true);
    expect(doc.mcpConfigured).toBe(true);
  });

  it("ignores Cursor afterFileEdit edits[] contents", () => {
    const action = cursorAdapter.parseHookEvent(
      "afterFileEdit",
      {
        conversation_id: "cur-1",
        workspace_roots: [tmpDir],
        file_path: path.join(tmpDir, "src/index.ts"),
        edits: [{ old_string: "SECRET_OLD", new_string: "SECRET_NEW" }],
      },
      tmpDir,
    );
    expect(action.event?.kind).toBe("edit");
    expect(JSON.stringify(action)).not.toContain("SECRET_OLD");
    expect(JSON.stringify(action)).not.toContain("SECRET_NEW");
  });
});
