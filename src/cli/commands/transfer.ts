import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ReRouteError } from "../../core/errors.js";
import { computeRepoKey } from "../../core/paths.js";
import { openDatabase } from "../../core/storage/db.js";
import { RouteRepository } from "../../core/storage/route-repo.js";
import { buildExportBundle, importExportBundle } from "../../core/transfer.js";
import { getFlag, hasFlag, type ParsedArgs } from "../args.js";
import { printJson } from "../output.js";

export function runExportCommand(args: ParsedArgs): number {
  const outPath = getFlag(args, "out");
  const repoOnly = hasFlag(args, "repo");

  const { db, close } = openDatabase();
  try {
    const repo = new RouteRepository(db);
    const bundle = buildExportBundle(repo, repoOnly ? computeRepoKey(process.cwd()) : undefined);
    const json = `${JSON.stringify(bundle, null, 2)}\n`;

    if (outPath) {
      const resolved = path.resolve(outPath);
      writeFileSync(resolved, json, "utf8");
      process.stdout.write(`Exported ${bundle.routes.length} redacted route(s) to ${resolved}\n`);
    } else {
      process.stdout.write(json);
    }
    return 0;
  } finally {
    close();
  }
}

export function runImportCommand(args: ParsedArgs): number {
  const filePath = args.positionals[0] ?? getFlag(args, "file");
  if (!filePath) {
    throw new ReRouteError("MISSING_ARG", "Usage: reroute import <file.json> [--dry-run]");
  }
  const dryRun = hasFlag(args, "dry-run");
  const asJson = hasFlag(args, "json");

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path.resolve(filePath), "utf8"));
  } catch (error) {
    throw new ReRouteError(
      "INVALID_JSON",
      `Failed to read JSON file '${filePath}': ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  const { db, close } = openDatabase();
  try {
    const repo = new RouteRepository(db);
    const summary = importExportBundle(repo, parsed, dryRun);
    if (asJson) {
      printJson({ dryRun, ...summary });
    } else {
      process.stdout.write(
        `${dryRun ? "Dry run: would import" : "Imported"} ${summary.imported} route(s) ` +
          `(duplicates skipped: ${summary.skippedDuplicates}, invalid: ${summary.invalid}).\n`,
      );
    }
    return 0;
  } finally {
    close();
  }
}
