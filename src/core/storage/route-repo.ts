import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { sanitizeText } from "../redaction.js";
import type {
  CreateRouteInput,
  OutcomeRecord,
  OutcomeResult,
  ReRouteStats,
  RouteRecord,
  RouteSource,
  RouteStatus,
  RouteStep,
  RouteStepInput,
  RouteWithSteps,
  StepKind,
} from "../types.js";

interface RawRouteRow {
  id: string;
  title: string;
  problem_summary: string;
  error_signature: string;
  repo_key: string;
  status: RouteStatus;
  source: RouteSource;
  agent: string;
  test_command_label: string;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
  use_count: number;
  success_count: number;
  failure_count: number;
  confidence: number;
}

interface RawStepRow {
  id: number;
  route_id: string;
  seq: number;
  kind: StepKind;
  target: string;
  summary: string;
  exit_status: number | null;
}

interface RawOutcomeRow {
  id: number;
  route_id: string;
  session_id: string | null;
  result: OutcomeResult;
  tool_calls_saved_estimate: number;
  created_at: string;
}

function mapRoute(row: RawRouteRow): RouteRecord {
  return {
    id: row.id,
    title: row.title,
    problemSummary: row.problem_summary,
    errorSignature: row.error_signature,
    repoKey: row.repo_key,
    status: row.status,
    source: row.source,
    agent: row.agent,
    testCommandLabel: row.test_command_label,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastUsedAt: row.last_used_at,
    useCount: row.use_count,
    successCount: row.success_count,
    failureCount: row.failure_count,
    confidence: row.confidence,
  };
}

function mapStep(row: RawStepRow): RouteStep {
  return {
    id: row.id,
    routeId: row.route_id,
    seq: row.seq,
    kind: row.kind,
    target: row.target,
    summary: row.summary,
    exitStatus: row.exit_status,
  };
}

function buildStepFtsText(steps: readonly RouteStepInput[]): string {
  return steps
    .map((step) => `${step.kind} ${step.target} ${step.summary}`.trim())
    .filter(Boolean)
    .join(" ");
}

function computeConfidence(
  status: RouteStatus,
  successCount: number,
  failureCount: number,
): number {
  const base = status === "verified" ? 0.72 : status === "unverified" ? 0.45 : 0.25;
  const total = successCount + failureCount;
  if (total === 0) {
    return base;
  }
  // Laplace-smoothed outcome blend
  const empirical = (successCount + 1) / (total + 2);
  return Number(Math.max(0.05, Math.min(0.99, base * 0.4 + empirical * 0.6)).toFixed(4));
}

export interface ListRoutesFilter {
  status?: RouteStatus;
  repoKey?: string;
  limit?: number;
}

export class RouteRepository {
  public constructor(private readonly db: DatabaseSync) {}

  public create(input: CreateRouteInput): RouteWithSteps {
    const now = new Date().toISOString();
    const id = input.id?.trim() || `rt_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const title = sanitizeText(input.title, 140) || "Untitled route";
    const problemSummary = sanitizeText(input.problemSummary, 600);
    const errorSignature = sanitizeText(input.errorSignature ?? "", 240);
    const repoKey = sanitizeText(input.repoKey ?? "global", 64) || "global";
    const agent = sanitizeText(input.agent ?? "manual", 64) || "manual";
    const testCommandLabel = sanitizeText(input.testCommandLabel ?? "", 120);
    const confidence = computeConfidence(input.status, 0, 0);

    const sanitizedSteps: RouteStepInput[] = input.steps.map((step) => ({
      kind: step.kind,
      target: sanitizeText(step.target, 240),
      summary: sanitizeText(step.summary, 280),
      exitStatus: step.exitStatus ?? null,
    }));

    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          `INSERT INTO routes (
            id, title, problem_summary, error_signature, repo_key,
            status, source, agent, test_command_label,
            created_at, updated_at, last_used_at,
            use_count, success_count, failure_count, confidence
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, 0, 0, ?)`,
        )
        .run(
          id,
          title,
          problemSummary,
          errorSignature,
          repoKey,
          input.status,
          input.source,
          agent,
          testCommandLabel,
          now,
          now,
          confidence,
        );

      const insertStep = this.db.prepare(
        `INSERT INTO route_steps (route_id, seq, kind, target, summary, exit_status)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      sanitizedSteps.forEach((step, idx) => {
        insertStep.run(id, idx + 1, step.kind, step.target, step.summary, step.exitStatus ?? null);
      });

      this.db
        .prepare(
          `INSERT INTO routes_fts (route_id, title, problem_summary, error_signature, step_text)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(id, title, problemSummary, errorSignature, buildStepFtsText(sanitizedSteps));

      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }

    const created = this.getById(id);
    if (!created) {
      throw new Error(`Failed to reload created route ${id}`);
    }
    return created;
  }

  public getById(id: string): RouteWithSteps | null {
    const row = this.db
      .prepare(
        `SELECT id, title, problem_summary, error_signature, repo_key, status, source, agent,
                test_command_label, created_at, updated_at, last_used_at,
                use_count, success_count, failure_count, confidence
         FROM routes WHERE id = ?`,
      )
      .get(id) as RawRouteRow | undefined;

    if (!row) {
      return null;
    }

    const steps = this.getSteps(id);
    return { ...mapRoute(row), steps };
  }

  public getByPrefix(idOrPrefix: string): RouteWithSteps | null {
    const exact = this.getById(idOrPrefix);
    if (exact) {
      return exact;
    }
    const rows = this.db
      .prepare(
        `SELECT id FROM routes WHERE id LIKE ? ORDER BY updated_at DESC LIMIT 2`,
      )
      .all(`${idOrPrefix}%`) as Array<{ id: string }>;
    if (rows.length !== 1 || !rows[0]) {
      return null;
    }
    return this.getById(rows[0].id);
  }

  public getSteps(routeId: string): RouteStep[] {
    const rows = this.db
      .prepare(
        `SELECT id, route_id, seq, kind, target, summary, exit_status
         FROM route_steps WHERE route_id = ? ORDER BY seq ASC`,
      )
      .all(routeId) as unknown as RawStepRow[];
    return rows.map(mapStep);
  }

  public list(filter: ListRoutesFilter = {}): RouteRecord[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filter.status) {
      clauses.push("status = ?");
      params.push(filter.status);
    }
    if (filter.repoKey) {
      clauses.push("repo_key = ?");
      params.push(filter.repoKey);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = Math.max(1, Math.min(500, filter.limit ?? 50));
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT id, title, problem_summary, error_signature, repo_key, status, source, agent,
                test_command_label, created_at, updated_at, last_used_at,
                use_count, success_count, failure_count, confidence
         FROM routes ${where}
         ORDER BY updated_at DESC
         LIMIT ?`,
      )
      .all(...params) as unknown as RawRouteRow[];

    return rows.map(mapRoute);
  }

  public listAllWithSteps(repoKey?: string): RouteWithSteps[] {
    const routes = repoKey ? this.list({ repoKey, limit: 500 }) : this.list({ limit: 500 });
    return routes.map((route) => ({ ...route, steps: this.getSteps(route.id) }));
  }

  public searchFts(ftsQuery: string, limit = 25): Array<{ routeId: string; bm25: number }> {
    if (!ftsQuery.trim()) {
      return [];
    }
    const rows = this.db
      .prepare(
        `SELECT route_id, bm25(routes_fts, 0.0, 5.0, 2.5, 4.0, 1.5) AS rank
         FROM routes_fts
         WHERE routes_fts MATCH ?
         ORDER BY rank ASC
         LIMIT ?`,
      )
      .all(ftsQuery, Math.max(1, Math.min(100, limit))) as Array<{
      route_id: string;
      rank: number;
    }>;

    return rows.map((row) => ({ routeId: row.route_id, bm25: row.rank }));
  }

  public recordOutcome(
    routeId: string,
    result: OutcomeResult,
    sessionId?: string | null,
    toolCallsSavedEstimate = 0,
  ): OutcomeRecord | null {
    const existing = this.getById(routeId);
    if (!existing) {
      return null;
    }

    const now = new Date().toISOString();
    const useInc = result === "skipped" ? 0 : 1;
    const successInc = result === "success" ? 1 : 0;
    const failInc = result === "failure" ? 1 : 0;
    const saved = Math.max(0, Math.round(toolCallsSavedEstimate));

    const newSuccess = existing.successCount + successInc;
    const newFailure = existing.failureCount + failInc;
    const newStatus: RouteStatus =
      newFailure >= 3 && newFailure > newSuccess ? "stale" : existing.status;
    const newConfidence = computeConfidence(newStatus, newSuccess, newFailure);

    this.db.exec("BEGIN IMMEDIATE");
    try {
      const insertResult = this.db
        .prepare(
          `INSERT INTO outcomes (route_id, session_id, result, tool_calls_saved_estimate, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(routeId, sessionId ?? null, result, saved, now);

      this.db
        .prepare(
          `UPDATE routes
           SET use_count = use_count + ?,
               success_count = ?,
               failure_count = ?,
               status = ?,
               confidence = ?,
               last_used_at = ?,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(useInc, newSuccess, newFailure, newStatus, newConfidence, now, now, routeId);

      this.db.exec("COMMIT");

      const row = this.db
        .prepare(
          `SELECT id, route_id, session_id, result, tool_calls_saved_estimate, created_at
           FROM outcomes WHERE id = ?`,
        )
        .get(Number(insertResult.lastInsertRowid)) as RawOutcomeRow | undefined;

      if (!row) {
        return null;
      }
      return {
        id: row.id,
        routeId: row.route_id,
        sessionId: row.session_id,
        result: row.result,
        toolCallsSavedEstimate: row.tool_calls_saved_estimate,
        createdAt: row.created_at,
      };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  public delete(id: string): boolean {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("DELETE FROM routes_fts WHERE route_id = ?").run(id);
      const result = this.db.prepare("DELETE FROM routes WHERE id = ?").run(id);
      this.db.exec("COMMIT");
      return Number(result.changes) > 0;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  public deleteAll(): number {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("DELETE FROM routes_fts").run();
      const result = this.db.prepare("DELETE FROM routes").run();
      this.db.exec("COMMIT");
      return Number(result.changes);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  public updateEmbedding(routeId: string, embedding: Uint8Array | null): void {
    this.db
      .prepare("UPDATE routes SET embedding = ? WHERE id = ?")
      .run(embedding, routeId);
  }

  public getEmbedding(routeId: string): Uint8Array | null {
    const row = this.db
      .prepare("SELECT embedding FROM routes WHERE id = ?")
      .get(routeId) as { embedding: Uint8Array | null } | undefined;
    return row?.embedding ?? null;
  }

  public listEmbeddings(): Array<{ routeId: string; embedding: Uint8Array }> {
    const rows = this.db
      .prepare("SELECT id, embedding FROM routes WHERE embedding IS NOT NULL")
      .all() as Array<{ id: string; embedding: Uint8Array }>;
    return rows.map((row) => ({ routeId: row.id, embedding: row.embedding }));
  }

  public getStats(repoKey?: string): ReRouteStats {
    const where = repoKey ? "WHERE repo_key = ?" : "";
    const params = repoKey ? [repoKey] : [];

    const summary = this.db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           COALESCE(SUM(CASE WHEN status = 'verified' THEN 1 ELSE 0 END), 0) AS verified,
           COALESCE(SUM(CASE WHEN status = 'unverified' THEN 1 ELSE 0 END), 0) AS unverified,
           COALESCE(SUM(CASE WHEN status = 'stale' THEN 1 ELSE 0 END), 0) AS stale,
           COALESCE(SUM(use_count), 0) AS uses,
           COALESCE(SUM(success_count), 0) AS successes,
           COALESCE(SUM(failure_count), 0) AS failures
         FROM routes ${where}`,
      )
      .get(...params) as {
      total: number;
      verified: number;
      unverified: number;
      stale: number;
      uses: number;
      successes: number;
      failures: number;
    };

    const savedRow = repoKey
      ? (this.db
          .prepare(
            `SELECT COALESCE(SUM(o.tool_calls_saved_estimate), 0) AS saved
             FROM outcomes o
             INNER JOIN routes r ON r.id = o.route_id
             WHERE r.repo_key = ?`,
          )
          .get(repoKey) as { saved: number })
      : (this.db
          .prepare(
            "SELECT COALESCE(SUM(tool_calls_saved_estimate), 0) AS saved FROM outcomes",
          )
          .get() as { saved: number });

    const sessionRow = this.db
      .prepare("SELECT COUNT(*) AS count FROM sessions WHERE finalized_at IS NULL")
      .get() as { count: number };

    const agentRows = this.db
      .prepare(`SELECT agent, COUNT(*) AS count FROM routes ${where} GROUP BY agent`)
      .all(...params) as Array<{ agent: string; count: number }>;

    const byAgent: Record<string, number> = {};
    for (const row of agentRows) {
      byAgent[row.agent] = row.count;
    }

    return {
      totalRoutes: summary.total,
      verifiedRoutes: summary.verified,
      unverifiedRoutes: summary.unverified,
      staleRoutes: summary.stale,
      totalUses: summary.uses,
      totalSuccesses: summary.successes,
      totalFailures: summary.failures,
      estimatedToolCallsSaved: savedRow.saved,
      activeSessions: sessionRow.count,
      byAgent,
    };
  }
}
