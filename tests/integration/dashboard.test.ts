import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../src/core/config.js";
import { openDatabase } from "../../src/core/storage/db.js";
import { RouteRepository } from "../../src/core/storage/route-repo.js";
import { startDashboardServer, type DashboardServerHandle } from "../../src/dashboard/server.js";

describe("local web dashboard", () => {
  let closeDb: () => void;
  let routes: RouteRepository;
  let dash: DashboardServerHandle;

  beforeEach(async () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    closeDb = handle.close;
    routes = new RouteRepository(handle.db);
    dash = await startDashboardServer({ db: handle.db, config: DEFAULT_CONFIG, port: 0 });
  });

  afterEach(async () => {
    await dash.close();
    closeDb();
  });

  it("serves offline UI with CSP headers, API stats/search/export, and CSRF-guarded DELETE", async () => {
    expect(dash.url.startsWith("http://127.0.0.1:")).toBe(true);

    const created = routes.create({
      title: "Fix React hydration mismatch on formatted date",
      problemSummary: "Server UTC timezone differed from client locale",
      status: "verified",
      source: "auto",
      steps: [{ kind: "edit", target: "src/date.tsx", summary: "pin timezone to UTC" }],
    });

    const pageRes = await fetch(`${dash.url}/`);
    expect(pageRes.status).toBe(200);
    expect(pageRes.headers.get("content-security-policy")).toContain("default-src 'self'");
    const html = await pageRes.text();
    expect(html).not.toContain("https://");

    const statsRes = await fetch(`${dash.url}/api/stats`);
    const stats = (await statsRes.json()) as { totalRoutes: number; verifiedRoutes: number };
    expect(stats.totalRoutes).toBe(1);
    expect(stats.verifiedRoutes).toBe(1);

    const searchHit = await fetch(`${dash.url}/api/routes?q=hydration%20mismatch%20date`);
    const hitJson = (await searchHit.json()) as { routes: Array<{ id: string }> };
    expect(hitJson.routes).toHaveLength(1);

    const searchMiss = await fetch(`${dash.url}/api/routes?q=kubernetes%20helm%20chart`);
    const missJson = (await searchMiss.json()) as { routes: unknown[] };
    expect(missJson.routes).toEqual([]);

    const exportRes = await fetch(`${dash.url}/api/export`);
    expect(exportRes.status).toBe(200);
    expect(await exportRes.text()).toContain("reroute-export");

    // DELETE without X-ReRoute-Local header must be rejected (403)
    const blocked = await fetch(`${dash.url}/api/routes/${created.id}`, { method: "DELETE" });
    expect(blocked.status).toBe(403);

    // DELETE with header succeeds
    const deleted = await fetch(`${dash.url}/api/routes/${created.id}`, {
      method: "DELETE",
      headers: { "X-ReRoute-Local": "1" },
    });
    expect(deleted.status).toBe(200);
    expect(routes.list()).toHaveLength(0);
  });
});
