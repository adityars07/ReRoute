import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getConfigPath } from "./paths.js";
import { ReRouteConfigSchema } from "./schemas.js";
import type { ReRouteConfig } from "./types.js";

export const DEFAULT_CONFIG: ReRouteConfig = ReRouteConfigSchema.parse({});

export function loadConfig(
  cwd: string = process.cwd(),
  env: NodeJS.ProcessEnv = process.env,
): ReRouteConfig {
  const configPath = getConfigPath(cwd, env);
  if (!existsSync(configPath)) {
    return structuredClone(DEFAULT_CONFIG);
  }
  try {
    const raw: unknown = JSON.parse(readFileSync(configPath, "utf8"));
    const parsed = ReRouteConfigSchema.safeParse(raw);
    return parsed.success ? parsed.data : structuredClone(DEFAULT_CONFIG);
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

export function saveConfig(
  config: ReRouteConfig,
  cwd: string = process.cwd(),
  env: NodeJS.ProcessEnv = process.env,
): string {
  const validated = ReRouteConfigSchema.parse(config);
  const configPath = getConfigPath(cwd, env);
  mkdirSync(path.dirname(configPath), { recursive: true });
  writeFileSync(configPath, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
  return configPath;
}
