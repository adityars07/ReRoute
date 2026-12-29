import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { listAdapters } from "@reroute/adapters";
import {
  ReRouteConfigSchema,
  RouteMatcher,
  RouteRepository,
  buildExportBundle,
  getConfigPath,
  getDataDir,
  loadConfig,
  saveConfig,
  type ReRouteConfig,
  type RouteStatus,
  type SqliteDatabase,
} from "@reroute/core";
import { Hono } from "hono";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

const VALID_STATUSES = new Set<RouteStatus>(["verified", "unverified", "stale"]);

export interface DashboardAppOptions {
  db: SqliteDatabase;
  cwd: string;
  staticDir: string;
  config?: ReRouteConfig;
}

export function createDashboardApp(options: DashboardAppOptions): Hono {
  const app = new Hono();
  const routesRepo = new RouteRepository(options.db);
  let activeConfig: ReRouteConfig = options.config ?? loadConfig(options.cwd);

  // Strict security headers on every response (offline, no external scripts/frames).
  app.use("*", async (c, next) => {
    await next();
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; object-src 'none'; frame-ancestors 'none'",
    );
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Cache-Control", "no-store");
  });

  app.get("/api/meta", (c) => {
    const dataDir = getDataDir(options.cwd);
    const configPath = getConfigPath(options.cwd);
    return c.json({ dataDir, configPath });
  });

  app.get("/api/stats", (c) => {
    return c.json(routesRepo.getStats());
  });

  app.get("/api/routes", (c) => {
    const q = c.req.query("q")?.trim() ?? "";
    const statusRaw = c.req.query("status")?.trim() ?? "";
    const statusFilter =
      statusRaw && VALID_STATUSES.has(statusRaw as RouteStatus)
        ? (statusRaw as RouteStatus)
        : undefined;

    if (q) {
      const matcher = new RouteMatcher(routesRepo, activeConfig);
      const matches = matcher.match({ query: q, limit: 30, minScore: activeConfig.minScore });
      const filtered = statusFilter
        ? matches.filter((m) => m.route.status === statusFilter)
        : matches;
      return c.json({ routes: filtered.map((m) => ({ ...m.route, score: m.score })) });
    }

    const routes = routesRepo.list({
      ...(statusFilter ? { status: statusFilter } : {}),
      limit: 100,
    });
    return c.json({ routes });
  });

  app.get("/api/routes/:id", (c) => {
    const id = c.req.param("id");
    const route = routesRepo.getById(id);
    if (!route) return c.json({ error: "Route not found" }, 404);
    const outcomes = routesRepo.getOutcomes(id, 30);
    return c.json({ ...route, outcomes });
  });

  app.delete("/api/routes", (c) => {
    if (c.req.header("x-reroute-local") !== "1") {
      return c.json({ error: "Missing X-ReRoute-Local header" }, 403);
    }
    const deleted = routesRepo.deleteAll();
    return c.json({ deleted });
  });

  app.delete("/api/routes/:id", (c) => {
    if (c.req.header("x-reroute-local") !== "1") {
      return c.json({ error: "Missing X-ReRoute-Local header" }, 403);
    }
    const id = c.req.param("id");
    const deleted = routesRepo.delete(id);
    if (!deleted) return c.json({ error: "Route not found" }, 404);
    return c.json({ deleted: true, id });
  });

  app.get("/api/agents", (c) => {
    const checks = listAdapters().map((adapter) => {
      const doctor = adapter.doctor(options.cwd, false);
      return {
        ...doctor,
        supportMode: adapter.supportMode,
        liveTested: adapter.liveTested,
        docsUrl: adapter.docsUrl,
        initCommand: `reroute init --agent ${adapter.id}`,
      };
    });
    return c.json({ agents: checks });
  });

  app.get("/api/settings", (c) => {
    return c.json(activeConfig);
  });

  app.put("/api/settings", async (c) => {
    if (c.req.header("x-reroute-local") !== "1") {
      return c.json({ error: "Missing X-ReRoute-Local header" }, 403);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    const parsed = ReRouteConfigSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid config" }, 400);
    }
    activeConfig = parsed.data;
    saveConfig(activeConfig, options.cwd);
    return c.json(activeConfig);
  });

  app.get("/api/export", (c) => {
    const bundle = buildExportBundle(routesRepo);
    c.header("Content-Disposition", 'attachment; filename="reroute-export.json"');
    return c.json(bundle);
  });

  // Static SPA serving (strictly confined inside staticDir).
  app.get("*", (c) => {
    const reqPath = c.req.path === "/" ? "index.html" : c.req.path.replace(/^\/+/, "");
    const resolvedRoot = path.resolve(options.staticDir);
    const candidate = path.resolve(resolvedRoot, reqPath);
    if (!candidate.startsWith(resolvedRoot)) {
      return c.text("Forbidden", 403);
    }
    if (existsSync(candidate) && !candidate.endsWith(path.sep)) {
      const ext = path.extname(candidate).toLowerCase();
      const body = readFileSync(candidate);
      return new Response(body, {
        status: 200,
        headers: { "Content-Type": MIME[ext] ?? "application/octet-stream" },
      });
    }
    const fallback = path.join(resolvedRoot, "index.html");
    if (existsSync(fallback)) {
      return c.html(readFileSync(fallback, "utf8"));
    }
    return c.text("Dashboard assets not built. Run pnpm --filter @reroute/dashboard build.", 404);
  });

  return app;
}
