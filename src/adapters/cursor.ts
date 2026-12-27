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

const HOOK_MARKER = "hook cursor ";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getString(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key];
  return typeof val === "string" ? val : undefined;
}

function cursorDir(cwd: string, global: boolean): string {
  return global ? path.join(os.homedir(), ".cursor") : path.join(cwd, ".cursor");
}

function isReRouteCursorEntry(entry: unknown): boolean {
  if (!isRecord(entry)) {
    return false;
  }
  const cmd = entry["command"];
  return typeof cmd === "string" && cmd.includes("reroute") && cmd.includes(HOOK_MARKER);
}

function mergeCursorHooks(
  existing: Record<string, unknown>,
  commandPrefix: string,
): { merged: Record<string, unknown>; changes: string[] } {
  const merged: Record<string, unknown> = {
    version: typeof existing["version"] === "number" ? existing["version"] : 1,
    ...existing,
  };
  const existingHooks = isRecord(existing["hooks"]) ? { ...existing["hooks"] } : {};
  const cmd = (event: string): string => `${commandPrefix} hook cursor ${event}`;

  const events = ["beforeSubmitPrompt", "afterFileEdit", "afterShellExecution", "stop"];
  const changes: string[] = [];

  for (const eventName of events) {
    const current = Array.isArray(existingHooks[eventName])
      ? (existingHooks[eventName] as unknown[])
      : [];
    const preserved = current.filter((entry) => !isReRouteCursorEntry(entry));
    existingHooks[eventName] = [...preserved, { command: cmd(eventName) }];
    changes.push(`Configured ${eventName} in hooks.json`);
  }

  merged["hooks"] = existingHooks;
  return { merged, changes };
}

function mergeCursorMcp(
  existing: Record<string, unknown>,
  commandPrefix: string,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...existing };
  const servers = isRecord(existing["mcpServers"]) ? { ...existing["mcpServers"] } : {};
  const useNode = commandPrefix.startsWith("node ");
  const entryPath = useNode
    ? commandPrefix.replace(/^node\s+"?/, "").replace(/"$/, "")
    : "";

  servers["reroute"] = useNode
    ? { command: "node", args: [entryPath, "mcp"] }
    : { command: "reroute", args: ["mcp"] };

  merged["mcpServers"] = servers;
  return merged;
}

export const cursorAdapter: AgentAdapter = {
  id: "cursor",
  displayName: "Cursor",
  supportMode: "automatic",
  docsUrl: "https://cursor.com/docs/agent/hooks",
  liveTested: false,

  detect(cwd: string): boolean {
    return existsSync(cursorDir(cwd, false)) || existsSync(cursorDir(cwd, true));
  },

  getConfigPath(cwd: string, global: boolean): string {
    return path.join(cursorDir(cwd, global), "hooks.json");
  },

  install(options: InstallOptions): InstallResult {
    const hooksPath = this.getConfigPath(options.cwd, options.global);
    const mcpPath = path.join(cursorDir(options.cwd, options.global), "mcp.json");

    const existingHooks = readJsonFile(hooksPath) ?? {};
    const { merged, changes } = mergeCursorHooks(existingHooks, options.commandPrefix);
    writeJsonWithBackup(hooksPath, merged, options.dryRun);

    const existingMcp = readJsonFile(mcpPath) ?? {};
    const mergedMcp = mergeCursorMcp(existingMcp, options.commandPrefix);
    writeJsonWithBackup(mcpPath, mergedMcp, options.dryRun);
    changes.push("Configured mcpServers.reroute in mcp.json");

    return {
      adapter: this.id,
      filesModified: options.dryRun ? [] : [hooksPath, mcpPath],
      changes,
      notes: [
        "Cursor hooks capture edits and shell test runs automatically; use MCP `recall_route` for full interactive recall.",
        ...(options.dryRun ? ["Dry run: no files written."] : []),
      ],
      skipped: false,
    };
  },

  doctor(cwd: string, global = false): AdapterDoctorResult {
    const localHooks = this.getConfigPath(cwd, false);
    const globalHooks = this.getConfigPath(cwd, true);
    const hooksPath = global ? globalHooks : existsSync(localHooks) ? localHooks : globalHooks;
    const mcpPath = path.join(path.dirname(hooksPath), "mcp.json");

    const issues: string[] = [];
    let hooksJson: Record<string, unknown> | null = null;
    try {
      hooksJson = readJsonFile(hooksPath);
    } catch (error) {
      issues.push(
        `Invalid JSON in ${hooksPath}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const hooksObj = hooksJson && isRecord(hooksJson["hooks"]) ? hooksJson["hooks"] : null;
    const required = ["beforeSubmitPrompt", "afterFileEdit", "afterShellExecution", "stop"];
    const missing = required.filter((ev) => {
      const arr = hooksObj && Array.isArray(hooksObj[ev]) ? (hooksObj[ev] as unknown[]) : [];
      return !arr.some(isReRouteCursorEntry);
    });
    if (hooksJson && missing.length > 0) {
      issues.push(`Missing ReRoute hooks for: ${missing.join(", ")}`);
    }

    let mcpConfigured = false;
    try {
      const mcpJson = readJsonFile(mcpPath);
      mcpConfigured = Boolean(
        mcpJson && isRecord(mcpJson["mcpServers"]) && isRecord(mcpJson["mcpServers"]["reroute"]),
      );
    } catch (error) {
      issues.push(
        `Invalid JSON in ${mcpPath}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return {
      adapter: this.id,
      displayName: this.displayName,
      detected: this.detect(cwd),
      hooksInstalled: Boolean(hooksJson) && missing.length === 0,
      mcpConfigured,
      configPath: hooksJson ? hooksPath : null,
      issues,
    };
  },

  parseHookEvent(eventName: string, payload: unknown, fallbackCwd: string): ParsedHookAction {
    if (!isRecord(payload)) {
      return {};
    }

    const sessionId =
      getString(payload, "conversation_id") ??
      getString(payload, "generation_id") ??
      "cursor-default";
    const workspaceRoots = Array.isArray(payload["workspace_roots"])
      ? (payload["workspace_roots"] as unknown[])
      : [];
    const cwd =
      getString(payload, "cwd") ??
      (typeof workspaceRoots[0] === "string" ? workspaceRoots[0] : fallbackCwd);

    if (eventName === "beforeSubmitPrompt") {
      const prompt = getString(payload, "prompt") ?? "";
      const summary = sanitizeText(prompt, 500);
      return {
        cwd,
        ...(summary ? { recallQuery: summary } : {}),
        event: {
          sessionId,
          agent: this.id,
          cwd,
          kind: "prompt",
          summary,
        },
      };
    }

    if (eventName === "afterFileEdit") {
      // Strictly ignore `edits` array (contains file contents / old_string / new_string)!
      const filePath = getString(payload, "file_path") ?? "";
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

    if (eventName === "afterShellExecution") {
      const command = getString(payload, "command") ?? "";
      if (!command) {
        return { cwd };
      }
      const exitRaw = payload["exit_code"] ?? payload["exitCode"];
      const exitStatus = typeof exitRaw === "number" && Number.isFinite(exitRaw) ? exitRaw : 0;
      const errText =
        exitStatus !== 0
          ? extractErrorSignature(getString(payload, "output") ?? getString(payload, "stderr"), 160)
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

    if (eventName === "stop") {
      return { cwd, finalizeSessionId: sessionId };
    }

    return { cwd };
  },

  formatRecallOutput(eventName: string, matches: readonly MatchResult[]): string | null {
    if (eventName !== "beforeSubmitPrompt" || matches.length === 0) {
      return null;
    }
    const advisory = formatRecallAdvisory(matches);
    if (!advisory) {
      return null;
    }
    // Always allow prompt submission; attach advisory context field.
    return JSON.stringify({ continue: true, additional_context: advisory });
  },
};
