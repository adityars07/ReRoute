import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  codexAdapter,
  copilotAdapter,
  cursorAdapter,
  geminiCliAdapter,
  listAdapters,
  mergeCodexConfigToml,
  opencodeAdapter,
} from "@reroute/adapters";

describe("Phase 3 & 4 adapters", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "reroute-adapters-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("registers all 6 adapters with liveTested honestly false until live-tested", () => {
    expect(listAdapters().map((a) => a.id).sort()).toEqual([
      "claude-code", "codex", "copilot", "cursor", "gemini-cli", "opencode",
    ]);
    for (const adapter of listAdapters()) {
      expect(adapter.liveTested).toBe(false);
    }
  });

  it("codex preserves config.toml and hooks.json idempotently", () => {
    const dir = path.join(tmpDir, ".codex");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "config.toml"), 'model = "o4-mini"\n\n[mcp_servers.other]\ncommand = "npx"\n', "utf8");
    codexAdapter.install({ cwd: tmpDir, global: false, dryRun: false, commandPrefix: "reroute" });
    codexAdapter.install({ cwd: tmpDir, global: false, dryRun: false, commandPrefix: "reroute" });
    const toml = readFileSync(path.join(dir, "config.toml"), "utf8");
    expect(toml).toContain("[mcp_servers.other]");
    expect(toml).toContain("[mcp_servers.reroute]");
    expect(mergeCodexConfigToml(toml, 'node "/x/index.js"').content.match(/\[mcp_servers\.reroute\]/g)).toHaveLength(1);
    expect(codexAdapter.doctor(tmpDir, false).hooksInstalled).toBe(true);
  });

  it("cursor merges hooks.json + mcp.json and ignores edits[] file contents", () => {
    cursorAdapter.install({ cwd: tmpDir, global: false, dryRun: false, commandPrefix: "reroute" });
    const doc = cursorAdapter.doctor(tmpDir, false);
    expect(doc.hooksInstalled).toBe(true);
    expect(doc.mcpConfigured).toBe(true);
    const edit = cursorAdapter.parseHookEvent(
      "afterFileEdit",
      { conversation_id: "c1", workspace_roots: [tmpDir], file_path: path.join(tmpDir, "a.ts"), edits: [{ new_string: "SECRET" }] },
      tmpDir,
    );
    expect(JSON.stringify(edit)).not.toContain("SECRET");
  });

  it("copilot installs dedicated reroute.json with bash and powershell entries", () => {
    const res = copilotAdapter.install({ cwd: tmpDir, global: false, dryRun: false, commandPrefix: "reroute" });
    const text = readFileSync(res.filesModified[0] ?? "", "utf8");
    expect(text).toContain('"bash"');
    expect(text).toContain('"powershell"');
    expect(copilotAdapter.doctor(tmpDir, false).hooksInstalled).toBe(true);
  });

  it("gemini-cli preserves settings.json and configures mcpServers.reroute", () => {
    const dir = path.join(tmpDir, ".gemini");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ theme: "dark", mcpServers: { other: { command: "echo" } } }), "utf8");
    geminiCliAdapter.install({ cwd: tmpDir, global: false, dryRun: false, commandPrefix: "reroute" });
    const parsed = JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8")) as { theme: string; mcpServers: Record<string, unknown> };
    expect(parsed.theme).toBe("dark");
    expect(parsed.mcpServers["other"]).toBeDefined();
    expect(geminiCliAdapter.doctor(tmpDir, false).mcpConfigured).toBe(true);
  });

  it("opencode installs plugin and leaves opencode.jsonc untouched", () => {
    const jsonc = path.join(tmpDir, "opencode.jsonc");
    writeFileSync(jsonc, "// keep comment\n{}\n", "utf8");
    const res = opencodeAdapter.install({ cwd: tmpDir, global: false, dryRun: false, commandPrefix: "reroute" });
    expect(readFileSync(jsonc, "utf8")).toContain("// keep comment");
    expect(res.notes.some((n) => n.includes("JSONC"))).toBe(true);
    expect(opencodeAdapter.doctor(tmpDir, false).hooksInstalled).toBe(true);
  });
});
