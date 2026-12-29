# Changelog

## 0.2.0 (unreleased — `feat/monorepo`)

- Migrated to **pnpm workspaces** monorepo: `packages/core`, `packages/adapters`, `packages/mcp`, `packages/cli`, `apps/dashboard`, `apps/web`.
- Switched storage to **`better-sqlite3`** + FTS5 (eliminating Node `ExperimentalWarning`) with **Zod** validation.
- Switched default data directory to **`.reroute/`** (git root `.reroute/`, falling back to `~/.reroute/`, overridable via `REROUTE_HOME`).
- Migrated CLI to **Commander** and bundled `@adityars/reroute` + built React dashboard via **tsup**.
- Built **Hono** localhost-only API + **React/Vite/Tailwind CSS v4** dashboard (Saved Routes, Route Detail, Agents, Docs, Settings) with black/`#5eead4` teal/amber design system.
- Built **apps/web** landing page and documentation site with honest support matrix.
- Added Playwright E2E configuration and smoke specs.

## 0.1.0 (staged on npm)

- Initial single-package implementation with core, CLI, MCP server, 6 fixture-tested adapters, offline dashboard, benchmarks, demo, CI, and npm Trusted Publishing (`release.yml`).
