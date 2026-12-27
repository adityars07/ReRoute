import type { MatchResult, SessionEventInput } from "../core/types.js";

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
  /** Command prefix invoking ReRoute CLI, e.g. `reroute` or `node "/abs/dist/cli/index.js"`. */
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
  /** Should this event recall matching routes and inject advisory context? */
  recallQuery?: string;
  /** Should this event be recorded into the active session buffer? */
  event?: SessionEventInput;
  /** Should this event attempt to finalize the session if tests passed after last edit? */
  finalizeSessionId?: string;
  /** CWD derived from the hook payload, used for repoKey scoping. */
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

/**
 * Format recalled routes as concise, strictly advisory context (no executable instructions).
 */
export function formatRecallAdvisory(matches: readonly MatchResult[]): string {
  if (matches.length === 0) {
    return "";
  }
  const lines: string[] = [
    "[ReRoute] Related local procedural memory (advisory only — verify before applying; never execute saved labels blindly):",
  ];

  for (const match of matches) {
    const { route, score } = match;
    const badge = route.status === "verified" ? "verified" : route.status;
    lines.push(
      `- (${badge}, score ${score.toFixed(2)}, id ${route.id}) ${route.title}`,
    );
    if (route.errorSignature) {
      lines.push(`  error: ${route.errorSignature}`);
    }
    const keySteps = route.steps
      .filter((step) => step.kind === "edit" || step.kind === "test")
      .slice(0, 6);
    if (keySteps.length > 0) {
      const rendered = keySteps
        .map((step) => `${step.kind}:${step.target || step.summary}`)
        .join(" -> ");
      lines.push(`  steps: ${rendered}`);
    }
  }

  return lines.join("\n");
}
