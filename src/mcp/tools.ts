import { z } from "zod";
import type { ReRouteConfig, RouteStepInput } from "../core/types.js";
import { computeRepoKey, normalizeRelativePath } from "../core/paths.js";
import { RouteMatcher } from "../core/matching/matcher.js";
import { RouteRepository } from "../core/storage/route-repo.js";
import type { DatabaseSync } from "node:sqlite";

export interface McpToolDeps {
  db: DatabaseSync;
  config: ReRouteConfig;
}

export const recallRouteInputSchema = {
  query: z.string().min(1).max(2000).describe("Task description or error message to match against saved routes."),
  repo_path: z.string().optional().describe("Optional working directory for repo-local ranking boost."),
  limit: z.number().int().min(1).max(10).optional().describe("Maximum routes to return (default from config)."),
  min_score: z.number().min(0).max(1).optional().describe("Override minimum relevance threshold; weak matches return empty."),
  include_unverified: z.boolean().optional().describe("Include manually saved unverified routes (default true)."),
};

export const saveRouteInputSchema = {
  title: z.string().min(1).max(140).describe("Short summary of the bug or task solved."),
  problem_summary: z.string().min(1).max(600).describe("Concise problem statement (no file contents or secrets)."),
  error_signature: z.string().max(240).optional().describe("Short error line or signature."),
  repo_path: z.string().optional().describe("Optional working directory for repo scoping."),
  agent: z.string().max(64).optional().describe("Agent name saving the route."),
  test_command_label: z
    .string()
    .max(120)
    .optional()
    .describe("Redacted display label of the test command. Never executed by ReRoute."),
  steps: z
    .array(
      z.object({
        kind: z.enum(["read", "search", "edit", "test", "note"]),
        target: z.string().max(240).optional(),
        summary: z.string().max(280),
        exit_status: z.number().int().nullable().optional(),
      }),
    )
    .max(40)
    .optional()
    .describe("High-level steps taken (paths and summaries only — never file contents)."),
};

export const recordOutcomeInputSchema = {
  route_id: z.string().min(1).max(64).describe("ID of the route that was recalled."),
  result: z.enum(["success", "failure", "partial", "skipped"]).describe("Outcome after consulting the route."),
  session_id: z.string().max(128).optional().describe("Optional session identifier."),
  tool_calls_saved_estimate: z
    .number()
    .int()
    .min(0)
    .max(200)
    .optional()
    .describe("Optional estimate of tool calls avoided."),
};

export function handleRecallRoute(
  deps: McpToolDeps,
  args: {
    query: string;
    repo_path?: string | undefined;
    limit?: number | undefined;
    min_score?: number | undefined;
    include_unverified?: boolean | undefined;
  },
): { matches: Array<Record<string, unknown>>; count: number } {
  const routes = new RouteRepository(deps.db);
  const matcher = new RouteMatcher(routes, deps.config);
  const repoKey = args.repo_path ? computeRepoKey(args.repo_path) : undefined;

  const results = matcher.match({
    query: args.query,
    ...(repoKey ? { repoKey } : {}),
    ...(args.limit !== undefined ? { limit: args.limit } : {}),
    ...(args.min_score !== undefined ? { minScore: args.min_score } : {}),
    ...(args.include_unverified !== undefined
      ? { includeUnverified: args.include_unverified }
      : {}),
  });

  return {
    count: results.length,
    matches: results.map((match) => ({
      id: match.route.id,
      score: match.score,
      status: match.route.status,
      source: match.route.source,
      title: match.route.title,
      problem_summary: match.route.problemSummary,
      error_signature: match.route.errorSignature,
      test_command_label: match.route.testCommandLabel,
      advisory_only: true,
      confidence: match.route.confidence,
      use_count: match.route.useCount,
      success_count: match.route.successCount,
      failure_count: match.route.failureCount,
      steps: match.route.steps.map((step) => ({
        seq: step.seq,
        kind: step.kind,
        target: step.target,
        summary: step.summary,
        exit_status: step.exitStatus,
      })),
    })),
  };
}

export function handleSaveRoute(
  deps: McpToolDeps,
  args: {
    title: string;
    problem_summary: string;
    error_signature?: string | undefined;
    repo_path?: string | undefined;
    agent?: string | undefined;
    test_command_label?: string | undefined;
    steps?:
      | Array<{
          kind: "read" | "search" | "edit" | "test" | "note";
          target?: string | undefined;
          summary: string;
          exit_status?: number | null | undefined;
        }>
      | undefined;
  },
): Record<string, unknown> {
  const routes = new RouteRepository(deps.db);
  const steps: RouteStepInput[] = (args.steps ?? []).map((step) => ({
    kind: step.kind,
    target: step.target ? normalizeRelativePath(step.target, args.repo_path) : "",
    summary: step.summary,
    exitStatus: step.exit_status ?? null,
  }));

  // MCP saves cannot prove a real test passed after the last edit, so ALWAYS mark unverified.
  const created = routes.create({
    title: args.title,
    problemSummary: args.problem_summary,
    ...(args.error_signature ? { errorSignature: args.error_signature } : {}),
    repoKey: args.repo_path ? computeRepoKey(args.repo_path) : "global",
    status: "unverified",
    source: "manual",
    agent: args.agent ?? "mcp",
    ...(args.test_command_label ? { testCommandLabel: args.test_command_label } : {}),
    steps,
  });

  return {
    id: created.id,
    status: created.status,
    source: created.source,
    title: created.title,
    note: "Saved as unverified. Automatic verified routes are created only after real tests pass following the last file edit.",
  };
}

export function handleRecordOutcome(
  deps: McpToolDeps,
  args: {
    route_id: string;
    result: "success" | "failure" | "partial" | "skipped";
    session_id?: string | undefined;
    tool_calls_saved_estimate?: number | undefined;
  },
): { ok: boolean; outcome?: Record<string, unknown>; route_status?: string; error?: string } {
  const routes = new RouteRepository(deps.db);
  const outcome = routes.recordOutcome(
    args.route_id,
    args.result,
    args.session_id ?? null,
    args.tool_calls_saved_estimate ?? 0,
  );
  if (!outcome) {
    return { ok: false, error: `Route '${args.route_id}' not found.` };
  }
  const updated = routes.getById(args.route_id);
  return {
    ok: true,
    outcome: {
      id: outcome.id,
      route_id: outcome.routeId,
      result: outcome.result,
      tool_calls_saved_estimate: outcome.toolCallsSavedEstimate,
      created_at: outcome.createdAt,
    },
    ...(updated ? { route_status: updated.status } : {}),
  };
}
