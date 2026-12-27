import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CLI_BIN = path.resolve("dist/cli/index.js");

describe("MCP stdio server integration", () => {
  let homeDir: string;

  beforeEach(() => {
    homeDir = mkdtempSync(path.join(os.tmpdir(), "reroute-mcp-home-"));
  });

  afterEach(() => {
    rmSync(homeDir, { recursive: true, force: true });
  });

  it("exposes recall_route, save_route (unverified + redacted), and record_outcome over stdio", async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [CLI_BIN, "mcp"],
      env: { ...process.env, REROUTE_HOME: homeDir },
      stderr: "pipe",
    });

    const client = new Client({ name: "reroute-test-client", version: "1.0.0" });
    await client.connect(transport);

    try {
      const tools = await client.listTools();
      const names = tools.tools.map((t) => t.name).sort();
      expect(names).toEqual(["recall_route", "record_outcome", "save_route"]);

      // save_route MUST mark unverified and redact secrets
      const saveRes = await client.callTool({
        name: "save_route",
        arguments: {
          title: "Fix ESM import extension error in TypeScript NodeNext",
          problem_summary: "Missing .js extension on relative import fails with ERR_MODULE_NOT_FOUND token=sk-proj-abcdefghijklmnopqrstuvwxyz1234",
          steps: [
            { kind: "edit", target: "src/foo.ts", summary: "append .js extension to relative import" },
            { kind: "test", target: "npm test", summary: "passed", exit_status: 0 },
          ],
        },
      });
      const saveText = (saveRes.content as Array<{ text: string }>)[0]?.text ?? "{}";
      const saved = JSON.parse(saveText) as { id: string; status: string; source: string };
      expect(saved.status).toBe("unverified");
      expect(saved.source).toBe("manual");
      expect(saveText).not.toContain("sk-proj-");

      // recall_route hits strong match
      const hitRes = await client.callTool({
        name: "recall_route",
        arguments: { query: "ESM ERR_MODULE_NOT_FOUND missing .js extension NodeNext" },
      });
      const hitJson = JSON.parse(
        (hitRes.content as Array<{ text: string }>)[0]?.text ?? "{}",
      ) as { count: number; matches: Array<{ id: string; advisory_only: boolean; problem_summary: string }> };
      expect(hitJson.count).toBe(1);
      expect(hitJson.matches[0]?.id).toBe(saved.id);
      expect(hitJson.matches[0]?.advisory_only).toBe(true);
      expect(hitJson.matches[0]?.problem_summary).not.toContain("sk-proj-");

      // recall_route returns empty for weak/unrelated query
      const missRes = await client.callTool({
        name: "recall_route",
        arguments: { query: "Terraform AWS VPC subnet peering CIDR conflict" },
      });
      const missJson = JSON.parse(
        (missRes.content as Array<{ text: string }>)[0]?.text ?? "{}",
      ) as { count: number; matches: unknown[] };
      expect(missJson.count).toBe(0);
      expect(missJson.matches).toEqual([]);

      // record_outcome updates metrics
      const outRes = await client.callTool({
        name: "record_outcome",
        arguments: {
          route_id: saved.id,
          result: "success",
          tool_calls_saved_estimate: 6,
        },
      });
      const outJson = JSON.parse(
        (outRes.content as Array<{ text: string }>)[0]?.text ?? "{}",
      ) as { ok: boolean; outcome: { result: string; tool_calls_saved_estimate: number } };
      expect(outJson.ok).toBe(true);
      expect(outJson.outcome.result).toBe("success");
      expect(outJson.outcome.tool_calls_saved_estimate).toBe(6);

      // Unknown route returns isError: true
      const badOut = await client.callTool({
        name: "record_outcome",
        arguments: { route_id: "rt_does_not_exist", result: "failure" },
      });
      expect(badOut.isError).toBe(true);
    } finally {
      await client.close();
    }
  });
});
