import type { DatabaseSync } from "node:sqlite";
import type { SessionEventKind, SessionEventRecord, SessionRecord } from "../types.js";

interface RawSessionRow {
  session_id: string;
  agent: string;
  repo_key: string;
  prompt_summary: string;
  last_edit_seq: number;
  last_pass_seq: number;
  last_fail_seq: number;
  last_test_label: string;
  finalized_at: string | null;
  updated_at: string;
}

interface RawSessionEventRow {
  id: number;
  session_id: string;
  seq: number;
  kind: SessionEventKind;
  target: string;
  summary: string;
  is_test_run: number;
  test_passed: number | null;
  exit_status: number | null;
  ts: string;
}

function mapSession(row: RawSessionRow): SessionRecord {
  return {
    sessionId: row.session_id,
    agent: row.agent,
    repoKey: row.repo_key,
    promptSummary: row.prompt_summary,
    lastEditSeq: row.last_edit_seq,
    lastPassSeq: row.last_pass_seq,
    lastFailSeq: row.last_fail_seq,
    lastTestLabel: row.last_test_label,
    finalizedAt: row.finalized_at,
    updatedAt: row.updated_at,
  };
}

function mapEvent(row: RawSessionEventRow): SessionEventRecord {
  return {
    id: row.id,
    sessionId: row.session_id,
    seq: row.seq,
    kind: row.kind,
    target: row.target,
    summary: row.summary,
    isTestRun: row.is_test_run === 1,
    testPassed: row.test_passed === null ? null : row.test_passed === 1,
    exitStatus: row.exit_status,
    ts: row.ts,
  };
}

export interface AppendEventInput {
  sessionId: string;
  agent: string;
  repoKey: string;
  kind: SessionEventKind;
  target: string;
  summary: string;
  isTestRun: boolean;
  testPassed: boolean | null;
  exitStatus: number | null;
  maxEvents: number;
}

export class SessionRepository {
  public constructor(private readonly db: DatabaseSync) {}

  public getSession(sessionId: string): SessionRecord | null {
    const row = this.db
      .prepare(
        `SELECT session_id, agent, repo_key, prompt_summary,
                last_edit_seq, last_pass_seq, last_fail_seq, last_test_label,
                finalized_at, updated_at
         FROM sessions WHERE session_id = ?`,
      )
      .get(sessionId) as RawSessionRow | undefined;

    return row ? mapSession(row) : null;
  }

  public getEvents(sessionId: string): SessionEventRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, session_id, seq, kind, target, summary, is_test_run, test_passed, exit_status, ts
         FROM session_events WHERE session_id = ? ORDER BY seq ASC`,
      )
      .all(sessionId) as unknown as RawSessionEventRow[];

    return rows.map(mapEvent);
  }

  public appendEvent(input: AppendEventInput): SessionEventRecord {
    const now = new Date().toISOString();

    this.db.exec("BEGIN IMMEDIATE");
    try {
      const existing = this.getSession(input.sessionId);
      if (!existing) {
        this.db
          .prepare(
            `INSERT INTO sessions (
              session_id, agent, repo_key, prompt_summary,
              last_edit_seq, last_pass_seq, last_fail_seq, last_test_label,
              finalized_at, updated_at
            ) VALUES (?, ?, ?, ?, 0, 0, 0, '', NULL, ?)`,
          )
          .run(
            input.sessionId,
            input.agent,
            input.repoKey,
            input.kind === "prompt" ? input.summary : "",
            now,
          );
      }

      const maxSeqRow = this.db
        .prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM session_events WHERE session_id = ?")
        .get(input.sessionId) as { seq: number };
      const nextSeq = maxSeqRow.seq + 1;

      const insertRes = this.db
        .prepare(
          `INSERT INTO session_events (
            session_id, seq, kind, target, summary, is_test_run, test_passed, exit_status, ts
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.sessionId,
          nextSeq,
          input.kind,
          input.target,
          input.summary,
          input.isTestRun ? 1 : 0,
          input.testPassed === null ? null : input.testPassed ? 1 : 0,
          input.exitStatus,
          now,
        );

      let promptSummary = existing?.promptSummary ?? "";
      let lastEditSeq = existing?.lastEditSeq ?? 0;
      let lastPassSeq = existing?.lastPassSeq ?? 0;
      let lastFailSeq = existing?.lastFailSeq ?? 0;
      let lastTestLabel = existing?.lastTestLabel ?? "";
      let finalizedAt = existing?.finalizedAt ?? null;

      if (input.kind === "prompt") {
        // New user prompt starts a fresh turn if prior turn was finalized or prompt was empty.
        if (input.summary) {
          promptSummary = input.summary;
        }
        finalizedAt = null;
      } else if (input.kind === "edit") {
        lastEditSeq = nextSeq;
        finalizedAt = null;
      } else if (input.isTestRun && input.testPassed === true) {
        lastPassSeq = nextSeq;
        lastTestLabel = input.target;
        finalizedAt = null;
      } else if (input.isTestRun && input.testPassed === false) {
        lastFailSeq = nextSeq;
      }

      this.db
        .prepare(
          `UPDATE sessions
           SET agent = ?,
               repo_key = ?,
               prompt_summary = ?,
               last_edit_seq = ?,
               last_pass_seq = ?,
               last_fail_seq = ?,
               last_test_label = ?,
               finalized_at = ?,
               updated_at = ?
           WHERE session_id = ?`,
        )
        .run(
          input.agent,
          input.repoKey,
          promptSummary,
          lastEditSeq,
          lastPassSeq,
          lastFailSeq,
          lastTestLabel,
          finalizedAt,
          now,
          input.sessionId,
        );

      // Cap ephemeral events per session to avoid unbounded growth
      const countRow = this.db
        .prepare("SELECT COUNT(*) AS count FROM session_events WHERE session_id = ?")
        .get(input.sessionId) as { count: number };
      if (countRow.count > input.maxEvents) {
        const toDelete = countRow.count - input.maxEvents;
        this.db
          .prepare(
            `DELETE FROM session_events
             WHERE id IN (
               SELECT id FROM session_events
               WHERE session_id = ?
               ORDER BY seq ASC
               LIMIT ?
             )`,
          )
          .run(input.sessionId, toDelete);
      }

      this.db.exec("COMMIT");

      const row = this.db
        .prepare(
          `SELECT id, session_id, seq, kind, target, summary, is_test_run, test_passed, exit_status, ts
           FROM session_events WHERE id = ?`,
        )
        .get(Number(insertRes.lastInsertRowid)) as unknown as RawSessionEventRow;

      return mapEvent(row);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  public markFinalizedAndClear(sessionId: string): void {
    const now = new Date().toISOString();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("DELETE FROM session_events WHERE session_id = ?").run(sessionId);
      this.db
        .prepare(
          `UPDATE sessions
           SET last_edit_seq = 0,
               last_pass_seq = 0,
               last_fail_seq = 0,
               last_test_label = '',
               finalized_at = ?,
               updated_at = ?
           WHERE session_id = ?`,
        )
        .run(now, now, sessionId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  public pruneExpired(ttlHours: number): number {
    const cutoff = new Date(Date.now() - ttlHours * 3600 * 1000).toISOString();
    const result = this.db
      .prepare("DELETE FROM sessions WHERE updated_at < ?")
      .run(cutoff);
    return Number(result.changes);
  }
}
