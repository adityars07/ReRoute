import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CLI_BIN = path.resolve("packages/cli/dist/index.js");

function runCli(args: string[], home: string, cwd: string, input?: string) {
  return spawnSync(process.execPath, [CLI_BIN, ...args], {
    cwd,
    input,
    env: { ...process.env, REROUTE_HOME: home },
    encoding: "utf8",
  });
}

describe("Phase 1 bundled CLI & Claude Code hook e2e", () => {
  let homeDir: string;
  let workDir: string;

  beforeEach(() => {
    homeDir = mkdtempSync(path.join(os.tmpdir(), "reroute-p1-home-"));
    workDir = mkdtempSync(path.join(os.tmpdir(), "reroute-p1-work-"));
  });

  afterEach(() => {
    rmSync(homeDir, { recursive: true, force: true });
    rmSync(workDir, { recursive: true, force: true });
  });

  it("runs doctor, save (unverified), list, show, search, stats, export/import, forget, run, and init", () => {
    expect(runCli(["init", "--agent", "claude-code"], homeDir, workDir).status).toBe(0);

    const doc = runCli(["doctor", "--json"], homeDir, workDir);
    expect(doc.status).toBe(0);
    const docJson = JSON.parse(doc.stdout) as { storage: { dbOk: boolean; fts5Ok: boolean; backend: string } };
    expect(docJson.storage.dbOk).toBe(true);
    expect(docJson.storage.fts5Ok).toBe(true);
    expect(docJson.storage.backend).toBe("better-sqlite3");

    const saved = runCli(
      ["save", "--title", "Fix Windows path normalization", "--file", "packages/core/src/paths.ts", "--json"],
      homeDir,
      workDir,
    );
    expect(saved.status).toBe(0);
    const route = JSON.parse(saved.stdout) as { id: string; status: string };
    expect(route.status).toBe("unverified");

    expect(runCli(["list"], homeDir, workDir).stdout).toContain(route.id);
    expect(runCli(["show", route.id], homeDir, workDir).stdout).toContain("paths.ts");

    const hit = runCli(["search", "Windows path normalization", "--json"], homeDir, workDir);
    expect(JSON.parse(hit.stdout) as unknown[]).toHaveLength(1);
    const miss = runCli(["search", "Kubernetes helm ingress TLS", "--json"], homeDir, workDir);
    expect(JSON.parse(miss.stdout) as unknown[]).toEqual([]);

    const bundlePath = path.join(workDir, "export.json");
    expect(runCli(["export", "--out", bundlePath], homeDir, workDir).status).toBe(0);
    expect(runCli(["forget", route.id], homeDir, workDir).status).toBe(0);
    expect(runCli(["import", bundlePath, "--json"], homeDir, workDir).status).toBe(0);
    expect(runCli(["stats", "--json"], homeDir, workDir).stdout).toContain('"totalRoutes": 1');

    expect(runCli(["run", "--", process.execPath, "-e", "process.exit(0)"], homeDir, workDir).status).toBe(0);
    expect(runCli(["run", "--", process.execPath, "-e", "process.exit(5)"], homeDir, workDir).status).toBe(5);
  });

  it("handles full Claude Code hook capture -> stop -> recall round-trip without blocking", () => {
    const sid = "cc-mono-1";
    const hook = (event: string, payload: unknown) =>
      runCli(["hook", "claude-code", event], homeDir, workDir, JSON.stringify(payload));

    expect(hook("UserPromptSubmit", { session_id: sid, cwd: workDir, prompt: "Fix parser crash on empty CSV" }).status).toBe(0);
    expect(hook("PostToolUse", { session_id: sid, cwd: workDir, tool_name: "Edit", tool_input: { file_path: path.join(workDir, "src/csv.ts"), new_string: "HIDE_ME" } }).status).toBe(0);
    expect(hook("PostToolUse", { session_id: sid, cwd: workDir, tool_name: "Bash", tool_input: { command: "npx vitest run tests/csv.test.ts" }, tool_response: { stdout: "pass" } }).status).toBe(0);
    expect(hook("Stop", { session_id: sid, cwd: workDir }).status).toBe(0);

    const recall = hook("UserPromptSubmit", { session_id: "cc-mono-2", cwd: workDir, prompt: "parser crash empty CSV" });
    expect(recall.status).toBe(0);
    expect(recall.stdout).toContain("src/csv.ts");
    expect(recall.stdout).not.toContain("HIDE_ME");

    expect(runCli(["hook", "claude-code", "UserPromptSubmit"], homeDir, workDir, "{bad").status).toBe(0);
  });

  it("shares --global routes across separate git checkouts via ~/.reroute", () => {
    const userHome = mkdtempSync(path.join(os.tmpdir(), "reroute-user-home-"));
    const repoA = mkdtempSync(path.join(os.tmpdir(), "reroute-repo-a-"));
    const repoB = mkdtempSync(path.join(os.tmpdir(), "reroute-repo-b-"));
    mkdirSync(path.join(repoA, ".git"));
    mkdirSync(path.join(repoB, ".git"));

    const env = { ...process.env, HOME: userHome, USERPROFILE: userHome };
    delete env["REROUTE_HOME"];

    const runWithUserHome = (args: string[], cwd: string) =>
      spawnSync(process.execPath, [CLI_BIN, ...args], { cwd, env, encoding: "utf8" });

    try {
      const saved = runWithUserHome(
        ["save", "--global", "--title", "Fix shared TLS certificate error", "--step", "update CA bundle", "--json"],
        repoA,
      );
      expect(saved.status).toBe(0);
      const route = JSON.parse(saved.stdout) as { id: string; repoKey: string; status: string };
      expect(route.repoKey).toBe("global");
      expect(route.status).toBe("unverified");
      expect(existsSync(path.join(repoA, ".reroute", "reroute.db"))).toBe(false);
      expect(existsSync(path.join(userHome, ".reroute", "reroute.db"))).toBe(true);

      const hitFromB = runWithUserHome(["search", "--global", "shared TLS certificate error", "--json"], repoB);
      expect(hitFromB.status).toBe(0);
      expect(JSON.parse(hitFromB.stdout) as Array<{ route: { id: string } }>).toMatchObject([
        { route: { id: route.id } },
      ]);

      expect(runWithUserHome(["list", "--global"], repoB).stdout).toContain(route.id);
      expect(runWithUserHome(["show", "--global", route.id], repoB).stdout).toContain("update CA bundle");
      expect(runWithUserHome(["forget", "--global", route.id], repoB).status).toBe(0);
      expect(runWithUserHome(["search", "--global", "shared TLS certificate error", "--json"], repoB).stdout.trim()).toBe("[]");
    } finally {
      rmSync(userHome, { recursive: true, force: true });
      rmSync(repoA, { recursive: true, force: true });
      rmSync(repoB, { recursive: true, force: true });
    }
  });
});
