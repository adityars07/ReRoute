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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getString(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key];
  return typeof val === "string" ? val : undefined;
}

function hooksFilePath(cwd: string, global: boolean): string {
  return global
    ? path.join(os.homedir(), ".copilot", "hooks", "reroute.json")
    : path.join(cwd, ".github", "hooks", "reroute.json");
}

function buildCopilotHooksJson(commandPrefix: string): Record<string, unknown> {
  const entry = (event: string, matcher?: string): Record<string, unknown> => {
    const cmd = `${commandPrefix} hook copilot ${event}`;
    return {
      type: "command",
      ...(matcher ? { matcher } : {}),
      bash: cmd,
      powershell: cmd,
    };
  };

  return {
    version: 1,
    hooks: {
      userPromptSubmitted: [entry("userPromptSubmitted")],
      postToolUse: [entry("postToolUse", "bash|edit|write|create|view|read|grep|search")],
      sessionEnd: [entry("sessionEnd")],
    },
  };
}

export const copilotAdapter: AgentAdapter = {
  id: "copilot",
  displayName: "GitHub Copilot CLI",
  supportMode: "automatic",
  docsUrl: "https://docs.github.com/en/copilot/reference/hooks-configuration",
  liveTested: false,

  detect(cwd: string): boolean {
    return (
      existsSync(path.join(cwd, ".github", "hooks")) ||
      existsSync(path.join(cwd, ".github")) ||
      existsSync(path.join(os.homedir(), ".copilot"))
    );
  },

  getConfigPath(cwd: string, global: boolean): string {
    return hooksFilePath(cwd, global);
  },

  install(options: InstallOptions): InstallResult {
    const filePath = this.getConfigPath(options.cwd, options.global);
    // Dedicated reroute.json leaves every other hook file in .github/hooks/ untouched.
    const config = buildCopilotHooksJson(options.commandPrefix);
    const { backupPath } = writeJsonWithBackup(filePath, config, options.dryRun);

    return {
      adapter: this.id,
      filesModified: options.dryRun ? [] : [filePath],
      changes: [
        "Configured userPromptSubmitted, postToolUse, and sessionEnd in dedicated reroute.json",
        "Included both bash and powershell entries for cross-platform compatibility",
      ],
      notes: [
        "Run `copilot mcp add reroute -- reroute mcp` (or add via `/mcp add`) to enable MCP recall_route/record_outcome.",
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
    let json: Record<string, unknown> | null = null;
    try {
      json = readJsonFile(targetPath);
    } catch (error) {
      issues.push(
        `Invalid JSON in ${targetPath}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const hooks = json && isRecord(json["hooks"]) ? json["hooks"] : null;
    const required = ["userPromptSubmitted", "postToolUse", "sessionEnd"];
    const missing = required.filter(
      (ev) => !hooks || !Array.isArray(hooks[ev]) || (hooks[ev] as unknown[]).length === 0,
    );
    if (json && missing.length > 0) {
      issues.push(`Missing ReRoute hooks for: ${missing.join(", ")}`);
    }

    return {
      adapter: this.id,
      displayName: this.displayName,
      detected: this.detect(cwd),
      hooksInstalled: Boolean(json) && missing.length === 0,
      mcpConfigured: false,
      configPath: json ? targetPath : null,
      issues,
    };
  },

  parseHookEvent(eventName: string, payload: unknown, fallbackCwd: string): ParsedHookAction {
    if (!isRecord(payload)) {
      return {};
    }

    const sessionId =
      getString(payload, "sessionId") ?? getString(payload, "session_id") ?? "copilot-default";
    const cwd = getString(payload, "cwd") ?? fallbackCwd;

    if (eventName === "userPromptSubmitted" || eventName === "UserPromptSubmit") {
      const prompt = getString(payload, "prompt") ?? "";
      const summary = sanitizeText(prompt, 500);
      return {
        cwd,
        ...(summary ? { recallQuery: summary } : {}),
        event: { sessionId, agent: this.id, cwd, kind: "prompt", summary },
      };
    }

    if (eventName === "postToolUse" || eventName === "PostToolUse") {
      const toolName = (
        getString(payload, "toolName") ??
        getString(payload, "tool_name") ??
        ""
      ).toLowerCase();
      const args = isRecord(payload["toolArgs"])
        ? payload["toolArgs"]
        : isRecord(payload["tool_input"])
          ? payload["tool_input"]
          : {};
      const result = isRecord(payload["result"])
        ? payload["result"]
        : isRecord(payload["tool_response"])
          ? payload["tool_response"]
          : {};

      if (toolName.includes("bash") || toolName.includes("shell") || toolName.includes("powershell")) {
        const command = getString(args, "command") ?? getString(args, "cmd") ?? "";
        if (!command) {
          return { cwd };
        }
        const successFlag = result["success"];
        const exitRaw = result["exitCode"] ?? result["exit_code"];
        const exitStatus =
          typeof exitRaw === "number" && Number.isFinite(exitRaw)
            ? exitRaw
            : successFlag === false
              ? 1
              : 0;
        const passed = exitStatus === 0 && successFlag !== false;
        const errText = !passed
          ? extractErrorSignature(
              getString(result, "error") ?? getString(result, "stderr") ?? getString(result, "output"),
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
            passed,
            ...(errText ? { errorText: errText } : {}),
          },
        };
      }

      if (toolName.includes("edit") || toolName.includes("write") || toolName.includes("create")) {
        const filePath =
          getString(args, "path") ?? getString(args, "file_path") ?? getString(args, "filePath") ?? "";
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

      if (toolName.includes("view") || toolName.includes("read") || toolName.includes("grep") || toolName.includes("search")) {
        const target =
          getString(args, "path") ?? getString(args, "file_path") ?? getString(args, "pattern") ?? "";
        return {
          cwd,
          event: {
            sessionId,
            agent: this.id,
            cwd,
            kind: toolName.includes("view") || toolName.includes("read") ? "read" : "search",
            target,
          },
        };
      }

      return { cwd };
    }

    if (eventName === "sessionEnd" || eventName === "SessionEnd") {
      return { cwd, finalizeSessionId: sessionId };
    }

    return { cwd };
  },

  formatRecallOutput(eventName: string, matches: readonly MatchResult[]): string | null {
    if (
      (eventName !== "userPromptSubmitted" && eventName !== "UserPromptSubmit") ||
      matches.length === 0
    ) {
      return null;
    }
    const advisory = formatRecallAdvisory(matches);
    return advisory ? JSON.stringify({ additionalContext: advisory }) : null;
  },
};
