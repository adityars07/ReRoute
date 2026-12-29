import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CLI_BIN = path.resolve("packages/cli/dist/index.js");

describe("Phase 2 MCP stdio server integration", () => {
  let homeDir: string;

  beforeEach(() => {
    homeDir = mkdtempSync(path.join(os.tmpdir(), "reroute-mcp-p2-"));
  });

  afterEach(() => {
    rmSync(homeDir, { recursive: true, force: true });
  });

  it("exposes recall_route, save_route (unverified + redacted), and record_outcome", async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [CLI_BIN, "mcp"],
      env: { ...process.env, REROUTE_HOME: homeDir },
      stderr: "pipe",
    });

    const client = new Client({ name: "reroute-p2-test", version: "1.0.0" });
    await client.connect(transport);

    try {
      const tools = await client.listTools();
      expect(tools.tools.map((t) => t.name).sort()).toEqual([
        "recall_route",
        "record_outcome",
        "save_route",
      ]);

      const saveRes = await client.callTool({
        name: "save_route",
        arguments: {
          title: "Fix better-sqlite3 WAL busy timeout",
          problem_summary: "SQLITE_BUSY on concurrent hook write token=sk-proj-abcdefghijklmnopqrstuvwxyz1234",
          steps: [{ kind: "edit", target: "packages/core/src/storage/db.ts", summary: "enable busy_timeout" }],
        },
      });
      const saveText = (saveRes.content as Array<{ text: string }>)[0]?.text ?? "{}";
      const saved = JSON.parse(saveText) as { id: string; status: string };
      expect(saved.status).toBe("unverified");
      expect(saveText).not.toContain("sk-proj-");

      const hitRes = await client.callTool({
        name: "recall_route",
        arguments: { query: "better-sqlite3 SQLITE_BUSY busy timeout" },
      });
      const hitJson = JSON.parse((hitRes.content as Array<{ text: string }>)[0]?.text ?? "{}") as {
        count: number;
        matches: Array<{ id: string; advisory_only: boolean }>;
      };
      expect(hitJson.count).toBe(1);
      expect(hitJson.matches[0]?.id).toBe(saved.id);
      expect(hitJson.matches[0]?.advisory_only).toBe(true);

      const missRes = await client.callTool({
        name: "recall_route",
        arguments: { query: "Terraform AWS VPC subnet peering" },
      });
      expect(JSON.parse((missRes.content as Array<{ text: string }>)[0]?.text ?? "{}")).toEqual({
        count: 0,
        matches: [],
      });

      const outRes = await client.callTool({
        name: "record_outcome",
        arguments: { route_id: saved.id, result: "success", tool_calls_saved_estimate: 4 },
      });
      expect((JSON.parse((outRes.content as Array<{ text: string }>)[0]?.text ?? "{}") as { ok: boolean }).ok).toBe(true);
    } finally {
      await client.close();
    }
  });
});
