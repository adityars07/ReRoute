import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getDbPath } from "../paths.js";
import { runMigrations } from "./migrations.js";

export interface OpenDatabaseOptions {
  /** Use ":memory:" for tests or omit to use the default platform data directory. */
  dbPath?: string;
  env?: NodeJS.ProcessEnv;
}

/**
 * Open a SQLite database using Node's built-in node:sqlite with WAL mode,
 * foreign keys enabled, busy timeout, and versioned migrations applied.
 */
export function openDatabase(options: OpenDatabaseOptions = {}): {
  db: DatabaseSync;
  dbPath: string;
  schemaVersion: number;
  close: () => void;
} {
  const dbPath = options.dbPath ?? getDbPath(options.env);
  if (dbPath !== ":memory:") {
    mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  if (dbPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA synchronous = NORMAL;");
  }

  const schemaVersion = runMigrations(db);

  return {
    db,
    dbPath,
    schemaVersion,
    close: () => {
      db.close();
    },
  };
}

/**
 * Quick capability check used by `reroute doctor`.
 */
export function checkFts5Support(db: DatabaseSync): boolean {
  try {
    db.exec("CREATE TEMP TABLE IF NOT EXISTS _fts_check (id INTEGER);");
    db.exec("DROP TABLE IF EXISTS _fts_check;");
    const row = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'routes_fts'")
      .get() as { name: string } | undefined;
    return row?.name === "routes_fts";
  } catch {
    return false;
  }
}
