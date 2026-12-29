import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Walk upwards from cwd to find the nearest git root (.git). Returns null if none found.
 */
export function findGitRoot(cwd: string): string | null {
  let current = path.resolve(cwd);
  const { root } = path.parse(current);

  for (;;) {
    if (existsSync(path.join(current, ".git"))) {
      return current;
    }
    if (current === root) {
      return null;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

export function findRepoRoot(cwd: string): string {
  return findGitRoot(cwd) ?? path.resolve(cwd);
}

/**
 * Resolve ReRoute's shared user-level `.reroute/` directory (`~/.reroute`).
 * Still honours REROUTE_HOME so tests and custom installs remain isolated.
 */
export function getGlobalDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env["REROUTE_HOME"]?.trim();
  if (override) {
    return path.resolve(override);
  }
  return path.join(os.homedir(), ".reroute");
}

export function getGlobalDbPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getGlobalDataDir(env), "reroute.db");
}

/**
 * Resolve ReRoute's `.reroute/` data directory across Linux, macOS, and Windows:
 *   1. REROUTE_HOME env override (used for isolation and tests)
 *   2. `<git-root>/.reroute` when inside a git repository
 *   3. `~/.reroute` outside any git repository
 */
export function getDataDir(cwd: string = process.cwd(), env: NodeJS.ProcessEnv = process.env): string {
  const override = env["REROUTE_HOME"]?.trim();
  if (override) {
    return path.resolve(override);
  }
  const gitRoot = findGitRoot(cwd);
  if (gitRoot) {
    return path.join(gitRoot, ".reroute");
  }
  return path.join(os.homedir(), ".reroute");
}

export function getDbPath(cwd: string = process.cwd(), env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getDataDir(cwd, env), "reroute.db");
}

export function getConfigPath(cwd: string = process.cwd(), env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getDataDir(cwd, env), "config.json");
}

/**
 * Compute a stable, privacy-preserving repo key (short SHA-256 of normalized repo root).
 */
export function computeRepoKey(cwd?: string): string {
  if (!cwd) {
    return "global";
  }
  const root = findRepoRoot(cwd);
  const normalized =
    process.platform === "win32"
      ? root.replace(/\\/g, "/").toLowerCase()
      : root.replace(/\\/g, "/");
  return createHash("sha256").update(normalized).digest("hex").slice(0, 16);
}

/**
 * Normalize a file path to a portable forward-slash relative path where possible.
 */
export function normalizeRelativePath(filePath: string, cwd?: string): string {
  const trimmed = filePath.trim();
  if (!trimmed) {
    return "";
  }

  let candidate = trimmed;
  if (cwd && path.isAbsolute(trimmed)) {
    const repoRoot = findRepoRoot(cwd);
    const rel = path.relative(repoRoot, path.resolve(trimmed));
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
      candidate = rel;
    } else {
      const relCwd = path.relative(path.resolve(cwd), path.resolve(trimmed));
      if (relCwd && !relCwd.startsWith("..") && !path.isAbsolute(relCwd)) {
        candidate = relCwd;
      } else {
        candidate = path.basename(trimmed);
      }
    }
  } else if (path.isAbsolute(trimmed)) {
    const home = os.homedir();
    if (trimmed.startsWith(home)) {
      candidate = path.join("~", path.relative(home, trimmed));
    } else {
      candidate = path.basename(trimmed);
    }
  }

  return candidate.replace(/\\/g, "/").replace(/^\.\//, "");
}
