import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../../src/core/config.js";
import { RouteMatcher } from "../../../src/core/matching/matcher.js";
import { openDatabase } from "../../../src/core/storage/db.js";
import { RouteRepository } from "../../../src/core/storage/route-repo.js";
import { buildExportBundle, importExportBundle } from "../../../src/core/transfer.js";

describe("storage, matching, and transfer", () => {
  let closeDb: () => void;
  let routes: RouteRepository;
  let matcher: RouteMatcher;

  beforeEach(() => {
    const handle = openDatabase({ dbPath: ":memory:" });
    closeDb = handle.close;
    routes = new RouteRepository(handle.db);
    matcher = new RouteMatcher(routes, DEFAULT_CONFIG);
  });

  afterEach(() => {
    closeDb();
  });

  it("matches relevant routes and returns empty array for weak/unrelated queries", () => {
    routes.create({
      title: "Fix SQLite FTS5 syntax error on punctuation",
      problemSummary: "Quotes and colons in search query break FTS5 MATCH expression",
      errorSignature: "Error: fts5: syntax error near ':'",
      repoKey: "repoA",
      status: "verified",
      source: "auto",
      agent: "claude-code",
      testCommandLabel: "vitest run",
      steps: [
        { kind: "edit", target: "src/core/matching/keyword.ts", summary: "quote sanitized tokens" },
        { kind: "test", target: "vitest run", summary: "passed", exitStatus: 0 },
      ],
    });

    const strong = matcher.match({
      query: "SQLite FTS5 syntax error when query contains colons",
      repoKey: "repoA",
    });
    expect(strong.length).toBe(1);
    expect(strong[0]?.score).toBeGreaterThanOrEqual(DEFAULT_CONFIG.minScore);

    const unrelated = matcher.match({
      query: "Configure Kubernetes ingress TLS certificate rotation",
      repoKey: "repoA",
    });
    expect(unrelated).toEqual([]);
  });

  it("ranks verified routes above unverified and demotes repeatedly failing routes to stale", () => {
    const verified = routes.create({
      title: "Handle expired OAuth refresh token retry",
      problemSummary: "OAuth refresh token fails with 401 when retrying concurrently",
      repoKey: "repoA",
      status: "verified",
      source: "auto",
      steps: [{ kind: "edit", target: "src/oauth.ts", summary: "single-flight refresh lock" }],
    });
    const unverified = routes.create({
      title: "Handle expired OAuth refresh token retry",
      problemSummary: "OAuth refresh token fails with 401 when retrying concurrently",
      repoKey: "repoA",
      status: "unverified",
      source: "manual",
      steps: [{ kind: "edit", target: "src/oauth.ts", summary: "add retry" }],
    });

    const first = matcher.match({ query: "OAuth refresh token 401 retry", repoKey: "repoA" });
    expect(first[0]?.route.id).toBe(verified.id);
    expect(first[1]?.route.id).toBe(unverified.id);

    // Record 3 failures against verified route -> marked stale
    routes.recordOutcome(verified.id, "failure");
    routes.recordOutcome(verified.id, "failure");
    routes.recordOutcome(verified.id, "failure");
    expect(routes.getById(verified.id)?.status).toBe("stale");
  });

  it("redacts exports and marks imported routes unverified while skipping duplicates", () => {
    routes.create({
      id: "rt_export_1",
      title: "Fix webhook signature mismatch",
      problemSummary: "Compare raw body buffer instead of parsed JSON",
      repoKey: "repoA",
      status: "verified",
      source: "auto",
      steps: [{ kind: "note", target: "", summary: "avoid exposing whsec=abc123secretvalue" }],
    });

    const bundle = buildExportBundle(routes);
    expect(JSON.stringify(bundle)).not.toContain("abc123secretvalue");

    // Duplicate skipped
    const dupSummary = importExportBundle(routes, bundle);
    expect(dupSummary.skippedDuplicates).toBe(1);
    expect(dupSummary.imported).toBe(0);

    // Fresh DB import marks status unverified & source import
    const other = openDatabase({ dbPath: ":memory:" });
    try {
      const otherRepo = new RouteRepository(other.db);
      const summary = importExportBundle(otherRepo, bundle);
      expect(summary.imported).toBe(1);
      const imported = otherRepo.getById("rt_export_1");
      expect(imported?.status).toBe("unverified");
      expect(imported?.source).toBe("import");
    } finally {
      other.close();
    }
  });
});
