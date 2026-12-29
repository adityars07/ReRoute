import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectInstalledAdapters,
  getAdapter,
  listAdapters,
  toPortableCommandPath,
  type AgentAdapter,
} from "@reroute/adapters";
import {
  CaptureService,
  ReRouteError,
  RouteMatcher,
  RouteRepository,
  SessionRepository,
  buildExportBundle,
  checkFts5Support,
  computeRepoKey,
  debugLog,
  getConfigPath,
  getDataDir,
  getDbPath,
  getGlobalDbPath,
  importExportBundle,
  loadConfig,
  normalizeRelativePath,
  openDatabase,
  runNonBlocking,
  type RouteStatus,
  type RouteStepInput,
} from "@reroute/core";
import { Command } from "commander";
import { printJson, printMatches, printRouteDetail, printRouteList } from "./output.js";

const VERSION = "0.2.0";

function openStore(cwd: string, isGlobal: boolean) {
  return isGlobal ? openDatabase({ dbPath: getGlobalDbPath() }) : openDatabase({ cwd });
}

function resolveCommandPrefix(): string {
  const entry = process.argv[1];
  if (entry && entry.endsWith(".js")) {
    return `node "${toPortableCommandPath(path.resolve(entry))}"`;
  }
  return "reroute";
}

async function readStdinWithTimeout(timeoutMs = 1500): Promise<string> {
  if (process.stdin.isTTY) return "";
  return await new Promise<string>((resolve) => {
    const chunks: Buffer[] = [];
    let settled = false;
    const finish = (): void => {
      if (settled) return;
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

function collectOption(value: string, prev: string[]): string[] {
  return [...prev, value];
}

function displayCommand(parts: readonly string[]): string {
  return parts.map((p) => (/\s/.test(p) ? `"${p}"` : p)).join(" ");
}

export function buildProgram(): Command {
  const program = new Command();

  program
    .name("reroute")
    .description("Local procedural memory for coding agents. Your agent shouldn't solve the same bug twice.")
    .version(VERSION);

  program
    .command("init")
    .description("Configure coding agent hooks safely (preserves existing config)")
    .option("--agent <name>", "Agent adapter name, 'auto', or 'all'", "auto")
    .option("--global", "Write to global user config instead of project config", false)
    .option("--dry-run", "Preview changes without writing files", false)
    .option("--json", "Output JSON", false)
    .action((opts: { agent: string; global: boolean; dryRun: boolean; json: boolean }) => {
      const cwd = process.cwd();
      let targets: AgentAdapter[];
      if (opts.agent === "auto") {
        const detected = detectInstalledAdapters(cwd);
        targets = detected.length > 0 ? detected : [...listAdapters()];
      } else if (opts.agent === "all") {
        targets = [...listAdapters()];
      } else {
        const found = getAdapter(opts.agent);
        if (!found) {
          throw new ReRouteError(
            "UNKNOWN_AGENT",
            `Unknown agent '${opts.agent}'. Available: ${listAdapters().map((a) => a.id).join(", ")}, all`,
          );
        }
        targets = [found];
      }

      const commandPrefix = resolveCommandPrefix();
      const results = targets.map((adapter) =>
        adapter.install({ cwd, global: opts.global, dryRun: opts.dryRun, commandPrefix }),
      );

      if (opts.json) {
        printJson({ scope: opts.global ? "global" : "local", dryRun: opts.dryRun, results });
        return;
      }
      for (const res of results) {
        process.stdout.write(`Configured ${res.adapter} (${opts.global ? "global" : "local"}):\n`);
        for (const file of res.filesModified) process.stdout.write(`  wrote: ${file}\n`);
        for (const change of res.changes) process.stdout.write(`  - ${change}\n`);
        for (const note of res.notes) process.stdout.write(`  note: ${note}\n`);
      }
      process.stdout.write("Data dir: " + getDataDir(cwd) + " (add .reroute/ to .gitignore if local).\n");
    });

  program
    .command("doctor")
    .description("Check runtime, SQLite/FTS5, .reroute/ storage, and adapter health")
    .option("--agent <name>", "Check a specific adapter")
    .option("--global", "Check global config paths", false)
    .option("--json", "Output JSON", false)
    .action((opts: { agent?: string; global: boolean; json: boolean }) => {
      const cwd = process.cwd();
      const nodeMajor = Number(process.versions.node.split(".")[0] ?? "0");
      const nodeOk = nodeMajor >= 22;

      let dbOk = false;
      let fts5Ok = false;
      let schemaVersion = 0;
      let dbError: string | null = null;
      let dbPath = getDbPath(cwd);

      try {
        const handle = openDatabase({ cwd });
        dbPath = handle.dbPath;
        schemaVersion = handle.schemaVersion;
        dbOk = true;
        fts5Ok = checkFts5Support(handle.db);
        handle.close();
      } catch (error) {
        dbError = error instanceof Error ? error.message : String(error);
      }

      const adapters = opts.agent
        ? (() => {
            const found = getAdapter(opts.agent);
            if (!found) throw new ReRouteError("UNKNOWN_AGENT", `Unknown agent '${opts.agent}'`);
            return [found];
          })()
        : listAdapters();

      const adapterChecks = adapters.map((a) => a.doctor(cwd, opts.global));
      const config = loadConfig(cwd);
      const report = {
        runtime: { nodeVersion: process.versions.node, nodeSupported: nodeOk, platform: process.platform },
        storage: {
          dataDir: getDataDir(cwd),
          configPath: getConfigPath(cwd),
          dbPath,
          dbOk,
          fts5Ok,
          schemaVersion,
          backend: "better-sqlite3",
          error: dbError,
        },
        config: {
          minScore: config.minScore,
          autoSave: config.autoSave,
          embeddingsEnabled: config.embeddings.enabled,
        },
        adapters: adapterChecks,
      };

      if (opts.json) {
        printJson(report);
      } else {
        process.stdout.write("ReRoute Doctor\n");
        process.stdout.write(`  Node.js:  ${process.versions.node} ${nodeOk ? "[ok]" : "[need >=22]"}\n`);
        process.stdout.write(`  Platform: ${process.platform}\n`);
        process.stdout.write(`  Data dir: ${report.storage.dataDir}\n`);
        process.stdout.write(`  SQLite:   ${dbOk ? `[ok] better-sqlite3 schema v${schemaVersion}` : `[fail] ${dbError ?? "unknown"}`}\n`);
        process.stdout.write(`  FTS5:     ${fts5Ok ? "[ok]" : "[fail]"}\n\nAdapters:\n`);
        for (const check of adapterChecks) {
          const state = check.hooksInstalled ? "[hooks ok]" : check.detected ? "[not initialized]" : "[not detected]";
          process.stdout.write(`  - ${check.displayName} (${check.adapter}): ${state}\n`);
          if (check.configPath) process.stdout.write(`    config: ${check.configPath}\n`);
          for (const issue of check.issues) process.stdout.write(`    issue: ${issue}\n`);
        }
      }

      if (!dbOk || !fts5Ok || !nodeOk) {
        process.exitCode = 1;
      }
    });

  program
    .command("list")
    .description("List saved routes")
    .option("--status <status>", "Filter by verified, unverified, or stale")
    .option("--repo", "Filter to current repository key", false)
    .option("--global", "Read from the shared user-level store (~/.reroute)", false)
    .option("--limit <n>", "Maximum routes to display", "50")
    .option("--json", "Output JSON", false)
    .action((opts: { status?: string; repo: boolean; global: boolean; limit: string; json: boolean }) => {
      const valid = new Set<RouteStatus>(["verified", "unverified", "stale"]);
      if (opts.status && !valid.has(opts.status as RouteStatus)) {
        throw new ReRouteError("INVALID_STATUS", "Status must be verified, unverified, or stale.");
      }
      const cwd = process.cwd();
      const { db, close } = openStore(cwd, opts.global);
      try {
        const repo = new RouteRepository(db);
        const routes = repo.list({
          ...(opts.status ? { status: opts.status as RouteStatus } : {}),
          ...(opts.repo ? { repoKey: computeRepoKey(cwd) } : {}),
          limit: Number(opts.limit) || 50,
        });
        if (opts.json) printJson(routes);
        else printRouteList(routes);
      } finally {
        close();
      }
    });

  program
    .command("show")
    .description("Show details and steps for a route")
    .argument("<id>", "Route ID or unique prefix")
    .option("--global", "Read from the shared user-level store (~/.reroute)", false)
    .option("--json", "Output JSON", false)
    .action((id: string, opts: { global: boolean; json: boolean }) => {
      const { db, close } = openStore(process.cwd(), opts.global);
      try {
        const repo = new RouteRepository(db);
        const route = repo.getByPrefix(id);
        if (!route) throw new ReRouteError("NOT_FOUND", `Route '${id}' not found.`);
        if (opts.json) printJson(route);
        else printRouteDetail(route);
      } finally {
        close();
      }
    });

  program
    .command("search")
    .description("Search saved routes (weak matches return nothing)")
    .argument("<query...>", "Search query or error description")
    .option("--limit <n>", "Maximum results")
    .option("--min-score <score>", "Minimum relevance score (0-1)")
    .option("--global", "Search the shared user-level store (~/.reroute)", false)
    .option("--json", "Output JSON", false)
    .action((queryParts: string[], opts: { limit?: string; minScore?: string; global: boolean; json: boolean }) => {
      const cwd = process.cwd();
      const config = loadConfig(cwd);
      const query = queryParts.join(" ").trim();
      const { db, close } = openStore(cwd, opts.global);
      try {
        const repo = new RouteRepository(db);
        const matcher = new RouteMatcher(repo, config);
        const matches = matcher.match({
          query,
          ...(opts.global ? {} : { repoKey: computeRepoKey(cwd) }),
          limit: opts.limit !== undefined ? Number(opts.limit) : config.maxRecallResults,
          minScore: opts.minScore !== undefined ? Number(opts.minScore) : config.minScore,
        });
        if (opts.json) printJson(matches);
        else printMatches(matches);
      } finally {
        close();
      }
    });

  program
    .command("save")
    .description("Manually save a route (ALWAYS marked unverified)")
    .requiredOption("--title <title>", "Short summary of the bug or task solved")
    .option("--problem <text>", "Concise problem statement")
    .option("--error <sig>", "Short error signature")
    .option("--test <label>", "Redacted test command label (never executed)")
    .option("--file <path>", "Edited file path (repeatable)", collectOption, [])
    .option("--step <note>", "Step note (repeatable)", collectOption, [])
    .option("--global", "Save to the shared user-level store (~/.reroute)", false)
    .option("--json", "Output JSON", false)
    .action(
      (opts: {
        title: string;
        problem?: string;
        error?: string;
        test?: string;
        file: string[];
        step: string[];
        global: boolean;
        json: boolean;
      }) => {
        const cwd = process.cwd();
        const steps: RouteStepInput[] = [];
        for (const file of opts.file) {
          const rel = normalizeRelativePath(file, cwd);
          steps.push({ kind: "edit", target: rel, summary: `edited ${rel}`, exitStatus: null });
        }
        for (const note of opts.step) {
          steps.push({ kind: "note", target: "", summary: note, exitStatus: null });
        }
        if (opts.test) {
          steps.push({ kind: "test", target: opts.test, summary: `test label: ${opts.test}`, exitStatus: null });
        }

        const { db, close } = openStore(cwd, opts.global);
        try {
          const repo = new RouteRepository(db);
          const route = repo.create({
            title: opts.title,
            problemSummary: opts.problem ?? opts.title,
            errorSignature: opts.error ?? "",
            repoKey: opts.global ? "global" : computeRepoKey(cwd),
            status: "unverified",
            source: "manual",
            agent: "manual",
            testCommandLabel: opts.test ?? "",
            steps,
          });
          if (opts.json) printJson(route);
          else {
            process.stdout.write("Saved manual route as [unverified].\n");
            printRouteDetail(route);
          }
        } finally {
          close();
        }
      },
    );

  program
    .command("forget")
    .description("Delete a saved route (or all routes with --all --yes)")
    .argument("[id]", "Route ID or unique prefix")
    .option("--global", "Delete from the shared user-level store (~/.reroute)", false)
    .option("--all", "Delete all routes", false)
    .option("--yes", "Confirm deleting all routes", false)
    .action((id: string | undefined, opts: { global: boolean; all: boolean; yes: boolean }) => {
      if (!opts.all && !id) {
        throw new ReRouteError("MISSING_ARG", "Usage: reroute forget <id> | --all --yes");
      }
      const { db, close } = openStore(process.cwd(), opts.global);
      try {
        const repo = new RouteRepository(db);
        if (opts.all) {
          if (!opts.yes) {
            throw new ReRouteError("CONFIRM_REQUIRED", "Refusing to delete all routes without --yes.");
          }
          const deleted = repo.deleteAll();
          process.stdout.write(`Deleted ${deleted} route(s).\n`);
          return;
        }
        const route = repo.getByPrefix(id ?? "");
        if (!route) throw new ReRouteError("NOT_FOUND", `Route '${id ?? ""}' not found.`);
        repo.delete(route.id);
        process.stdout.write(`Deleted route ${route.id} (${route.title}).\n`);
      } finally {
        close();
      }
    });

  program
    .command("export")
    .description("Export redacted routes to a JSON bundle")
    .option("--out <file>", "Output JSON file path")
    .option("--repo", "Only export routes for the current repo", false)
    .action((opts: { out?: string; repo: boolean }) => {
      const cwd = process.cwd();
      const { db, close } = openDatabase({ cwd });
      try {
        const repo = new RouteRepository(db);
        const bundle = buildExportBundle(repo, opts.repo ? computeRepoKey(cwd) : undefined);
        const json = `${JSON.stringify(bundle, null, 2)}\n`;
        if (opts.out) {
          const resolved = path.resolve(opts.out);
          writeFileSync(resolved, json, "utf8");
          process.stdout.write(`Exported ${bundle.routes.length} redacted route(s) to ${resolved}\n`);
        } else {
          process.stdout.write(json);
        }
      } finally {
        close();
      }
    });

  program
    .command("import")
    .description("Validate, redact, and import a ReRoute JSON bundle (marked unverified)")
    .argument("<file>", "Path to JSON export bundle")
    .option("--dry-run", "Validate without writing", false)
    .option("--json", "Output JSON", false)
    .action((file: string, opts: { dryRun: boolean; json: boolean }) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(readFileSync(path.resolve(file), "utf8"));
      } catch (error) {
        throw new ReRouteError(
          "INVALID_JSON",
          `Failed to read JSON file '${file}': ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
      const { db, close } = openDatabase({ cwd: process.cwd() });
      try {
        const repo = new RouteRepository(db);
        const summary = importExportBundle(repo, parsed, opts.dryRun);
        if (opts.json) printJson({ dryRun: opts.dryRun, ...summary });
        else {
          process.stdout.write(
            `${opts.dryRun ? "Dry run: would import" : "Imported"} ${summary.imported} route(s) ` +
              `(duplicates skipped: ${summary.skippedDuplicates}, invalid: ${summary.invalid}).\n`,
          );
        }
      } finally {
        close();
      }
    });

  program
    .command("stats")
    .description("Show route counts, outcomes, and estimated tool calls saved")
    .option("--repo", "Scope to current repository", false)
    .option("--global", "Read from the shared user-level store (~/.reroute)", false)
    .option("--json", "Output JSON", false)
    .action((opts: { repo: boolean; global: boolean; json: boolean }) => {
      const cwd = process.cwd();
      const { db, close } = openStore(cwd, opts.global);
      try {
        const repo = new RouteRepository(db);
        const stats = repo.getStats(opts.repo ? computeRepoKey(cwd) : undefined);
        if (opts.json) {
          printJson(stats);
          return;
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
      } finally {
        close();
      }
    });

  program
    .command("run")
    .description("Wrap a command and record real test outcomes (run -- <command...>)")
    .option("--session <id>", "Session identifier")
    .option("--finalize", "Finalize verified route immediately if test passes", false)
    .argument("<cmd...>", "Command and arguments to execute")
    .allowUnknownOption(true)
    .action(async (cmdParts: string[], opts: { session?: string; finalize: boolean }) => {
      const cwd = process.cwd();
      const cmd = cmdParts[0];
      if (!cmd) throw new ReRouteError("MISSING_ARG", "Usage: reroute run -- <command...>");
      const cmdArgs = cmdParts.slice(1);
      const isWin = process.platform === "win32";
      const needsWinShell = isWin && !/[\\/]/.test(cmd) && !/\.(?:exe|com)$/i.test(cmd);

      const exitCode = await new Promise<number>((resolve) => {
        const child = needsWinShell
          ? spawn(process.env["ComSpec"] ?? "cmd.exe", ["/d", "/s", "/c", displayCommand(cmdParts)], {
              cwd,
              stdio: "inherit",
              windowsVerbatimArguments: true,
            })
          : spawn(cmd, cmdArgs, { cwd, stdio: "inherit", shell: false });

        child.on("error", (err) => {
          process.stderr.write(`reroute run: failed to launch command: ${err.message}\n`);
          resolve(127);
        });
        child.on("close", (code, signal) => {
          resolve(typeof code === "number" ? code : signal ? 1 : 0);
        });
      });

      await runNonBlocking("cli-run", undefined, () => {
        const config = loadConfig(cwd);
        const { db, close } = openDatabase({ cwd });
        try {
          const capture = new CaptureService(new SessionRepository(db), new RouteRepository(db), config);
          const sessionId = opts.session ?? `manual-${computeRepoKey(cwd)}`;
          const res = capture.recordEvent({
            sessionId,
            agent: "manual",
            cwd,
            kind: "test",
            command: displayCommand(cmdParts),
            exitStatus: exitCode,
            passed: exitCode === 0,
          });
          if (opts.finalize && res.isTestRun && exitCode === 0) {
            capture.finalizeSession(sessionId);
          }
        } finally {
          close();
        }
      });

      process.exitCode = exitCode;
    });

  program
    .command("hook", { hidden: true })
    .description("Internal non-blocking hook entrypoint (always exits 0)")
    .argument("<agent>", "Agent adapter ID")
    .argument("<event>", "Lifecycle event name")
    .action(async (agentId: string, eventName: string) => {
      await runNonBlocking("hook", undefined, async () => {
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
        if (!action.recallQuery && !action.event && !action.finalizeSessionId) return;

        const cwd = action.cwd ?? process.cwd();
        const config = loadConfig(cwd);
        const { db, close } = openDatabase({ cwd });
        try {
          const routes = new RouteRepository(db);
          const sessions = new SessionRepository(db);
          const capture = new CaptureService(sessions, routes, config);

          if (action.event) capture.recordEvent(action.event);
          if (action.recallQuery) {
            const matcher = new RouteMatcher(routes, config);
            const matches = matcher.match({
              query: action.recallQuery,
              repoKey: computeRepoKey(cwd),
              limit: config.maxRecallResults,
              minScore: config.minScore,
            });
            const formatted = adapter.formatRecallOutput(eventName, matches);
            if (formatted) process.stdout.write(`${formatted}\n`);
          }
          if (action.finalizeSessionId) {
            capture.finalizeSession(action.finalizeSessionId);
          }
        } finally {
          close();
        }
      });
      // Non-blocking invariant: hooks ALWAYS exit 0.
      process.exitCode = 0;
    });

  program
    .command("mcp")
    .description("Start local stdio MCP server (recall_route, save_route, record_outcome)")
    .action(async () => {
      const { startMcpStdioServer } = await import("@reroute/mcp");
      await startMcpStdioServer(process.cwd());
    });

  program
    .command("dashboard")
    .description("Start local Hono API + React dashboard on 127.0.0.1")
    .option("--port <port>", "Port number", "4141")
    .action(async (opts: { port: string }) => {
      const cwd = process.cwd();
      const parsedPort = Number(opts.port);
      const port = Number.isInteger(parsedPort) && parsedPort >= 0 && parsedPort <= 65535 ? parsedPort : 4141;
      const staticDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "dashboard");
      const { startDashboardServer } = await import("@reroute/dashboard/server");
      const handle = openDatabase({ cwd });
      const dash = await startDashboardServer({
        db: handle.db,
        cwd,
        staticDir,
        port,
        config: loadConfig(cwd),
      });
      process.stdout.write(`ReRoute dashboard running locally at ${dash.url} (127.0.0.1 only)\n`);
      process.stdout.write("Press Ctrl+C to stop.\n");
      await new Promise<void>((resolve) => {
        const stop = (): void => {
          void dash.close().finally(() => {
            handle.close();
            resolve();
          });
        };
        process.on("SIGINT", stop);
        process.on("SIGTERM", stop);
      });
    });

  return program;
}

const isEntry =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith("index.js") || process.argv[1].endsWith("reroute"));

if (isEntry) {
  buildProgram()
    .parseAsync(process.argv)
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`Error: ${message}\n`);
      process.exitCode = 1;
    });
}
