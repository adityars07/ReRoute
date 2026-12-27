import { loadConfig } from "../../core/config.js";
import { ReRouteError } from "../../core/errors.js";
import { RouteMatcher } from "../../core/matching/matcher.js";
import { computeRepoKey } from "../../core/paths.js";
import { openDatabase } from "../../core/storage/db.js";
import { RouteRepository } from "../../core/storage/route-repo.js";
import { getNumberFlag, hasFlag, type ParsedArgs } from "../args.js";
import { printJson, printMatches } from "../output.js";

export function runSearchCommand(args: ParsedArgs): number {
  const query = args.positionals.join(" ").trim();
  if (!query) {
    throw new ReRouteError("MISSING_ARG", "Usage: reroute search <query>");
  }

  const config = loadConfig();
  const limit = getNumberFlag(args, "limit") ?? config.maxRecallResults;
  const minScore = getNumberFlag(args, "min-score") ?? config.minScore;
  const asJson = hasFlag(args, "json");
  const repoKey = hasFlag(args, "global") ? undefined : computeRepoKey(process.cwd());

  const { db, close } = openDatabase();
  try {
    const repo = new RouteRepository(db);
    const matcher = new RouteMatcher(repo, config);
    const matches = matcher.match({
      query,
      ...(repoKey ? { repoKey } : {}),
      limit,
      minScore,
    });
    if (asJson) {
      printJson(matches);
    } else {
      printMatches(matches);
    }
    return 0;
  } finally {
    close();
  }
}
