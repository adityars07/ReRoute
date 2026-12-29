# ReRoute

> **"Your agent shouldn't solve the same bug twice."**

A local procedural memory for coding agents. ReRoute saves the redacted steps behind a passing real test run in `.reroute/` and suggests them for similar tasks — aiming for the same success with fewer tool calls.

- **Local by default**: SQLite (`better-sqlite3`) + FTS5 in `.reroute/`. No account, no cloud, no telemetry.
- **Strict verification**: Auto-saves *only* when a real test suite passes after the last file edit. Manual and MCP saves stay marked `unverified`.
- **Safe by design**: Never stores file contents. Redacts secrets idempotently before writing and exporting. Never executes saved commands. Weak matches return nothing.
- **Non-blocking**: Hook errors never block your coding agent. `reroute init` preserves existing configs and creates backups.
- **Cross-platform**: Linux, macOS, and Windows (Node.js ≥ 22, strict TypeScript, ESM).

## Monorepo Architecture (pnpm workspaces)

- `packages/core` — Storage (`better-sqlite3` + FTS5), Zod schemas, secret redaction, test detector, capture engine, hybrid matcher, optional Transformers.js embeddings
- `packages/adapters` — Claude Code, OpenAI Codex CLI, Cursor, GitHub Copilot CLI, Gemini CLI, OpenCode
- `packages/mcp` — Official MCP SDK stdio server (`recall_route`, `save_route`, `record_outcome`)
- `packages/cli` — **Published as `@adityars/reroute`** (`commander`, bundled via `tsup`, includes built dashboard SPA)
- `apps/dashboard` — Local Hono API + React/Vite/Tailwind v4 dashboard (`127.0.0.1` only)
- `apps/web` — React/Vite/Tailwind v4 landing page and docs

## Quick Start

```bash
# Install workspace dependencies
pnpm install

# Build all packages and apps (bundles dashboard into packages/cli/dist/dashboard)
pnpm run build

# Run full checks
pnpm run typecheck && pnpm run lint && pnpm test && pnpm run bench && pnpm run demo

# Configure a coding agent safely
reroute init --agent claude-code
reroute doctor

# Open the local dashboard
reroute dashboard --port 4141
```

## Supported Agents

See [docs/support-matrix.md](docs/support-matrix.md) for exact config paths and honest live-test status. All 6 adapters are currently **fixture-tested** (not live-tested against real binaries yet).

## Privacy & Security

See [docs/privacy-and-security.md](docs/privacy-and-security.md).

## License

MIT
