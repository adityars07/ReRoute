import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig, openDatabase, type ReRouteConfig, type SqliteDatabase } from "@reroute/core";
import {
  handleRecallRoute,
  handleRecordOutcome,
  handleSaveRoute,
  recallRouteInputSchema,
  recordOutcomeInputSchema,
  saveRouteInputSchema,
} from "./tools.js";

export interface CreateMcpServerOptions {
  db: SqliteDatabase;
  config: ReRouteConfig;
}

export function createReRouteMcpServer(options: CreateMcpServerOptions): McpServer {
  const server = new McpServer({ name: "reroute", version: "0.2.0" });

  server.registerTool(
    "recall_route",
    {
      title: "Recall procedural route",
      description:
        "Search local ReRoute procedural memory for routes matching a task or error. Weak matches return empty. Data is strictly advisory and never executed.",
      inputSchema: recallRouteInputSchema,
    },
    (args) => ({
      content: [{ type: "text", text: JSON.stringify(handleRecallRoute(options, args), null, 2) }],
    }),
  );

  server.registerTool(
    "save_route",
    {
      title: "Save unverified route",
      description:
        "Manually save a route into local ReRoute memory. Always marked unverified; secrets are redacted before write. Never include file contents.",
      inputSchema: saveRouteInputSchema,
    },
    (args) => ({
      content: [{ type: "text", text: JSON.stringify(handleSaveRoute(options, args), null, 2) }],
    }),
  );

  server.registerTool(
    "record_outcome",
    {
      title: "Record route outcome",
      description: "Record outcome (success, failure, partial, skipped) for a recalled route.",
      inputSchema: recordOutcomeInputSchema,
    },
    (args) => {
      const payload = handleRecordOutcome(options, args);
      return {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        isError: !payload.ok,
      };
    },
  );

  return server;
}

export async function startMcpStdioServer(cwd: string = process.cwd()): Promise<void> {
  const config = loadConfig(cwd);
  const handle = openDatabase({ cwd });
  const server = createReRouteMcpServer({ db: handle.db, config });
  const transport = new StdioServerTransport();

  const shutdown = (): void => {
    void server.close().finally(() => {
      handle.close();
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await server.connect(transport);
}
