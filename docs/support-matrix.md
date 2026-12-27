# Agent Support Matrix

ReRoute publishes honest support levels. **Fixture-tested** means verified against sanitized payloads matching the tool's official documented schema via automated unit and end-to-end tests. **Tested live** is marked **Yes** only after running against the actual installed agent binary end-to-end.

| Agent | Integration Mode | Config Files Managed | Automatic Capture | Automatic Recall | MCP Server (`reroute mcp`) | Tested Live | Official Docs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Claude Code** | Automatic + MCP | `.claude/settings.json` (or `~/.claude/settings.json`) | Yes (`PostToolUse`, `PostToolUseFailure`, `Stop`) | Yes (`UserPromptSubmit` → `hookSpecificOutput.additionalContext`) | Yes (manual add) | **No** (fixture-tested) | [Hooks Reference](https://code.claude.com/docs/en/hooks) |
| **OpenAI Codex CLI** | Automatic + MCP | `.codex/hooks.json` + `.codex/config.toml` (or `$CODEX_HOME`) | Yes (`PostToolUse`, `Stop`) | Yes (`UserPromptSubmit` → `additionalContext`) | Yes (merged into `config.toml`) | **No** (fixture-tested) | [Codex Hooks](https://developers.openai.com/codex/hooks) |
| **Cursor** | Automatic + MCP | `.cursor/hooks.json` + `.cursor/mcp.json` (or `~/.cursor`) | Yes (`afterFileEdit`, `afterShellExecution`, `stop`) | Partial (`beforeSubmitPrompt` advisory; prefer MCP `recall_route`) | Yes (merged into `mcp.json`) | **No** (fixture-tested) | [Cursor Hooks](https://cursor.com/docs/agent/hooks) |
| **GitHub Copilot CLI** | Automatic + MCP | `.github/hooks/reroute.json` (or `~/.copilot/hooks/reroute.json`) | Yes (`postToolUse`, `sessionEnd`) | Partial (`userPromptSubmitted` advisory; prefer MCP `recall_route`) | Yes (via `copilot mcp add`) | **No** (fixture-tested) | [Copilot Hooks](https://docs.github.com/en/copilot/reference/hooks-configuration) |
| **Gemini CLI** | Automatic + MCP | `.gemini/settings.json` (or `~/.gemini/settings.json`) | Yes (`AfterTool`, `AfterAgent`) | Yes (`BeforeAgent` → `hookSpecificOutput.additionalContext`) | Yes (merged into `settings.json`) | **No** (fixture-tested) | [Gemini CLI Hooks](https://geminicli.com/docs/hooks/) |
| **OpenCode** | Automatic + MCP | `.opencode/plugins/reroute.mjs` + `opencode.json` (JSONC untouched) | Yes (`tool.execute.after`, `session.idle`) | Partial (plugin captures; prefer MCP `recall_route`) | Yes (merged into `opencode.json`) | **No** (fixture-tested) | [OpenCode Plugins](https://opencode.ai/docs/plugins/) |
| **Any other agent** | Manual / MCP | None required | `reroute run -- <cmd>` | `reroute search` or MCP `recall_route` | Yes (`reroute mcp`) | N/A | — |

## Notes

- **Codex CLI**: After `reroute init --agent codex`, run `/hooks` inside Codex to review and trust local hooks.
- **OpenCode**: If `opencode.jsonc` exists, ReRoute leaves it untouched to preserve comments and prints the snippet to add manually.
- **All adapters**: ReRoute never overwrites unrelated settings, existing hooks, or existing MCP server entries. Backups are created before modifying existing files.
