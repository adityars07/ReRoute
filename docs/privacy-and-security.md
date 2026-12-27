# Privacy & Security Model

ReRoute is built around strict local-first, defense-in-depth invariants:

1. **Local by default**: SQLite database stored locally in your platform data directory (`%LOCALAPPDATA%\reroute`, `~/Library/Application Support/reroute`, or `~/.local/share/reroute`). Override with `REROUTE_HOME`. Zero accounts, zero cloud calls, zero telemetry.
2. **Never stores file contents**: Adapters strictly ignore `content`, `new_string`, `old_string`, `patch`, `diff`, `edits`, and raw stdout dumps. Only normalized relative paths, step kinds, redacted display labels, and bounded error signatures are stored.
3. **Secret redaction before write and export**: Every persisted and exported string passes through `src/core/redaction.ts`, scrubbing API key prefixes (`sk-`, `sk-ant-`, `ghp_`, `github_pat_`, `AKIA`, `AIza`, `xox*`, `sk_live_`, `whsec_`, `npm_`, `hf_`, `SG.`), JWTs, PEM private key blocks, `Authorization` headers, URL credentials, `KEY=value` secret assignments, CLI flags, and high-entropy opaque tokens.
4. **Never executes saved commands**: Stored `testCommandLabel` values are inert display text only. No recalled field is ever passed to `child_process`, `eval`, or a shell.
5. **Verified auto-save rule**: Routes are auto-saved as `verified` only when a **real** test command passes strictly **after** the last file edit with no subsequent failure. Spoofed commands (`|| true`, `; exit 0`, `echo "npm test passed"`, watch mode, `--help`, `--list`) are rejected. Manual CLI and MCP saves are always marked `unverified`.
6. **Non-blocking hooks**: Hook invocations catch all errors, enforce timeouts, and always exit `0` so ReRoute can never stall or block your coding agent.
7. **Local-only web dashboard**: `reroute ui` binds strictly to `127.0.0.1`, sets strict `Content-Security-Policy` headers (`default-src 'self'`), makes zero external requests, renders all route text safely via `textContent`, and protects `DELETE` requests with `X-ReRoute-Local: 1`.
