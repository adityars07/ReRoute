import { claudeCodeAdapter } from "./claude-code.js";
import { codexAdapter } from "./codex.js";
import { copilotAdapter } from "./copilot.js";
import { cursorAdapter } from "./cursor.js";
import { geminiCliAdapter } from "./gemini-cli.js";
import { opencodeAdapter } from "./opencode.js";
import type { AdapterId, AgentAdapter } from "./types.js";

const ADAPTERS: readonly AgentAdapter[] = [
  claudeCodeAdapter,
  codexAdapter,
  cursorAdapter,
  copilotAdapter,
  geminiCliAdapter,
  opencodeAdapter,
];

export function listAdapters(): readonly AgentAdapter[] {
  return ADAPTERS;
}

export function getAdapter(id: string): AgentAdapter | null {
  return ADAPTERS.find((adapter) => adapter.id === (id as AdapterId)) ?? null;
}

export function detectInstalledAdapters(cwd: string): AgentAdapter[] {
  return ADAPTERS.filter((adapter) => adapter.detect(cwd));
}
