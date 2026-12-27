# ReRoute

> **"Your agent shouldn't solve the same bug twice."**

A local procedural memory for coding agents. ReRoute saves the steps behind a passing test run and suggests them for similar tasks — same success, fewer tool calls.

- **Local by default**: SQLite + FTS5 on your machine. No account, no cloud, no telemetry.
- **Strict verification**: Auto-saves *only* when a real test suite passes after the last file edit. Manual and MCP saves are always marked `unverified`.
- **Safe by design**: Never stores file contents. Redacts secrets before writing and exporting. Never executes saved commands. Weak matches return nothing.
- **Non-blocking**: Hook errors never block your coding agent. `reroute init` preserves existing configs and creates backups.
- **Cross-platform**: Linux, macOS, and Windows (Node.js ≥ 22.13, strict TypeScript, ESM, zero native deps).

## Quick Start

```bash
# Configure detected coding agents safely (project-local by default; use --global for user scope)
reroute init --agent claude-code

# Verify Node, SQLite/FTS5, storage, and adapter health
reroute doctor

# Try the self-contained local demo
npm run build && npm run demo
```

## CLI Reference

| Command | Description |
| --- | --- |
| `reroute init [--agent <name\|all>] [--global] [--dry-run]` | Merge hooks/MCP config safely without overwriting existing entries |
| `reroute doctor [--agent <name>] [--json]` | Check runtime, SQLite/FTS5, storage, and adapter setup |
| `reroute list [--status verified\|unverified\|stale] [--repo] [--limit N]` | List saved routes |
| `reroute show <id> [--json]` | Show route details, steps, and outcome stats |
| `reroute search <query> [--min-score X] [--limit N] [--json]` | Search routes (returns nothing below threshold) |
| `reroute save --title "..." [--problem "..."] [--file p] [--step s]` | Save a manual route (always marked `unverified`) |
| `reroute forget <id> \| --all --yes` | Delete one or all routes |
| `reroute export [--out file.json] [--repo]` | Export redacted JSON bundle |
| `reroute import <file.json> [--dry-run]` | Validate, redact, and import routes (marked `unverified`) |
| `reroute stats [--repo] [--json]` | Show route counts, outcomes, and estimated tool calls saved |
| `reroute run -- <command...>` | Wrap a command and record real test outcomes |
| `reroute mcp` | Start stdio MCP server (`recall_route`, `save_route`, `record_outcome`) |
| `reroute ui [--port 4141]` | Launch offline local web dashboard (`127.0.0.1` only) |

## Supported Agents

See [docs/support-matrix.md](docs/support-matrix.md) for the complete, honest matrix including exact files and live-test status.

| Agent | Mode | Live Tested |
| --- | --- | --- |
| Claude Code | Automatic + MCP | No (fixture-tested) |
| OpenAI Codex CLI | Automatic + MCP | No (fixture-tested) |
| Cursor | Automatic + MCP | No (fixture-tested) |
| GitHub Copilot CLI | Automatic + MCP | No (fixture-tested) |
| Gemini CLI | Automatic + MCP | No (fixture-tested) |
| OpenCode | Automatic + MCP | No (fixture-tested) |
| Other tools | Manual / MCP (`reroute run`, `reroute mcp`) | N/A |

## Matching & Optional Local Embeddings

By default ReRoute uses SQLite FTS5 BM25 ranking blended with token overlap, character trigram similarity, repo-local boost, verification status weighting, and outcome history. Candidates scoring below `minScore` (default `0.35`) return empty results.

To enable optional local neural embeddings, install `@huggingface/transformers` separately and set `"embeddings": { "enabled": true }` in your ReRoute `config.json`. If unavailable or offline, ReRoute falls back cleanly to keyword matching.

## Benchmarks, Demo & Quality

```bash
npm run typecheck   # strict TypeScript check
npm run lint        # eslint strictTypeChecked
npm run build       # compile ESM + copy dashboard assets
npm test            # unit, MCP/dashboard integration, CLI & adapter e2e tests
npm run bench       # recall@1, recall@3, false-positive rate, latency
npm run demo        # isolated local end-to-end walkthrough
```

## Security & Privacy

See [docs/privacy-and-security.md](docs/privacy-and-security.md).

## License

MIT
