import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { copilotAdapter } from "../../../src/adapters/copilot.js";
import { geminiCliAdapter } from "../../../src/adapters/gemini-cli.js";
import { opencodeAdapter } from "../../../src/adapters/opencode.js";
import { listAdapters } from "../../../src/adapters/registry.js";

describe("Phase 4 adapters (Copilot, Gemini CLI, OpenCode)", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "reroute-p4-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("registers all 6 adapters with honest liveTested flags", () => {
    const ids = listAdapters().map((a) => a.id).sort();
    expect(ids).toEqual([
      "claude-code",
      "codex",
      "copilot",
      "cursor",
      "gemini-cli",
      "opencode",
    ]);
    // None claimed live-tested until actually executed against live binaries.
    for (const adapter of listAdapters()) {
      expect(adapter.liveTested).toBe(false);
    }
  });

  it("copilot installs dedicated reroute.json with bash and powershell entries", () => {
    const res = copilotAdapter.install({
      cwd: tmpDir,
      global: false,
      dryRun: false,
      commandPrefix: "reroute",
    });
    expect(res.filesModified[0]).toContain(path.join(".github", "hooks", "reroute.json"));
    const content = readFileSync(res.filesModified[0] ?? "", "utf8");
    expect(content).toContain('"bash"');
    expect(content).toContain('"powershell"');
    expect(copilotAdapter.doctor(tmpDir, false).hooksInstalled).toBe(true);

    const parsed = copilotAdapter.parseHookEvent(
      "postToolUse",
      {
        sessionId: "cp-1",
        cwd: tmpDir,
        toolName: "bash",
        toolArgs: { command: "go test ./..." },
        result: { success: true },
      },
      tmpDir,
    );
    expect(parsed.event?.kind).toBe("test");
    expect(parsed.event?.passed).toBe(true);
  });

  it("gemini-cli preserves existing settings.json hooks and configures mcpServers.reroute", () => {
    const dir = path.join(tmpDir, ".gemini");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, "settings.json"),
      JSON.stringify({
        theme: "dark",
        hooks: {
          BeforeAgent: [{ matcher: "", hooks: [{ type: "command", command: "echo keep-me" }] }],
        },
        mcpServers: { other: { command: "echo" } },
      }),
      "utf8",
    );

    geminiCliAdapter.install({ cwd: tmpDir, global: false, dryRun: false, commandPrefix: "reroute" });
    geminiCliAdapter.install({ cwd: tmpDir, global: false, dryRun: false, commandPrefix: "reroute" });

    const parsed = JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8")) as {
      theme: string;
      hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>>;
      mcpServers: Record<string, unknown>;
    };
    expect(parsed.theme).toBe("dark");
    expect(parsed.hooks["BeforeAgent"]).toHaveLength(2);
    expect(parsed.mcpServers["other"]).toBeDefined();
    expect(parsed.mcpServers["reroute"]).toBeDefined();

    const doc = geminiCliAdapter.doctor(tmpDir, false);
    expect(doc.hooksInstalled).toBe(true);
    expect(doc.mcpConfigured).toBe(true);

    const edit = geminiCliAdapter.parseHookEvent(
      "AfterTool",
      {
        session_id: "gm-1",
        cwd: tmpDir,
        tool_name: "write_file",
        tool_input: { file_path: path.join(tmpDir, "src/g.ts"), content: "PRIVATE_FILE_BODY" },
      },
      tmpDir,
    );
    expect(edit.event?.kind).toBe("edit");
    expect(JSON.stringify(edit)).not.toContain("PRIVATE_FILE_BODY");
  });

  it("opencode installs plugin and opencode.json, leaving opencode.jsonc untouched", () => {
    const res = opencodeAdapter.install({
      cwd: tmpDir,
      global: false,
      dryRun: false,
      commandPrefix: "reroute",
    });
    expect(res.filesModified.some((f) => f.endsWith("reroute.mjs"))).toBe(true);
    const pluginCode = readFileSync(path.join(tmpDir, ".opencode", "plugins", "reroute.mjs"), "utf8");
    expect(pluginCode).toContain("tool.execute.after");
    expect(pluginCode).toContain("session.idle");

    const doc = opencodeAdapter.doctor(tmpDir, false);
    expect(doc.hooksInstalled).toBe(true);
    expect(doc.mcpConfigured).toBe(true);

    // JSONC protection check
    const tmp2 = mkdtempSync(path.join(os.tmpdir(), "reroute-oc-jsonc-"));
    try {
      const jsoncPath = path.join(tmp2, "opencode.jsonc");
      writeFileSync(jsoncPath, '// user comment\n{ "theme": "nord" }\n', "utf8");
      const res2 = opencodeAdapter.install({
        cwd: tmp2,
        global: false,
        dryRun: false,
        commandPrefix: "reroute",
      });
      expect(readFileSync(jsoncPath, "utf8")).toContain("// user comment");
      expect(res2.notes.some((n) => n.includes("JSONC"))).toBe(true);
    } finally {
      rmSync(tmp2, { recursive: true, force: true });
    }
  });
});
