import { spawn } from "node:child_process";
import { CaptureService } from "../../core/capture.js";
import { loadConfig } from "../../core/config.js";
import { ReRouteError, runNonBlocking } from "../../core/errors.js";
import { computeRepoKey } from "../../core/paths.js";
import { openDatabase } from "../../core/storage/db.js";
import { RouteRepository } from "../../core/storage/route-repo.js";
import { SessionRepository } from "../../core/storage/session-repo.js";
import { getFlag, hasFlag, type ParsedArgs } from "../args.js";

/**
 * Quote an argument safely for display when reconstructing a command label.
 */
function displayCommand(parts: readonly string[]): string {
  return parts
    .map((part) => (/\s/.test(part) ? `"${part}"` : part))
    .join(" ");
}

/**
 * Cross-platform wrapper: `reroute run -- <command...>`
 * Runs the user-specified command directly (never from saved routes!),
 * streams stdio transparently, records real test outcomes into the active session,
 * and exits with the child command's exact exit code.
 */
export async function runWrapCommand(args: ParsedArgs): Promise<number> {
  const cmdParts = args.rest.length > 0 ? args.rest : args.positionals;
  if (cmdParts.length === 0 || !cmdParts[0]) {
    throw new ReRouteError("MISSING_ARG", "Usage: reroute run [--session id] [--finalize] -- <command...>");
  }

  const cwd = process.cwd();
  const commandLabel = displayCommand(cmdParts);
  const sessionId = getFlag(args, "session") ?? `manual-${computeRepoKey(cwd)}`;
  const finalize = hasFlag(args, "finalize");
  const isWin = process.platform === "win32";

  const command = cmdParts[0];
  const commandArgs = cmdParts.slice(1);
  // On Windows, bare package-manager names (npm, pnpm, npx) resolve to .cmd shims requiring cmd.exe.
  // Direct executable paths (e.g. "C:\Program Files\nodejs\node.exe") must NOT use shell: true
  // because spaces in the path break unquoted cmd.exe parsing.
  const needsWindowsShell =
    isWin && !/[\\/]/.test(command) && !/\.(?:exe|com)$/i.test(command);

  const exitCode = await new Promise<number>((resolve) => {
    const child = needsWindowsShell
      ? spawn(
          process.env["ComSpec"] ?? "cmd.exe",
          ["/d", "/s", "/c", displayCommand(cmdParts)],
          { cwd, stdio: "inherit", windowsVerbatimArguments: true },
        )
      : spawn(command, commandArgs, { cwd, stdio: "inherit", shell: false });

    child.on("error", (err) => {
      process.stderr.write(`reroute run: failed to launch command: ${err.message}\n`);
      resolve(127);
    });
    child.on("close", (code, signal) => {
      if (typeof code === "number") {
        resolve(code);
      } else if (signal) {
        resolve(1);
      } else {
        resolve(0);
      }
    });
  });

  // Recording into ReRoute must never change the wrapped command's exit code.
  await runNonBlocking("cli-run", undefined, () => {
    const config = loadConfig();
    const { db, close } = openDatabase();
    try {
      const sessions = new SessionRepository(db);
      const routes = new RouteRepository(db);
      const capture = new CaptureService(sessions, routes, config);

      const res = capture.recordEvent({
        sessionId,
        agent: "manual",
        cwd,
        kind: "test",
        command: commandLabel,
        exitStatus: exitCode,
        passed: exitCode === 0,
      });

      if (finalize && res.isTestRun && exitCode === 0) {
        capture.finalizeSession(sessionId);
      }
    } finally {
      close();
    }
  });

  return exitCode;
}
