import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_CONFIG, RouteRepository, openDatabase } from "@reroute/core";
import { startDashboardServer, type DashboardServerHandle } from "@reroute/dashboard/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("Phase 5 Hono dashboard API & loopback server", () => {
  let tmpDir: string;
  let closeDb: () => void;
  let routes: RouteRepository;
  let dash: DashboardServerHandle;

  beforeEach(async () => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "reroute-dash-"));
    const handle = openDatabase({ dbPath: ":memory:" });
    closeDb = handle.close;
    routes = new RouteRepository(handle.db);
    dash = await startDashboardServer({
      db: handle.db,
      cwd: tmpDir,
      staticDir: path.resolve("apps/dashboard/dist/client"),
      port: 0,
      config: DEFAULT_CONFIG,
    });
  });

  afterEach(async () => {
    await dash.close();
    closeDb();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("binds to 127.0.0.1, serves CSP headers, routes/search/agents/settings/export, and guards mutations", async () => {
    expect(dash.url.startsWith("http://127.0.0.1:")).toBe(true);

    const created = routes.create({
      title: "Fix React hydration mismatch on dates",
      problemSummary: "UTC timezone mismatch between server and client",
      status: "verified",
      source: "auto",
      steps: [{ kind: "edit", target: "src/Date.tsx", summary: "pin UTC timezone" }],
    });

    const htmlRes = await fetch(`${dash.url}/`);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("content-security-policy")).toContain("default-src 'self'");

    const stats = (await (await fetch(`${dash.url}/api/stats`)).json()) as { totalRoutes: number };
    expect(stats.totalRoutes).toBe(1);

    const hit = (await (await fetch(`${dash.url}/api/routes?q=hydration%20mismatch`)).json()) as { routes: unknown[] };
    expect(hit.routes).toHaveLength(1);
    const miss = (await (await fetch(`${dash.url}/api/routes?q=kubernetes%20helm`)).json()) as { routes: unknown[] };
    expect(miss.routes).toEqual([]);

    const agents = (await (await fetch(`${dash.url}/api/agents`)).json()) as { agents: Array<{ liveTested: boolean }> };
    expect(agents.agents).toHaveLength(6);
    expect(agents.agents.every((a) => !a.liveTested)).toBe(true);

    const meta = (await (await fetch(`${dash.url}/api/meta`)).json()) as { dataDir: string };
    expect(meta.dataDir.length).toBeGreaterThan(0);

    // CSRF guard on DELETE (single & all) & PUT
    expect((await fetch(`${dash.url}/api/routes/${created.id}`, { method: "DELETE" })).status).toBe(403);
    expect((await fetch(`${dash.url}/api/routes`, { method: "DELETE" })).status).toBe(403);
    expect((await fetch(`${dash.url}/api/settings`, { method: "PUT", body: "{}" })).status).toBe(403);

    expect(
      (
        await fetch(`${dash.url}/api/routes/${created.id}`, {
          method: "DELETE",
          headers: { "X-ReRoute-Local": "1" },
        })
      ).status,
    ).toBe(200);
    expect(routes.list()).toHaveLength(0);

    routes.create({ title: "Temp", problemSummary: "Temp", status: "unverified", source: "manual", steps: [] });
    const delAll = await fetch(`${dash.url}/api/routes`, {
      method: "DELETE",
      headers: { "X-ReRoute-Local": "1" },
    });
    expect(delAll.status).toBe(200);
    expect(routes.list()).toHaveLength(0);
  });
});
