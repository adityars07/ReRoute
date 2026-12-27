import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractErrorSignature, sanitizeText } from "../core/redaction.js";
import type { MatchResult } from "../core/types.js";
import { readJsonFile, writeJsonWithBackup } from "./config-merge.js";
import {
  formatRecallAdvisory,
  type AdapterDoctorResult,
  type AgentAdapter,
  type InstallOptions,
  type InstallResult,
  type ParsedHookAction,
} from "./types.js";

const HOOK_MARKER = "hook gemini-cli ";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getString(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key];
  return typeof val === "string" ? val : undefined;
}

function geminiSettingsPath(cwd: string, global: boolean): string {
  return global
    ? path.join(os.homedir(), ".gemini", "settings.json")
    : path.join(cwd, ".gemini", "settings.json");
}

function isReRouteGroup(group: unknown): boolean {
  if (!isRecord(group) || !Array.isArray(group["hooks"])) {
    return false;
  }
  return group["hooks"].some((hook) => {
    if (!isRecord(hook)) {
      return false;
    }
    const cmd = hook["command"];
    return typeof cmd === "string" && cmd.includes("reroute") && cmd.includes(HOOK_MARKER);
  });
}

function mergeGeminiSettings(
  existing: Record<string, unknown>,
  commandPrefix: string,
): { merged: Record<string, unknown>; changes: string[] } {
  const merged: Record<string, unknown> = { ...existing };
  const existingHooks = isRecord(existing["hooks"]) ? { ...existing["hooks"] } : {};
  const cmd = (event: string): string => `${commandPrefix} hook gemini-cli ${event}`;

  const desired: Record<string, Array<Record<string, unknown>>> = {
    BeforeAgent: [
      {
        matcher: "",
        hooks: [{ name: "reroute-recall", type: "command", command: cmd("BeforeAgent") }],
      },
    ],
    AfterTool: [
      {
        matcher: "write_file|replace|edit_file",
        hooks: [{ name: "reroute-edit", type: "command", command: cmd("AfterTool") }],
      },
      {
        matcher: "read_file|grep|search_file_content|glob",
        hooks: [{ name: "reroute-read", type: "command", command: cmd("AfterTool") }],
      },
      {
        matcher: "run_shell_command",
        hooks: [{ name: "reroute-test", type: "command", command: cmd("AfterTool") }],
      },
    ],
    AfterAgent: [
      {
        matcher: "",
        hooks: [{ name: "reroute-finalize", type: "command", command: cmd("AfterAgent") }],
      },
    ],
  };

  const changes: string[] = [];
  for (const [eventName, groups] of Object.entries(desired)) {
    const current = Array.isArray(existingHooks[eventName])
      ? (existingHooks[eventName] as unknown[])
      : [];
    const preserved = current.filter((g) => !isReRouteGroup(g));
    existingHooks[eventName] = [...preserved, ...groups];
    changes.push(`Configured ${eventName} (${groups.length} ReRoute hook group(s))`);
  }
  merged["hooks"] = existingHooks;

  const servers = isRecord(existing["mcpServers"]) ? { ...existing["mcpServers"] } : {};
  const useNode = commandPrefix.startsWith("node ");
  const entryPath = useNode
    ? commandPrefix.replace(/^node\s+"?/, "").replace(/"$/, "")
    : "";
  servers["reroute"] = useNode
    ? { command: "node", args: [entryPath, "mcp"] }
    : { command: "reroute", args: ["mcp"] };
  merged["mcpServers"] = servers;
  changes.push("Configured mcpServers.reroute in settings.json");

  return { merged, changes };
}

export const geminiCliAdapter: AgentAdapter = {
  id: "gemini-cli",
  displayName: "Gemini CLI",
  supportMode: "automatic",
  docsUrl: "https://geminicli.com/docs/hooks/",
  liveTested: false,

  detect(cwd: string): boolean {
    return (
      existsSync(path.join(cwd, ".gemini")) ||
      existsSync(path.join(os.homedir(), ".gemini"))
    );
  },

  getConfigPath(cwd: string, global: boolean): string {
    return geminiSettingsPath(cwd, global);
  },

  install(options: InstallOptions): InstallResult {
    const settingsPath = this.getConfigPath(options.cwd, options.global);
    const existing = readJsonFile(settingsPath) ?? {};
    const { merged, changes } = mergeGeminiSettings(existing, options.commandPrefix);
    const { backupPath } = writeJsonWithBackup(settingsPath, merged, options.dryRun);

    return {
      adapter: this.id,
      filesModified: options.dryRun ? [] : [settingsPath],
      changes,
      notes: [
        ...(backupPath ? [`Backup created at ${backupPath}`] : []),
        ...(options.dryRun ? ["Dry run: no files written."] : []),
      ],
      skipped: false,
    };
  },

  doctor(cwd: string, global = false): AdapterDoctorResult {
    const localPath = this.getConfigPath(cwd, false);
    const globalPath = this.getConfigPath(cwd, true);
    const targetPath = global ? globalPath : existsSync(localPath) ? localPath : globalPath;

    const issues: string[] = [];
    let settings: Record<string, unknown> | null = null;
    try {
      settings = readJsonFile(targetPath);
    } catch (error) {
      issues.push(
        `Invalid JSON in ${targetPath}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const hooks = settings && isRecord(settings["hooks"]) ? settings["hooks"] : null;
    const required = ["BeforeAgent", "AfterTool", "AfterAgent"];
    const missing = required.filter((ev) => {
      const arr = hooks && Array.isArray(hooks[ev]) ? (hooks[ev] as unknown[]) : [];
      return !arr.some(isReRouteGroup);
    });
    if (settings && missing.length > 0) {
      issues.push(`Missing ReRoute hooks for: ${missing.join(", ")}`);
    }

    const mcpConfigured = Boolean(
      settings &&
        isRecord(settings["mcpServers"]) &&
        isRecord(settings["mcpServers"]["reroute"]),
    );

    return {
      adapter: this.id,
      displayName: this.displayName,
      detected: this.detect(cwd),
      hooksInstalled: Boolean(settings) && missing.length === 0,
      mcpConfigured,
      configPath: settings ? targetPath : null,
      issues,
    };
  },

  parseHookEvent(eventName: string, payload: unknown, fallbackCwd: string): ParsedHookAction {
    if (!isRecord(payload)) {
      return {};
    }

    const sessionId =
      getString(payload, "session_id") ?? getString(payload, "sessionId") ?? "gemini-default";
    const cwd = getString(payload, "cwd") ?? fallbackCwd;

    if (eventName === "BeforeAgent") {
      const prompt = getString(payload, "prompt") ?? "";
      const summary = sanitizeText(prompt, 500);
      return {
        cwd,
        ...(summary ? { recallQuery: summary } : {}),
        event: { sessionId, agent: this.id, cwd, kind: "prompt", summary },
      };
    }

    if (eventName === "AfterTool") {
      const toolName = (getString(payload, "tool_name") ?? "").toLowerCase();
      const input = isRecord(payload["tool_input"]) ? payload["tool_input"] : {};
      const response = isRecord(payload["tool_response"]) ? payload["tool_response"] : {};

      if (toolName === "write_file" || toolName === "replace" || toolName === "edit_file") {
        // Strictly ignore content/new_string/old_string fields.
        const filePath = getString(input, "file_path") ?? getString(input, "path") ?? "";
        if (!filePath) {
          return { cwd };
        }
        return {
          cwd,
          event: {
            sessionId,
            agent: this.id,
            cwd,
            kind: "edit",
            target: filePath,
            summary: `edit ${path.basename(filePath)}`,
          },
        };
      }

      if (
        toolName === "read_file" ||
        toolName === "grep" ||
        toolName === "search_file_content" ||
        toolName === "glob"
      ) {
        const target =
          getString(input, "file_path") ?? getString(input, "path") ?? getString(input, "pattern") ?? "";
        return {
          cwd,
          event: {
            sessionId,
            agent: this.id,
            cwd,
            kind: toolName === "read_file" ? "read" : "search",
            target,
          },
        };
      }

      if (toolName === "run_shell_command") {
        const command = getString(input, "command") ?? "";
        if (!command) {
          return { cwd };
        }
        const exitRaw = response["exit_code"] ?? response["exitCode"];
        const exitStatus =
          typeof exitRaw === "number" && Number.isFinite(exitRaw)
            ? exitRaw
            : response["error"] !== undefined
              ? 1
              : 0;
        const errText =
          exitStatus !== 0
            ? extractErrorSignature(
                getString(response, "error") ?? getString(response, "stderr") ?? getString(response, "stdout"),
                160,
              )
            : undefined;
        return {
          cwd,
          event: {
            sessionId,
            agent: this.id,
            cwd,
            kind: "test",
            command,
            exitStatus,
            passed: exitStatus === 0,
            ...(errText ? { errorText: errText } : {}),
          },
        };
      }

      return { cwd };
    }

    if (eventName === "AfterAgent") {
      return { cwd, finalizeSessionId: sessionId };
    }

    return { cwd };
  },

  formatRecallOutput(eventName: string, matches: readonly MatchResult[]): string | null {
    if (eventName !== "BeforeAgent" || matches.length === 0) {
      return null;
    }
    const advisory = formatRecallAdvisory(matches);
    if (!advisory) {
      return null;
    }
    return JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "BeforeAgent",
        additionalContext: advisory,
      },
    });
  },
};
