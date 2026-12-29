import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export function readJsonFile(filePath: string): Record<string, unknown> | null {
  if (!existsSync(filePath)) return null;
  const raw = readFileSync(filePath, "utf8").trim();
  if (!raw) return {};
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Expected a JSON object in ${filePath}`);
  }
  return parsed as Record<string, unknown>;
}

export function writeJsonWithBackup(
  filePath: string,
  data: Record<string, unknown>,
  dryRun: boolean,
): { backupPath: string | null } {
  if (dryRun) return { backupPath: null };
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

export function readTextFile(filePath: string): string | null {
  if (!existsSync(filePath)) return null;
  return readFileSync(filePath, "utf8");
}

export function writeTextWithBackup(
  filePath: string,
  content: string,
  dryRun: boolean,
): { backupPath: string | null } {
  if (dryRun) return { backupPath: null };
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

export function toPortableCommandPath(filePath: string): string {
  return filePath.replace(/\\/g, "/");
}
