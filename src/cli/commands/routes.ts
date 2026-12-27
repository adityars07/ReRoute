import { ReRouteError } from "../../core/errors.js";
import { computeRepoKey } from "../../core/paths.js";
import { openDatabase } from "../../core/storage/db.js";
import { RouteRepository } from "../../core/storage/route-repo.js";
import type { RouteStatus } from "../../core/types.js";
import { getFlag, getNumberFlag, hasFlag, type ParsedArgs } from "../args.js";
import { printJson, printRouteDetail, printRouteList } from "../output.js";

const VALID_STATUSES = new Set<RouteStatus>(["verified", "unverified", "stale"]);

export function runListCommand(args: ParsedArgs): number {
  const statusRaw = getFlag(args, "status");
  if (statusRaw && !VALID_STATUSES.has(statusRaw as RouteStatus)) {
    throw new ReRouteError("INVALID_STATUS", "Status must be verified, unverified, or stale.");
  }
  const repoOnly = hasFlag(args, "repo");
  const limit = getNumberFlag(args, "limit") ?? 50;
  const asJson = hasFlag(args, "json");

  const { db, close } = openDatabase();
  try {
    const repo = new RouteRepository(db);
    const routes = repo.list({
      ...(statusRaw ? { status: statusRaw as RouteStatus } : {}),
      ...(repoOnly ? { repoKey: computeRepoKey(process.cwd()) } : {}),
      limit,
    });
    if (asJson) {
      printJson(routes);
    } else {
      printRouteList(routes);
    }
    return 0;
  } finally {
    close();
  }
}

export function runShowCommand(args: ParsedArgs): number {
  const id = args.positionals[0];
  if (!id) {
    throw new ReRouteError("MISSING_ARG", "Usage: reroute show <id>");
  }
  const asJson = hasFlag(args, "json");

  const { db, close } = openDatabase();
  try {
    const repo = new RouteRepository(db);
    const route = repo.getByPrefix(id);
    if (!route) {
      throw new ReRouteError("NOT_FOUND", `Route '${id}' not found.`);
    }
    if (asJson) {
      printJson(route);
    } else {
      printRouteDetail(route);
    }
    return 0;
  } finally {
    close();
  }
}

export function runForgetCommand(args: ParsedArgs): number {
  const all = hasFlag(args, "all");
  const yes = hasFlag(args, "yes");
  const id = args.positionals[0];

  if (!all && !id) {
    throw new ReRouteError("MISSING_ARG", "Usage: reroute forget <id> | --all --yes");
  }

  const { db, close } = openDatabase();
  try {
    const repo = new RouteRepository(db);
    if (all) {
      if (!yes) {
        throw new ReRouteError(
          "CONFIRM_REQUIRED",
          "Refusing to delete all routes without --yes.",
        );
      }
      const deleted = repo.deleteAll();
      process.stdout.write(`Deleted ${deleted} route(s).\n`);
      return 0;
    }

    if (!id) {
      return 1;
    }
    const route = repo.getByPrefix(id);
    if (!route) {
      throw new ReRouteError("NOT_FOUND", `Route '${id}' not found.`);
    }
    repo.delete(route.id);
    process.stdout.write(`Deleted route ${route.id} (${route.title}).\n`);
    return 0;
  } finally {
    close();
  }
}

export function runStatsCommand(args: ParsedArgs): number {
  const repoOnly = hasFlag(args, "repo");
  const asJson = hasFlag(args, "json");

  const { db, close } = openDatabase();
  try {
    const repo = new RouteRepository(db);
    const stats = repo.getStats(repoOnly ? computeRepoKey(process.cwd()) : undefined);
    if (asJson) {
      printJson(stats);
      return 0;
    }
    process.stdout.write("ReRoute Stats\n");
    process.stdout.write(
      `  Routes:   ${stats.totalRoutes} (verified: ${stats.verifiedRoutes}, unverified: ${stats.unverifiedRoutes}, stale: ${stats.staleRoutes})\n`,
    );
    process.stdout.write(
      `  Outcomes: uses=${stats.totalUses}, success=${stats.totalSuccesses}, failure=${stats.totalFailures}\n`,
    );
    process.stdout.write(`  Est. tool calls saved: ${stats.estimatedToolCallsSaved}\n`);
    process.stdout.write(`  Active sessions: ${stats.activeSessions}\n`);
    const agents = Object.entries(stats.byAgent);
    if (agents.length > 0) {
      process.stdout.write(
        `  By agent: ${agents.map(([k, v]) => `${k}=${v}`).join(", ")}\n`,
      );
    }
    return 0;
  } finally {
    close();
  }
}
