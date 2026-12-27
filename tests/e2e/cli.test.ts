import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CLI_BIN = path.resolve("dist/cli/index.js");

function runCli(args: string[], rerouteHome: string, cwd: string): {
  status: number | null;
  stdout: string;
  stderr: string;
} {
  const res = spawnSync(process.execPath, [CLI_BIN, ...args], {
    cwd,
    env: { ...process.env, REROUTE_HOME: rerouteHome },
    encoding: "utf8",
  });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

describe("CLI end-to-end", () => {
  let homeDir: string;
  let workDir: string;

  beforeEach(() => {
    homeDir = mkdtempSync(path.join(os.tmpdir(), "reroute-cli-home-"));
    workDir = mkdtempSync(path.join(os.tmpdir(), "reroute-cli-work-"));
  });

  afterEach(() => {
    rmSync(homeDir, { recursive: true, force: true });
    rmSync(workDir, { recursive: true, force: true });
  });

  it("supports init, doctor, save (unverified), list, show, search, export/import, stats, forget, and run", () => {
    // init
    const init = runCli(["init", "--agent", "claude-code"], homeDir, workDir);
    expect(init.status).toBe(0);

    // doctor
    const doc = runCli(["doctor", "--json"], homeDir, workDir);
    expect(doc.status).toBe(0);
    const docJson = JSON.parse(doc.stdout) as { storage: { dbOk: boolean; fts5Ok: boolean } };
    expect(docJson.storage.dbOk).toBe(true);
    expect(docJson.storage.fts5Ok).toBe(true);

    // manual save -> ALWAYS unverified
    const saved = runCli(
      [
        "save",
        "--title",
        "Fix Windows backslash path normalization",
        "--problem",
        "Relative paths break matching on win32",
        "--file",
        "src/core/paths.ts",
        "--step",
        "replace backslashes with forward slashes",
        "--json",
      ],
      homeDir,
      workDir,
    );
    expect(saved.status).toBe(0);
    const savedRoute = JSON.parse(saved.stdout) as { id: string; status: string };
    expect(savedRoute.status).toBe("unverified");

    // list + show
    expect(runCli(["list"], homeDir, workDir).stdout).toContain(savedRoute.id);
    expect(runCli(["show", savedRoute.id], homeDir, workDir).stdout).toContain("src/core/paths.ts");

    // search hit vs weak miss
    const hit = runCli(["search", "Windows backslash path normalization", "--json"], homeDir, workDir);
    expect(hit.status).toBe(0);
    expect(JSON.parse(hit.stdout) as unknown[]).toHaveLength(1);

    const miss = runCli(["search", "PostgreSQL replication lag vacuum tuning", "--json"], homeDir, workDir);
    expect(miss.status).toBe(0);
    expect(JSON.parse(miss.stdout) as unknown[]).toEqual([]);

    // export + forget + import
    const bundlePath = path.join(workDir, "bundle.json");
    expect(runCli(["export", "--out", bundlePath], homeDir, workDir).status).toBe(0);
    const bundleContent = readFileSync(bundlePath, "utf8");
    expect(bundleContent).toContain("reroute-export");

    expect(runCli(["forget", savedRoute.id], homeDir, workDir).status).toBe(0);
    expect(runCli(["stats", "--json"], homeDir, workDir).stdout).toContain('"totalRoutes": 0');

    const imp = runCli(["import", bundlePath, "--json"], homeDir, workDir);
    expect(imp.status).toBe(0);
    expect((JSON.parse(imp.stdout) as { imported: number }).imported).toBe(1);

    // run wrapper preserves exit code
    const okRun = runCli(["run", "--", process.execPath, "-e", "process.exit(0)"], homeDir, workDir);
    expect(okRun.status).toBe(0);
    const failRun = runCli(["run", "--", process.execPath, "-e", "process.exit(7)"], homeDir, workDir);
    expect(failRun.status).toBe(7);
  });
});
