import { readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DatabaseSync } from "node:sqlite";
import { RouteMatcher } from "../core/matching/matcher.js";
import { RouteRepository } from "../core/storage/route-repo.js";
import { buildExportBundle } from "../core/transfer.js";
import type { ReRouteConfig, RouteStatus } from "../core/types.js";

const ASSETS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "assets");

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

const VALID_STATUSES = new Set<RouteStatus>(["verified", "unverified", "stale"]);

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
  });
  res.end(`${JSON.stringify(body)}\n`);
}

function sendAsset(
  res: http.ServerResponse,
  fileName: string,
  contentType: string,
): void {
  const data = readFileSync(path.join(ASSETS_DIR, fileName));
  res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": contentType });
  res.end(data);
}

export interface DashboardServerHandle {
  server: http.Server;
  url: string;
  port: number;
  close: () => Promise<void>;
}

/**
 * Create a local-only HTTP dashboard strictly bound to 127.0.0.1.
 */
export async function startDashboardServer(options: {
  db: DatabaseSync;
  config: ReRouteConfig;
  port?: number;
}): Promise<DashboardServerHandle> {
  const routesRepo = new RouteRepository(options.db);
  const matcher = new RouteMatcher(routesRepo, options.config);

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    const method = req.method ?? "GET";
    const pathname = reqUrl.pathname;

    if (method === "GET" && pathname === "/") {
      sendAsset(res, "index.html", "text/html; charset=utf-8");
      return;
    }
    if (method === "GET" && pathname === "/styles.css") {
      sendAsset(res, "styles.css", "text/css; charset=utf-8");
      return;
    }
    if (method === "GET" && pathname === "/app.js") {
      sendAsset(res, "app.js", "text/javascript; charset=utf-8");
      return;
    }

    if (method === "GET" && pathname === "/api/stats") {
      sendJson(res, 200, routesRepo.getStats());
      return;
    }

    if (method === "GET" && pathname === "/api/export") {
      const bundle = buildExportBundle(routesRepo);
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="reroute-export.json"',
      });
      res.end(`${JSON.stringify(bundle, null, 2)}\n`);
      return;
    }

    if (method === "GET" && pathname === "/api/routes") {
      const q = reqUrl.searchParams.get("q")?.trim() ?? "";
      const statusRaw = reqUrl.searchParams.get("status")?.trim() ?? "";
      const statusFilter =
        statusRaw && VALID_STATUSES.has(statusRaw as RouteStatus)
          ? (statusRaw as RouteStatus)
          : undefined;

      if (q) {
        const matches = matcher.match({ query: q, limit: 30, minScore: options.config.minScore });
        const filtered = statusFilter
          ? matches.filter((m) => m.route.status === statusFilter)
          : matches;
        sendJson(res, 200, {
          routes: filtered.map((m) => ({ ...m.route, score: m.score })),
        });
        return;
      }

      const routes = routesRepo.list({
        ...(statusFilter ? { status: statusFilter } : {}),
        limit: 100,
      });
      sendJson(res, 200, { routes });
      return;
    }

    if (pathname.startsWith("/api/routes/")) {
      const id = decodeURIComponent(pathname.slice("/api/routes/".length));
      if (!id || id.includes("/")) {
        sendJson(res, 400, { error: "Invalid route ID" });
        return;
      }

      if (method === "GET") {
        const route = routesRepo.getById(id);
        if (!route) {
          sendJson(res, 404, { error: "Route not found" });
          return;
        }
        sendJson(res, 200, route);
        return;
      }

      if (method === "DELETE") {
        if (req.headers["x-reroute-local"] !== "1") {
          sendJson(res, 403, { error: "Missing X-ReRoute-Local header" });
          return;
        }
        const deleted = routesRepo.delete(id);
        sendJson(res, deleted ? 200 : 404, deleted ? { deleted: true, id } : { error: "Route not found" });
        return;
      }
    }

    sendJson(res, 404, { error: "Not found" });
  });

  const requestedPort = options.port ?? 4141;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(requestedPort, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : requestedPort;
  const url = `http://127.0.0.1:${port}`;

  return {
    server,
    url,
    port,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        });
      });
    },
  };
}
