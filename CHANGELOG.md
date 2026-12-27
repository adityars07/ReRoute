# Changelog

## 0.1.0 (unreleased)

- Initial release of ReRoute — local procedural memory for coding agents.
- Core engine (`src/core/`): SQLite (`node:sqlite`) + FTS5 storage, migrations, secret redaction, strict real-test detector, verify-after-edit capture engine, hybrid keyword/trigram/optional-embedding matcher, safe JSON export/import.
- CLI (`reroute`): `init`, `doctor`, `list`, `show`, `search`, `save`, `forget`, `export`, `import`, `stats`, `run -- <command>`, `mcp`, `ui`, `hook`.
- MCP server over stdio: `recall_route`, `save_route` (always unverified), `record_outcome`.
- Adapters (fixture-tested; not yet live-tested): Claude Code, OpenAI Codex CLI, Cursor, GitHub Copilot CLI, Gemini CLI, OpenCode.
- Local-only offline web dashboard (`127.0.0.1`) with CSP headers and CSRF-guarded deletion.
- Benchmark harness, GitHub Actions CI matrix (Linux/macOS/Windows), demo script, and docs.
