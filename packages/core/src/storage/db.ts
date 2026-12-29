import { mkdirSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { getDbPath } from "../paths.js";
import { runMigrations } from "./migrations.js";

export type SqliteDatabase = Database.Database;

export interface OpenDatabaseOptions {
  /** Use ":memory:" for tests or omit to resolve `.reroute/reroute.db`. */
  dbPath?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

export interface DatabaseHandle {
  db: SqliteDatabase;
  dbPath: string;
  schemaVersion: number;
  close: () => void;
}

export function openDatabase(options: OpenDatabaseOptions = {}): DatabaseHandle {
  const dbPath = options.dbPath ?? getDbPath(options.cwd, options.env);
  if (dbPath !== ":memory:") {
    mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  if (dbPath !== ":memory:") {
    db.pragma("journal_mode = WAL");
    db.pragma("synchronous = NORMAL");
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

export function checkFts5Support(db: SqliteDatabase): boolean {
  try {
    const row = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'routes_fts'")
      .get() as { name: string } | undefined;
    return row?.name === "routes_fts";
  } catch {
    return false;
  }
}
