import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Safely read a JSON object from disk.
 * Returns null if the file does not exist; throws only if existing JSON is invalid.
 */
export function readJsonFile(filePath: string): Record<string, unknown> | null {
  if (!existsSync(filePath)) {
    return null;
  }
  const raw = readFileSync(filePath, "utf8").trim();
  if (!raw) {
    return {};
  }
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Expected a JSON object in ${filePath}`);
  }
  return parsed as Record<string, unknown>;
}

/**
 * Write JSON back to disk with a timestamped backup when modifying an existing file.
 */
export function writeJsonWithBackup(
  filePath: string,
  data: Record<string, unknown>,
  dryRun: boolean,
): { backupPath: string | null } {
  if (dryRun) {
    return { backupPath: null };
  }

  mkdirSync(path.dirname(filePath), { recursive: true });
  let backupPath: string | null = null;
  if (existsSync(filePath)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    backupPath = `${filePath}.reroute-bak-${stamp}`;
    copyFileSync(filePath, backupPath);
  }

  writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  return { backupPath };
}

/**
 * Safely read a UTF-8 text file or return null if absent.
 */
export function readTextFile(filePath: string): string | null {
  if (!existsSync(filePath)) {
    return null;
  }
  return readFileSync(filePath, "utf8");
}

/**
 * Write a text file with optional backup when modifying an existing file.
 */
export function writeTextWithBackup(
  filePath: string,
  content: string,
  dryRun: boolean,
): { backupPath: string | null } {
  if (dryRun) {
    return { backupPath: null };
  }

  mkdirSync(path.dirname(filePath), { recursive: true });
  let backupPath: string | null = null;
  if (existsSync(filePath)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    backupPath = `${filePath}.reroute-bak-${stamp}`;
    copyFileSync(filePath, backupPath);
  }

  writeFileSync(filePath, content, "utf8");
  return { backupPath };
}

/**
 * Normalize command path for cross-platform shell hook execution.
 */
export function toPortableCommandPath(filePath: string): string {
  return filePath.replace(/\\/g, "/");
}
