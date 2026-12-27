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

const HOOK_MARKER = "hook claude-code ";

interface ClaudeHookCommand {
  type: "command";
  command: string;
  timeout?: number;
}

interface ClaudeHookGroup {
  matcher?: string;
  hooks: ClaudeHookCommand[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getString(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key];
  return typeof val === "string" ? val : undefined;
}

function extractExitCodeFromResponse(response: unknown): number | null {
  if (!isRecord(response)) {
    return null;
  }
  const direct =
    response["exit_code"] ?? response["exitCode"] ?? response["code"] ?? response["statusCode"];
  if (typeof direct === "number" && Number.isFinite(direct)) {
    return direct;
  }
  if (response["is_error"] === true || response["isError"] === true) {
    return 1;
  }
  if (response["interrupted"] === true) {
    return 130;
  }
  // Claude Code Bash tool_response commonly carries `{ stdout, stderr, interrupted, isImage }`
  // and exits cleanly when PostToolUse fires (failures trigger PostToolUseFailure).
  if (typeof response["stdout"] === "string" && response["is_error"] !== true) {
    return 0;
  }
  return null;
}

function extractErrorTextFromPayload(payload: Record<string, unknown>): string | undefined {
  const errDirect = getString(payload, "error");
  if (errDirect) {
    return errDirect;
  }
  const resp = payload["tool_response"];
  if (isRecord(resp)) {
    const stderr = getString(resp, "stderr");
    if (stderr) {
      return stderr;
    }
    const errField = getString(resp, "error");
    if (errField) {
      return errField;
    }
    const stdout = getString(resp, "stdout");
    if (stdout) {
      return stdout;
    }
  }
  if (typeof resp === "string") {
    return resp;
  }
  return undefined;
}

function buildDesiredHooks(commandPrefix: string): Record<string, ClaudeHookGroup[]> {
  const cmd = (event: string): string => `${commandPrefix} hook claude-code ${event}`;
  return {
    UserPromptSubmit: [
      {
        matcher: "",
        hooks: [{ type: "command", command: cmd("UserPromptSubmit"), timeout: 5 }],
      },
    ],
    PostToolUse: [
      {
        matcher: "Edit|Write|MultiEdit",
        hooks: [{ type: "command", command: cmd("PostToolUse"), timeout: 5 }],
      },
      {
        matcher: "Read|Grep|Glob",
        hooks: [{ type: "command", command: cmd("PostToolUse"), timeout: 5 }],
      },
      {
        matcher: "Bash",
        hooks: [{ type: "command", command: cmd("PostToolUse"), timeout: 5 }],
      },
    ],
    PostToolUseFailure: [
      {
        matcher: "Bash",
        hooks: [{ type: "command", command: cmd("PostToolUseFailure"), timeout: 5 }],
      },
    ],
    Stop: [
      {
        matcher: "",
        hooks: [{ type: "command", command: cmd("Stop"), timeout: 5 }],
      },
    ],
  };
}

function isReRouteGroup(group: unknown): boolean {
  if (!isRecord(group) || !Array.isArray(group["hooks"])) {
    return false;
  }
  return group["hooks"].some((hook) => {
    if (!isRecord(hook)) {
      return false;
    }
    const command = hook["command"];
    return typeof command === "string" && command.includes("reroute") && command.includes(HOOK_MARKER);
  });
}

function mergeClaudeSettings(
  existing: Record<string, unknown>,
  commandPrefix: string,
): { merged: Record<string, unknown>; changes: string[] } {
  const merged: Record<string, unknown> = { ...existing };
  const existingHooks = isRecord(existing["hooks"]) ? { ...existing["hooks"] } : {};
  const desired = buildDesiredHooks(commandPrefix);
  const changes: string[] = [];

  for (const [eventName, desiredGroups] of Object.entries(desired)) {
    const current = Array.isArray(existingHooks[eventName])
      ? (existingHooks[eventName] as unknown[])
      : [];
    // Preserve every non-ReRoute hook group untouched; replace only ReRoute's own entries.
    const preserved = current.filter((group) => !isReRouteGroup(group));
    existingHooks[eventName] = [...preserved, ...desiredGroups];
    changes.push(`Configured ${eventName} (${desiredGroups.length} ReRoute hook group(s))`);
  }

  merged["hooks"] = existingHooks;
  return { merged, changes };
}

function countInstalledEvents(settings: Record<string, unknown> | null): {
  installed: string[];
  missing: string[];
} {
  const required = ["UserPromptSubmit", "PostToolUse", "PostToolUseFailure", "Stop"];
  const hooks = settings && isRecord(settings["hooks"]) ? settings["hooks"] : null;
  const installed: string[] = [];
  const missing: string[] = [];

  for (const eventName of required) {
    const arr = hooks && Array.isArray(hooks[eventName]) ? (hooks[eventName] as unknown[]) : [];
    if (arr.some(isReRouteGroup)) {
      installed.push(eventName);
    } else {
      missing.push(eventName);
    }
  }
  return { installed, missing };
}

export const claudeCodeAdapter: AgentAdapter = {
  id: "claude-code",
  displayName: "Claude Code",
  supportMode: "automatic",
  docsUrl: "https://code.claude.com/docs/en/hooks",
  liveTested: false,

  detect(cwd: string): boolean {
    return (
      existsSync(path.join(cwd, ".claude")) ||
      existsSync(path.join(os.homedir(), ".claude"))
    );
  },

  getConfigPath(cwd: string, global: boolean): string {
    return global
      ? path.join(os.homedir(), ".claude", "settings.json")
      : path.join(cwd, ".claude", "settings.json");
  },

  install(options: InstallOptions): InstallResult {
    const configPath = this.getConfigPath(options.cwd, options.global);
    const existing = readJsonFile(configPath) ?? {};
    const { merged, changes } = mergeClaudeSettings(existing, options.commandPrefix);
    const { backupPath } = writeJsonWithBackup(configPath, merged, options.dryRun);

    const notes: string[] = [];
    if (backupPath) {
      notes.push(`Backup created at ${backupPath}`);
    }
    if (options.dryRun) {
      notes.push("Dry run: no files written.");
    }

    return {
      adapter: this.id,
      filesModified: options.dryRun ? [] : [configPath],
      changes,
      notes,
      skipped: false,
    };
  },

  doctor(cwd: string, global = false): AdapterDoctorResult {
    const localPath = this.getConfigPath(cwd, false);
    const globalPath = this.getConfigPath(cwd, true);
    const primaryPath = global ? globalPath : existsSync(localPath) ? localPath : globalPath;

    const issues: string[] = [];
    let settings: Record<string, unknown> | null = null;
    try {
      settings = readJsonFile(primaryPath);
    } catch (error) {
      issues.push(
        `Invalid JSON in ${primaryPath}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const { installed, missing } = countInstalledEvents(settings);
    if (settings && missing.length > 0) {
      issues.push(`Missing ReRoute hooks for: ${missing.join(", ")}`);
    }

    return {
      adapter: this.id,
      displayName: this.displayName,
      detected: this.detect(cwd),
      hooksInstalled: installed.length === 4,
      mcpConfigured: false,
      configPath: settings ? primaryPath : null,
      issues,
    };
  },

  parseHookEvent(eventName: string, payload: unknown, fallbackCwd: string): ParsedHookAction {
    if (!isRecord(payload)) {
      return {};
    }

    const sessionId = getString(payload, "session_id") ?? "default";
    const cwd = getString(payload, "cwd") ?? fallbackCwd;

    if (eventName === "UserPromptSubmit") {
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

    if (eventName === "PostToolUse" || eventName === "PostToolUseFailure") {
      const toolName = getString(payload, "tool_name") ?? "";
      const toolInput = isRecord(payload["tool_input"]) ? payload["tool_input"] : {};
      const isFailureEvent = eventName === "PostToolUseFailure";

      if (toolName === "Edit" || toolName === "Write" || toolName === "MultiEdit") {
        // Never touch content/new_string/old_string/edits — only the file path!
        const filePath = getString(toolInput, "file_path") ?? "";
        if (!filePath || isFailureEvent) {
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
            summary: `${toolName.toLowerCase()} ${path.basename(filePath)}`,
          },
        };
      }

      if (toolName === "Read" || toolName === "Grep" || toolName === "Glob") {
        if (isFailureEvent) {
          return { cwd };
        }
        const target =
          getString(toolInput, "file_path") ??
          getString(toolInput, "path") ??
          getString(toolInput, "pattern") ??
          "";
        return {
          cwd,
          event: {
            sessionId,
            agent: this.id,
            cwd,
            kind: toolName === "Read" ? "read" : "search",
            target,
          },
        };
      }

      if (toolName === "Bash") {
        const command = getString(toolInput, "command") ?? "";
        if (!command) {
          return { cwd };
        }
        const exitStatus = isFailureEvent
          ? 1
          : (extractExitCodeFromResponse(payload["tool_response"]) ?? 0);
        const errorText =
          isFailureEvent || exitStatus !== 0
            ? extractErrorSignature(extractErrorTextFromPayload(payload), 160)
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
            passed: !isFailureEvent && exitStatus === 0,
            ...(errorText ? { errorText } : {}),
          },
        };
      }

      return { cwd };
    }

    if (eventName === "Stop") {
      return {
        cwd,
        finalizeSessionId: sessionId,
      };
    }

    return { cwd };
  },

  formatRecallOutput(eventName: string, matches: readonly MatchResult[]): string | null {
    if (eventName !== "UserPromptSubmit" || matches.length === 0) {
      return null;
    }
    const advisory = formatRecallAdvisory(matches);
    if (!advisory) {
      return null;
    }
    return JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "UserPromptSubmit",
        additionalContext: advisory,
      },
    });
  },
};
