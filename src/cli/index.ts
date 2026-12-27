#!/usr/bin/env node
import { ReRouteError } from "../core/errors.js";
import { hasFlag, parseArgs } from "./args.js";
import { runDoctorCommand } from "./commands/doctor.js";
import { runHookCommand } from "./commands/hook.js";
import { runInitCommand } from "./commands/init.js";
import {
  runForgetCommand,
  runListCommand,
  runShowCommand,
  runStatsCommand,
} from "./commands/routes.js";
import { runWrapCommand } from "./commands/run.js";
import { runSaveCommand } from "./commands/save.js";
import { runSearchCommand } from "./commands/search.js";
import { runExportCommand, runImportCommand } from "./commands/transfer.js";

const VERSION = "0.1.0";

const HELP_TEXT = `ReRoute v${VERSION} — Local procedural memory for coding agents.
"Your agent shouldn't solve the same bug twice."

Usage:
  reroute <command> [options]

Commands:
  init       Configure agent hooks safely (--agent <name|all>, --global, --dry-run)
  doctor     Check Node, SQLite/FTS5, storage, and adapter health (--json)
  list       List saved routes (--status verified|unverified|stale, --repo, --limit N)
  show       Show details and steps for a route (<id>, --json)
  search     Search routes with minimum confidence cutoff (<query>, --min-score X)
  save       Save a manual route (always marked unverified) (--title, --problem, --file, --step)
  forget     Delete a route (<id> | --all --yes)
  export     Export redacted routes to JSON (--out file.json, --repo)
  import     Import routes from a ReRoute JSON bundle (<file.json>, --dry-run)
  stats      Show usage and outcome statistics (--repo, --json)
  run        Wrap a command and record real test outcomes (run -- <command...>)
  mcp        Start local stdio MCP server (recall_route, save_route, record_outcome)
  ui         Start local-only web dashboard on 127.0.0.1 (--port 4141)
  hook       Internal non-blocking hook entrypoint (hook <agent> <event>)

Options:
  -h, --help     Show this help message
  -v, --version  Show version number
  --json         Emit structured JSON output where supported
`;

async function main(): Promise<number> {
  const parsed = parseArgs(process.argv.slice(2));
  const command = parsed.positionals[0];
  const restArgs = {
    ...parsed,
    positionals: parsed.positionals.slice(1),
  };

  if (hasFlag(parsed, "version") && !command) {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }

  if (!command || command === "help" || (hasFlag(parsed, "help") && command !== "run")) {
    process.stdout.write(HELP_TEXT);
    return 0;
  }

  switch (command) {
    case "init":
      return runInitCommand(restArgs);
    case "doctor":
      return runDoctorCommand(restArgs);
    case "list":
      return runListCommand(restArgs);
    case "show":
      return runShowCommand(restArgs);
    case "search":
      return runSearchCommand(restArgs);
    case "save":
      return runSaveCommand(restArgs);
    case "forget":
      return runForgetCommand(restArgs);
    case "export":
      return runExportCommand(restArgs);
    case "import":
      return runImportCommand(restArgs);
    case "stats":
      return runStatsCommand(restArgs);
    case "run":
      return await runWrapCommand(restArgs);
    case "mcp": {
      const { runMcpCommand } = await import("./commands/mcp.js");
      return await runMcpCommand();
    }
    case "ui": {
      const { runUiCommand } = await import("./commands/ui.js");
      return await runUiCommand(restArgs);
    }
    case "hook":
      return await runHookCommand(restArgs);
    default:
      throw new ReRouteError("UNKNOWN_COMMAND", `Unknown command '${command}'. Run 'reroute --help'.`);
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Error: ${message}\n`);
    process.exitCode = 1;
  });
