import { ReRouteError } from "../../core/errors.js";
import { computeRepoKey, normalizeRelativePath } from "../../core/paths.js";
import { openDatabase } from "../../core/storage/db.js";
import { RouteRepository } from "../../core/storage/route-repo.js";
import type { RouteStepInput } from "../../core/types.js";
import { getFlag, getFlags, hasFlag, type ParsedArgs } from "../args.js";
import { printJson, printRouteDetail } from "../output.js";

/**
 * Manually save a route. ALWAYS marked status = 'unverified'.
 */
export function runSaveCommand(args: ParsedArgs): number {
  const title = getFlag(args, "title") ?? args.positionals.join(" ").trim();
  if (!title) {
    throw new ReRouteError(
      "MISSING_ARG",
      'Usage: reroute save --title "<title>" [--problem "..."] [--error "..."] [--file path] [--step note]',
    );
  }

  const cwd = process.cwd();
  const problemSummary = getFlag(args, "problem") ?? title;
  const errorSignature = getFlag(args, "error") ?? "";
  const testCommandLabel = getFlag(args, "test") ?? "";
  const files = getFlags(args, "file");
  const notes = getFlags(args, "step");
  const asJson = hasFlag(args, "json");

  const steps: RouteStepInput[] = [];
  for (const file of files) {
    steps.push({
      kind: "edit",
      target: normalizeRelativePath(file, cwd),
      summary: `edited ${normalizeRelativePath(file, cwd)}`,
      exitStatus: null,
    });
  }
  for (const note of notes) {
    steps.push({
      kind: "note",
      target: "",
      summary: note,
      exitStatus: null,
    });
  }
  if (testCommandLabel) {
    steps.push({
      kind: "test",
      target: testCommandLabel,
      summary: `test label: ${testCommandLabel}`,
      exitStatus: null,
    });
  }

  const { db, close } = openDatabase();
  try {
    const repo = new RouteRepository(db);
    // Manual saves can never self-attest verification.
    const route = repo.create({
      title,
      problemSummary,
      errorSignature,
      repoKey: hasFlag(args, "global") ? "global" : computeRepoKey(cwd),
      status: "unverified",
      source: "manual",
      agent: "manual",
      testCommandLabel,
      steps,
    });
    if (asJson) {
      printJson(route);
    } else {
      process.stdout.write("Saved manual route as [unverified].\n");
      printRouteDetail(route);
    }
    return 0;
  } finally {
    close();
  }
}
