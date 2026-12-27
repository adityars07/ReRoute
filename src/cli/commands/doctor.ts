import { getAdapter, listAdapters } from "../../adapters/registry.js";
import { loadConfig } from "../../core/config.js";
import { ReRouteError } from "../../core/errors.js";
import { getConfigPath, getDataDir, getDbPath } from "../../core/paths.js";
import { checkFts5Support, openDatabase } from "../../core/storage/db.js";
import { getFlag, hasFlag, type ParsedArgs } from "../args.js";
import { printJson } from "../output.js";

export function runDoctorCommand(args: ParsedArgs): number {
  const cwd = process.cwd();
  const asJson = hasFlag(args, "json");
  const isGlobal = hasFlag(args, "global");
  const agentArg = getFlag(args, "agent");

  const nodeMajor = Number(process.versions.node.split(".")[0] ?? "0");
  const nodeMinor = Number(process.versions.node.split(".")[1] ?? "0");
  const nodeOk = nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 13);

  let dbOk = false;
  let ftsOk = false;
  let schemaVersion = 0;
  let dbError: string | null = null;
  let dbPath = getDbPath();

  try {
    const handle = openDatabase();
    dbPath = handle.dbPath;
    schemaVersion = handle.schemaVersion;
    dbOk = true;
    ftsOk = checkFts5Support(handle.db);
    handle.close();
  } catch (error) {
    dbError = error instanceof Error ? error.message : String(error);
  }

  const adapters = agentArg
    ? (() => {
        const found = getAdapter(agentArg);
        if (!found) {
          throw new ReRouteError("UNKNOWN_AGENT", `Unknown agent '${agentArg}'`);
        }
        return [found];
      })()
    : listAdapters();

  const adapterChecks = adapters.map((adapter) => adapter.doctor(cwd, isGlobal));
  const config = loadConfig();

  const report = {
    runtime: {
      nodeVersion: process.versions.node,
      nodeSupported: nodeOk,
      platform: process.platform,
    },
    storage: {
      dataDir: getDataDir(),
      configPath: getConfigPath(),
      dbPath,
      dbOk,
      fts5Ok: ftsOk,
      schemaVersion,
      error: dbError,
    },
    config: {
      minScore: config.minScore,
      autoSave: config.autoSave,
      embeddingsEnabled: config.embeddings.enabled,
    },
    adapters: adapterChecks,
  };

  if (asJson) {
    printJson(report);
    return dbOk && ftsOk && nodeOk ? 0 : 1;
  }

  process.stdout.write("ReRoute Doctor\n");
  process.stdout.write(`  Node.js: ${process.versions.node} ${nodeOk ? "[ok]" : "[need >=22.13]"}\n`);
  process.stdout.write(`  Platform: ${process.platform}\n`);
  process.stdout.write(`  Data dir: ${report.storage.dataDir}\n`);
  process.stdout.write(
    `  SQLite:   ${dbOk ? `[ok] schema v${schemaVersion}` : `[fail] ${dbError ?? "unknown"}`}\n`,
  );
  process.stdout.write(`  FTS5:     ${ftsOk ? "[ok]" : "[fail]"}\n`);
  process.stdout.write("\nAdapters:\n");
  for (const check of adapterChecks) {
    const status = check.hooksInstalled ? "[hooks ok]" : check.detected ? "[not initialized]" : "[not detected]";
    process.stdout.write(`  - ${check.displayName} (${check.adapter}): ${status}\n`);
    if (check.configPath) {
      process.stdout.write(`    config: ${check.configPath}\n`);
    }
    for (const issue of check.issues) {
      process.stdout.write(`    issue: ${issue}\n`);
    }
  }

  return dbOk && ftsOk && nodeOk ? 0 : 1;
}
