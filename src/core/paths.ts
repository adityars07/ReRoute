import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Resolve ReRoute's local data directory across Linux, macOS, and Windows.
 * Honours REROUTE_HOME for isolation, testing, and custom installations.
 */
export function getDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env["REROUTE_HOME"]?.trim();
  if (override) {
    return path.resolve(override);
  }

  const platform = process.platform;
  const home = os.homedir();

  if (platform === "win32") {
    const localAppData = env["LOCALAPPDATA"]?.trim();
    if (localAppData) {
      return path.join(localAppData, "reroute");
    }
    return path.join(home, "AppData", "Local", "reroute");
  }

  if (platform === "darwin") {
    return path.join(home, "Library", "Application Support", "reroute");
  }

  const xdg = env["XDG_DATA_HOME"]?.trim();
  if (xdg) {
    return path.join(xdg, "reroute");
  }
  return path.join(home, ".local", "share", "reroute");
}

export function getDbPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getDataDir(env), "reroute.db");
}

export function getConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getDataDir(env), "config.json");
}

/**
 * Walk upwards from cwd to find the nearest VCS root (.git). Falls back to cwd.
 */
export function findRepoRoot(cwd: string): string {
  let current = path.resolve(cwd);
  const { root } = path.parse(current);

  for (;;) {
    if (existsSync(path.join(current, ".git"))) {
      return current;
    }
    if (current === root) {
      return path.resolve(cwd);
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return path.resolve(cwd);
    }
    current = parent;
  }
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
 * Never returns raw user home directory prefixes when avoidable.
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
