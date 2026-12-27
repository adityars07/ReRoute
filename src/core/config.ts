import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getConfigPath } from "./paths.js";
import type { ReRouteConfig } from "./types.js";

export const DEFAULT_CONFIG: ReRouteConfig = {
  minScore: 0.35,
  maxRecallResults: 3,
  sessionTtlHours: 24,
  maxSessionEvents: 250,
  maxStepsPerRoute: 40,
  autoSave: true,
  embeddings: {
    enabled: false,
    model: "Xenova/all-MiniLM-L6-v2",
    weight: 0.35,
  },
  extraTestPatterns: [],
};

function asNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : fallback;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ReRouteConfig {
  const configPath = getConfigPath(env);
  if (!existsSync(configPath)) {
    return structuredClone(DEFAULT_CONFIG);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(configPath, "utf8"));
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return structuredClone(DEFAULT_CONFIG);
  }

  const raw = parsed as Record<string, unknown>;
  const rawEmbeddings =
    typeof raw["embeddings"] === "object" &&
    raw["embeddings"] !== null &&
    !Array.isArray(raw["embeddings"])
      ? (raw["embeddings"] as Record<string, unknown>)
      : {};

  return {
    minScore: asNumber(raw["minScore"], DEFAULT_CONFIG.minScore, 0, 1),
    maxRecallResults: Math.round(
      asNumber(raw["maxRecallResults"], DEFAULT_CONFIG.maxRecallResults, 1, 20),
    ),
    sessionTtlHours: asNumber(raw["sessionTtlHours"], DEFAULT_CONFIG.sessionTtlHours, 1, 720),
    maxSessionEvents: Math.round(
      asNumber(raw["maxSessionEvents"], DEFAULT_CONFIG.maxSessionEvents, 10, 2000),
    ),
    maxStepsPerRoute: Math.round(
      asNumber(raw["maxStepsPerRoute"], DEFAULT_CONFIG.maxStepsPerRoute, 1, 200),
    ),
    autoSave: asBoolean(raw["autoSave"], DEFAULT_CONFIG.autoSave),
    embeddings: {
      enabled: asBoolean(rawEmbeddings["enabled"], DEFAULT_CONFIG.embeddings.enabled),
      model: asString(rawEmbeddings["model"], DEFAULT_CONFIG.embeddings.model),
      weight: asNumber(rawEmbeddings["weight"], DEFAULT_CONFIG.embeddings.weight, 0, 1),
    },
    extraTestPatterns: asStringArray(raw["extraTestPatterns"]),
  };
}

export function saveConfig(
  config: ReRouteConfig,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const configPath = getConfigPath(env);
  mkdirSync(path.dirname(configPath), { recursive: true });
  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return configPath;
}
