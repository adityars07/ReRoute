import { startMcpStdioServer } from "../../mcp/server.js";

export async function runMcpCommand(): Promise<number> {
  await startMcpStdioServer();
  return 0;
}
