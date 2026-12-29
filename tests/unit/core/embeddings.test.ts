import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG,
  RouteMatcher,
  RouteRepository,
  cosineSimilarity,
  createOptionalEmbeddingProvider,
  decodeVector,
  encodeVector,
  openDatabase,
  trigramSimilarity,
  type EmbeddingProvider,
} from "@reroute/core";

describe("Phase 5 embeddings & hybrid matching", () => {
  let closeDb: () => void;
  let routes: RouteRepository;

  beforeEach(() => {
    const handle = openDatabase({ dbPath: ":memory:" });
    closeDb = handle.close;
    routes = new RouteRepository(handle.db);
  });

  afterEach(() => {
    closeDb();
  });

  it("encodes/decodes Float32Array vectors losslessly and computes similarity", () => {
    const decoded = decodeVector(encodeVector(new Float32Array([1, 2, 3, 4])));
    expect(Array.from(decoded)).toEqual([1, 2, 3, 4]);
    expect(cosineSimilarity(new Float32Array([1, 0]), new Float32Array([1, 0]))).toBeCloseTo(1, 5);
    expect(trigramSimilarity("auth_refresh", "auth_refreh")).toBeGreaterThan(0.5);
  });

  it("returns null gracefully when Transformers.js embeddings are disabled", async () => {
    expect(await createOptionalEmbeddingProvider(DEFAULT_CONFIG)).toBeNull();
  });

  it("blends semantic embeddings in matchHybrid and suppresses weak matches", async () => {
    const route = routes.create({
      title: "Release hanging PostgreSQL client on error",
      problemSummary: "Pool exhausts connections when query throws",
      repoKey: "repo1",
      status: "verified",
      source: "auto",
      steps: [{ kind: "edit", target: "src/db/pool.ts", summary: "release in finally" }],
    });
    routes.updateEmbedding(route.id, encodeVector(new Float32Array([0.9, 0.1, 0.0])));

    const mockProvider: EmbeddingProvider = {
      name: "mock",
      embed: (text) =>
        Promise.resolve(
          text.includes("leaked") ? new Float32Array([0.92, 0.08, 0.0]) : new Float32Array([0.0, 0.0, 1.0]),
        ),
    };

    const matcher = new RouteMatcher(routes, {
      ...DEFAULT_CONFIG,
      minScore: 0.3,
      embeddings: { enabled: true, model: "mock", weight: 0.6 },
    });

    const hit = await matcher.matchHybrid({ query: "leaked sql handles stall server", repoKey: "repo1" }, mockProvider);
    expect(hit).toHaveLength(1);
    expect(hit[0]?.breakdown.embeddingScore).toBeGreaterThan(0.9);
    expect(await matcher.matchHybrid({ query: "css flexbox center", repoKey: "repo1" }, mockProvider)).toEqual([]);
  });
});
