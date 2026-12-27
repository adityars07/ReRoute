import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractErrorSignature, sanitizeText } from "../core/redaction.js";
import type { MatchResult } from "../core/types.js";
import {
  readJsonFile,
  readTextFile,
  writeJsonWithBackup,
  writeTextWithBackup,
} from "./config-merge.js";
import {
  formatRecallAdvisory,
  type AdapterDoctorResult,
  type AgentAdapter,
  type InstallOptions,
  type InstallResult,
  type ParsedHookAction,
} from "./types.js";

const HOOK_MARKER = "hook codex ";
const MCP_SECTION_HEADER = "[mcp_servers.reroute]";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getString(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key];
  return typeof val === "string" ? val : undefined;
}

function codexHome(global: boolean, cwd: string): string {
  if (!global) {
    return path.join(cwd, ".codex");
  }
  const override = process.env["CODEX_HOME"]?.trim();
  return override || path.join(os.homedir(), ".codex");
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

function mergeCodexHooks(
  existing: Record<string, unknown>,
  commandPrefix: string,
): { merged: Record<string, unknown>; changes: string[] } {
  const merged: Record<string, unknown> = { ...existing };
  const existingHooks = isRecord(existing["hooks"]) ? { ...existing["hooks"] } : {};
  const cmd = (event: string): string => `${commandPrefix} hook codex ${event}`;

  const desired: Record<string, Array<Record<string, unknown>>> = {
    UserPromptSubmit: [
      {
        matcher: ".*",
        hooks: [{ type: "command", command: cmd("UserPromptSubmit") }],
      },
    ],
    PostToolUse: [
      {
        matcher: ".*",
        hooks: [{ type: "command", command: cmd("PostToolUse") }],
      },
    ],
    Stop: [
      {
        hooks: [{ type: "command", command: cmd("Stop") }],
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
    changes.push(`Configured ${eventName} in hooks.json`);
  }

  merged["hooks"] = existingHooks;
  return { merged, changes };
}

/**
 * Safely merge `[mcp_servers.reroute]` into Codex's config.toml without altering
 * any other TOML table, key, or user comment.
 */
export function mergeCodexConfigToml(
  existing: string,
  commandPrefix: string,
): { content: string; changed: boolean } {
  const useNode = commandPrefix.startsWith("node ");
  const entryPath = useNode
    ? commandPrefix.replace(/^node\s+"?/, "").replace(/"$/, "")
    : "";
  const section = useNode
    ? `${MCP_SECTION_HEADER}\ncommand = "node"\nargs = [${JSON.stringify(entryPath)}, "mcp"]\n`
    : `${MCP_SECTION_HEADER}\ncommand = "reroute"\nargs = ["mcp"]\n`;

  const sectionRegex = /^\[mcp_servers\.reroute\][\s\S]*?(?=^\[|\s*$)/m;
  if (sectionRegex.test(existing)) {
    const updated = existing.replace(sectionRegex, section.trimEnd());
    return { content: updated.endsWith("\n") ? updated : `${updated}\n`, changed: updated !== existing };
  }

  const trimmed = existing.trimEnd();
  const content = trimmed ? `${trimmed}\n\n${section}` : section;
  return { content, changed: true };
}

function extractPatchFilePaths(input: Record<string, unknown>): string[] {
  const direct = getString(input, "file_path") ?? getString(input, "path");
  if (direct) {
    return [direct];
  }
  const files = input["files"];
  if (Array.isArray(files)) {
    return files.filter((f): f is string => typeof f === "string" && f.length > 0).slice(0, 5);
  }
  return [];
}

export const codexAdapter: AgentAdapter = {
  id: "codex",
  displayName: "OpenAI Codex CLI",
  supportMode: "automatic",
  docsUrl: "https://developers.openai.com/codex/hooks",
  liveTested: false,

  detect(cwd: string): boolean {
    return existsSync(codexHome(false, cwd)) || existsSync(codexHome(true, cwd));
  },

  getConfigPath(cwd: string, global: boolean): string {
    return path.join(codexHome(global, cwd), "hooks.json");
  },

  install(options: InstallOptions): InstallResult {
    const hooksPath = this.getConfigPath(options.cwd, options.global);
    const tomlPath = path.join(codexHome(options.global, options.cwd), "config.toml");

    const existingHooks = readJsonFile(hooksPath) ?? {};
    const { merged, changes } = mergeCodexHooks(existingHooks, options.commandPrefix);
    writeJsonWithBackup(hooksPath, merged, options.dryRun);

    const existingToml = readTextFile(tomlPath) ?? "";
    const tomlMerge = mergeCodexConfigToml(existingToml, options.commandPrefix);
    if (tomlMerge.changed) {
      writeTextWithBackup(tomlPath, tomlMerge.content, options.dryRun);
      changes.push("Configured [mcp_servers.reroute] in config.toml");
    }

    return {
      adapter: this.id,
      filesModified: options.dryRun ? [] : [hooksPath, ...(tomlMerge.changed ? [tomlPath] : [])],
      changes,
      notes: [
        "Run `/hooks` inside Codex CLI to review and trust local ReRoute hooks.",
        ...(options.dryRun ? ["Dry run: no files written."] : []),
      ],
      skipped: false,
    };
  },

  doctor(cwd: string, global = false): AdapterDoctorResult {
    const localHooks = this.getConfigPath(cwd, false);
    const globalHooks = this.getConfigPath(cwd, true);
    const hooksPath = global ? globalHooks : existsSync(localHooks) ? localHooks : globalHooks;
    const tomlPath = path.join(path.dirname(hooksPath), "config.toml");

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
    const required = ["UserPromptSubmit", "PostToolUse", "Stop"];
    const missing = required.filter((ev) => {
      const arr = hooksObj && Array.isArray(hooksObj[ev]) ? (hooksObj[ev] as unknown[]) : [];
      return !arr.some(isReRouteGroup);
    });

    if (hooksJson && missing.length > 0) {
      issues.push(`Missing ReRoute hooks for: ${missing.join(", ")}`);
    }

    const tomlContent = readTextFile(tomlPath) ?? "";
    const mcpConfigured = tomlContent.includes(MCP_SECTION_HEADER);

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
      getString(payload, "session_id") ?? getString(payload, "sessionId") ?? "codex-default";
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

    if (eventName === "PostToolUse") {
      const toolName = (getString(payload, "tool_name") ?? getString(payload, "toolName") ?? "").toLowerCase();
      const input = isRecord(payload["tool_input"])
        ? payload["tool_input"]
        : isRecord(payload["toolInput"])
          ? payload["toolInput"]
          : {};
      const output = payload["tool_response"] ?? payload["toolOutput"] ?? payload["output"];

      if (toolName.includes("bash") || toolName.includes("shell") || toolName.includes("exec")) {
        const command = getString(input, "command") ?? getString(input, "cmd") ?? "";
        if (!command) {
          return { cwd };
        }
        let exitStatus = 0;
        let errText: string | undefined;
        if (isRecord(output)) {
          const code = output["exit_code"] ?? output["exitCode"] ?? output["code"];
          if (typeof code === "number" && Number.isFinite(code)) {
            exitStatus = code;
          } else if (output["is_error"] === true || output["error"] !== undefined) {
            exitStatus = 1;
          }
          if (exitStatus !== 0) {
            errText = extractErrorSignature(
              getString(output, "stderr") ?? getString(output, "error") ?? getString(output, "stdout"),
              160,
            );
          }
        }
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

      if (toolName.includes("edit") || toolName.includes("write") || toolName.includes("patch")) {
        // Never touch patch/diff/content fields — only file path metadata!
        const paths = extractPatchFilePaths(input);
        const firstPath = paths[0];
        if (!firstPath) {
          return { cwd };
        }
        return {
          cwd,
          event: {
            sessionId,
            agent: this.id,
            cwd,
            kind: "edit",
            target: firstPath,
            summary: `edit ${path.basename(firstPath)}`,
          },
        };
      }

      if (toolName.includes("read") || toolName.includes("view") || toolName.includes("grep") || toolName.includes("search")) {
        const target =
          getString(input, "file_path") ??
          getString(input, "path") ??
          getString(input, "pattern") ??
          "";
        return {
          cwd,
          event: {
            sessionId,
            agent: this.id,
            cwd,
            kind: toolName.includes("read") || toolName.includes("view") ? "read" : "search",
            target,
          },
        };
      }

      return { cwd };
    }

    if (eventName === "Stop") {
      return { cwd, finalizeSessionId: sessionId };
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
    return JSON.stringify({ additionalContext: advisory });
  },
};
