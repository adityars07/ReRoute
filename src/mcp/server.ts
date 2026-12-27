import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "../core/config.js";
import { openDatabase } from "../core/storage/db.js";
import type { ReRouteConfig } from "../core/types.js";
import type { DatabaseSync } from "node:sqlite";
import {
  handleRecallRoute,
  handleRecordOutcome,
  handleSaveRoute,
  recallRouteInputSchema,
  recordOutcomeInputSchema,
  saveRouteInputSchema,
} from "./tools.js";

const SERVER_NAME = "reroute";
const SERVER_VERSION = "0.1.0";

export interface CreateMcpServerOptions {
  db: DatabaseSync;
  config: ReRouteConfig;
}

export function createReRouteMcpServer(options: CreateMcpServerOptions): McpServer {
  const server = new McpServer({
    name: SERVER_NAME,
    version: SERVER_VERSION,
  });

  server.registerTool(
    "recall_route",
    {
      title: "Recall procedural route",
      description:
        "Search local ReRoute procedural memory for verified or unverified steps matching a task or error. Weak matches return an empty list. Returned data is strictly advisory and never executed.",
      inputSchema: recallRouteInputSchema,
    },
    (args) => {
      const payload = handleRecallRoute(options, args);
      return {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      };
    },
  );

  server.registerTool(
    "save_route",
    {
      title: "Save unverified route",
      description:
        "Manually save a route into local ReRoute memory. Manually saved routes are ALWAYS marked unverified and secrets are redacted before write. Never include file contents.",
      inputSchema: saveRouteInputSchema,
    },
    (args) => {
      const payload = handleSaveRoute(options, args);
      return {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      };
    },
  );

  server.registerTool(
    "record_outcome",
    {
      title: "Record route outcome",
      description:
        "Record whether a recalled route helped (success, failure, partial, skipped) and optionally estimate tool calls saved.",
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

/**
 * Start ReRoute's stdio MCP server. stdout is reserved strictly for JSON-RPC frames.
 */
export async function startMcpStdioServer(): Promise<void> {
  const config = loadConfig();
  const handle = openDatabase();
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
