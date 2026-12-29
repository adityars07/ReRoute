import { serve } from "@hono/node-server";
import type { ReRouteConfig, SqliteDatabase } from "@reroute/core";
import { createDashboardApp } from "./app.js";

export { createDashboardApp } from "./app.js";
export type { DashboardAppOptions } from "./app.js";

export interface DashboardServerHandle {
  url: string;
  port: number;
  close: () => Promise<void>;
}

export async function startDashboardServer(options: {
  db: SqliteDatabase;
  cwd: string;
  staticDir: string;
  port?: number;
  config?: ReRouteConfig;
}): Promise<DashboardServerHandle> {
  const app = createDashboardApp(options);
  const requestedPort = options.port ?? 4141;

  const server = serve({
    fetch: app.fetch,
    hostname: "127.0.0.1",
    port: requestedPort,
  });

  await new Promise<void>((resolve, reject) => {
    server.once("listening", () => {
      resolve();
    });
    server.once("error", reject);
  });

  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : requestedPort;

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    },
  };
}
