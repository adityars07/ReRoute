import { getAdapter } from "../../adapters/registry.js";
import { CaptureService } from "../../core/capture.js";
import { loadConfig } from "../../core/config.js";
import { debugLog, runNonBlocking } from "../../core/errors.js";
import { RouteMatcher } from "../../core/matching/matcher.js";
import { computeRepoKey } from "../../core/paths.js";
import { openDatabase } from "../../core/storage/db.js";
import { RouteRepository } from "../../core/storage/route-repo.js";
import { SessionRepository } from "../../core/storage/session-repo.js";
import type { ParsedArgs } from "../args.js";

async function readStdinWithTimeout(timeoutMs = 1500): Promise<string> {
  if (process.stdin.isTTY) {
    return "";
  }
  return await new Promise<string>((resolve) => {
    const chunks: Buffer[] = [];
    let settled = false;

    const finish = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(Buffer.concat(chunks).toString("utf8"));
    };

    const timer = setTimeout(finish, timeoutMs);
    process.stdin.on("data", (chunk: Buffer | string) => {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    });
    process.stdin.on("end", finish);
    process.stdin.on("error", finish);
  });
}

/**
 * Internal fast-path invoked by agent hooks: `reroute hook <agent> <event>`.
 * STRICT INVARIANT: Always exits 0 and never blocks the coding agent on any error.
 */
export async function runHookCommand(args: ParsedArgs): Promise<number> {
  const agentId = args.positionals[0];
  const eventName = args.positionals[1];

  await runNonBlocking("hook", undefined, async () => {
    if (!agentId || !eventName) {
      return;
    }
    const adapter = getAdapter(agentId);
    if (!adapter) {
      debugLog("hook", `Unknown adapter '${agentId}'`);
      return;
    }

    const rawInput = await readStdinWithTimeout();
    let payload: unknown = {};
    if (rawInput.trim()) {
      try {
        payload = JSON.parse(rawInput);
      } catch {
        debugLog("hook", "Invalid JSON on stdin; ignoring.");
        return;
      }
    }

    const action = adapter.parseHookEvent(eventName, payload, process.cwd());
    if (!action.recallQuery && !action.event && !action.finalizeSessionId) {
      return;
    }

    const config = loadConfig();
    const { db, close } = openDatabase();
    try {
      const routes = new RouteRepository(db);
      const sessions = new SessionRepository(db);
      const capture = new CaptureService(sessions, routes, config);

      if (action.event) {
        capture.recordEvent(action.event);
      }

      if (action.recallQuery) {
        const matcher = new RouteMatcher(routes, config);
        const matches = matcher.match({
          query: action.recallQuery,
          repoKey: computeRepoKey(action.cwd ?? process.cwd()),
          limit: config.maxRecallResults,
          minScore: config.minScore,
        });
        const formatted = adapter.formatRecallOutput(eventName, matches);
        if (formatted) {
          process.stdout.write(`${formatted}\n`);
        }
      }

      if (action.finalizeSessionId) {
        const result = capture.finalizeSession(action.finalizeSessionId);
        debugLog(
          "hook",
          `finalize(${action.finalizeSessionId}): saved=${result.saved} (${result.reason})`,
        );
      }
    } finally {
      close();
    }
  });

  // NEVER return a blocking exit code from a hook.
  return 0;
}
