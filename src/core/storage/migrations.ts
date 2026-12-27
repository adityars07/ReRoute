import type { DatabaseSync } from "node:sqlite";

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: "initial_schema",
    sql: `
      CREATE TABLE IF NOT EXISTS routes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        problem_summary TEXT NOT NULL,
        error_signature TEXT NOT NULL DEFAULT '',
        repo_key TEXT NOT NULL DEFAULT 'global',
        status TEXT NOT NULL CHECK (status IN ('verified', 'unverified', 'stale')),
        source TEXT NOT NULL CHECK (source IN ('auto', 'manual', 'import')),
        agent TEXT NOT NULL DEFAULT 'manual',
        test_command_label TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_used_at TEXT,
        use_count INTEGER NOT NULL DEFAULT 0,
        success_count INTEGER NOT NULL DEFAULT 0,
        failure_count INTEGER NOT NULL DEFAULT 0,
        confidence REAL NOT NULL DEFAULT 0.5,
        embedding BLOB
      );

      CREATE INDEX IF NOT EXISTS idx_routes_repo_key ON routes (repo_key);
      CREATE INDEX IF NOT EXISTS idx_routes_status ON routes (status);
      CREATE INDEX IF NOT EXISTS idx_routes_updated_at ON routes (updated_at DESC);

      CREATE TABLE IF NOT EXISTS route_steps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        route_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('read', 'search', 'edit', 'test', 'note')),
        target TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        exit_status INTEGER,
        FOREIGN KEY (route_id) REFERENCES routes (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_route_steps_route_seq ON route_steps (route_id, seq);

      CREATE TABLE IF NOT EXISTS sessions (
        session_id TEXT PRIMARY KEY,
        agent TEXT NOT NULL,
        repo_key TEXT NOT NULL DEFAULT 'global',
        prompt_summary TEXT NOT NULL DEFAULT '',
        last_edit_seq INTEGER NOT NULL DEFAULT 0,
        last_pass_seq INTEGER NOT NULL DEFAULT 0,
        last_fail_seq INTEGER NOT NULL DEFAULT 0,
        last_test_label TEXT NOT NULL DEFAULT '',
        finalized_at TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_updated_at ON sessions (updated_at);

      CREATE TABLE IF NOT EXISTS session_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('prompt', 'read', 'search', 'edit', 'test', 'note')),
        target TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        is_test_run INTEGER NOT NULL DEFAULT 0,
        test_passed INTEGER,
        exit_status INTEGER,
        ts TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions (session_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_session_events_session_seq ON session_events (session_id, seq);

      CREATE TABLE IF NOT EXISTS outcomes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        route_id TEXT NOT NULL,
        session_id TEXT,
        result TEXT NOT NULL CHECK (result IN ('success', 'failure', 'partial', 'skipped')),
        tool_calls_saved_estimate INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (route_id) REFERENCES routes (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_outcomes_route_id ON outcomes (route_id);

      CREATE VIRTUAL TABLE IF NOT EXISTS routes_fts USING fts5(
        route_id UNINDEXED,
        title,
        problem_summary,
        error_signature,
        step_text,
        tokenize = 'porter unicode61'
      );
    `,
  },
];

export function runMigrations(db: DatabaseSync): number {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const row = db.prepare("SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations").get() as
    | { version: number }
    | undefined;
  let currentVersion = row?.version ?? 0;

  for (const migration of MIGRATIONS) {
    if (migration.version <= currentVersion) {
      continue;
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(migration.sql);
      db.prepare(
        "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
      ).run(migration.version, migration.name, new Date().toISOString());
      db.exec("COMMIT");
      currentVersion = migration.version;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  return currentVersion;
}
