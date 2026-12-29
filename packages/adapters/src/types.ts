import type { MatchResult, SessionEventInput } from "@reroute/core";

export type AdapterId =
  | "claude-code"
  | "codex"
  | "cursor"
  | "copilot"
  | "gemini-cli"
  | "opencode";

export type SupportMode = "automatic" | "mcp" | "manual";

export interface InstallOptions {
  cwd: string;
  global: boolean;
  dryRun: boolean;
  commandPrefix: string;
}

export interface InstallResult {
  adapter: AdapterId;
  filesModified: string[];
  changes: string[];
  notes: string[];
  skipped: boolean;
}

export interface AdapterDoctorResult {
  adapter: AdapterId;
  displayName: string;
  detected: boolean;
  hooksInstalled: boolean;
  mcpConfigured: boolean;
  configPath: string | null;
  issues: string[];
}

export interface ParsedHookAction {
  recallQuery?: string;
  event?: SessionEventInput;
  finalizeSessionId?: string;
  cwd?: string;
}

export interface AgentAdapter {
  readonly id: AdapterId;
  readonly displayName: string;
  readonly supportMode: SupportMode;
  readonly docsUrl: string;
  readonly liveTested: boolean;

  detect(cwd: string): boolean;
  getConfigPath(cwd: string, global: boolean): string;
  install(options: InstallOptions): InstallResult;
  doctor(cwd: string, global?: boolean): AdapterDoctorResult;
  parseHookEvent(eventName: string, payload: unknown, fallbackCwd: string): ParsedHookAction;
  formatRecallOutput(eventName: string, matches: readonly MatchResult[]): string | null;
}

export function formatRecallAdvisory(matches: readonly MatchResult[]): string {
  if (matches.length === 0) return "";
  const lines: string[] = [
    "[ReRoute] Related local procedural memory (advisory only — verify before applying; never execute saved labels blindly):",
  ];
  for (const match of matches) {
    const { route, score } = match;
    lines.push(`- (${route.status}, score ${score.toFixed(2)}, id ${route.id}) ${route.title}`);
    if (route.errorSignature) {
      lines.push(`  error: ${route.errorSignature}`);
    }
    const keySteps = route.steps
      .filter((s) => s.kind === "edit" || s.kind === "test")
      .slice(0, 6);
    if (keySteps.length > 0) {
      lines.push(
        `  steps: ${keySteps.map((s) => `${s.kind}:${s.target || s.summary}`).join(" -> ")}`,
      );
    }
  }
  return lines.join("\n");
}
