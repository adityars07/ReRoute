import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../../src/core/config.js";
import {
  cosineSimilarity,
  decodeVector,
  encodeVector,
  trigramSimilarity,
} from "../../../src/core/matching/cosine.js";
import {
  createOptionalEmbeddingProvider,
  type EmbeddingProvider,
} from "../../../src/core/matching/embeddings.js";
import { RouteMatcher } from "../../../src/core/matching/matcher.js";
import { openDatabase } from "../../../src/core/storage/db.js";
import { RouteRepository } from "../../../src/core/storage/route-repo.js";

describe("embeddings & hybrid matching", () => {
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

  it("computes cosine similarity, trigram similarity, and encodes/decodes Float32Array losslessly", () => {
    const a = new Float32Array([1, 2, 3, 4]);
    const decoded = decodeVector(encodeVector(a));
    expect(Array.from(decoded)).toEqual([1, 2, 3, 4]);

    expect(cosineSimilarity(new Float32Array([1, 0]), new Float32Array([1, 0]))).toBeCloseTo(1, 5);
    expect(cosineSimilarity(new Float32Array([1, 0]), new Float32Array([0, 1]))).toBeCloseTo(0, 5);
    expect(trigramSimilarity("auth_refresh", "auth_refreh")).toBeGreaterThan(0.5);
  });

  it("returns null gracefully when embeddings are disabled in config", async () => {
    const provider = await createOptionalEmbeddingProvider(DEFAULT_CONFIG);
    expect(provider).toBeNull();
  });

  it("blends semantic embeddings in matchHybrid and still filters weak matches", async () => {
    const route = routes.create({
      title: "Resolve hanging database connection pool",
      problemSummary: "Connections are never released on thrown query error",
      repoKey: "repo1",
      status: "verified",
      source: "auto",
      steps: [{ kind: "edit", target: "src/db/pool.ts", summary: "release in finally block" }],
    });
    routes.updateEmbedding(route.id, encodeVector(new Float32Array([0.9, 0.1, 0.0])));

    const mockProvider: EmbeddingProvider = {
      name: "mock",
      embed(text: string): Promise<Float32Array | null> {
        if (text.includes("leaked")) {
          return Promise.resolve(new Float32Array([0.92, 0.08, 0.0]));
        }
        return Promise.resolve(new Float32Array([0.0, 0.0, 1.0]));
      },
    };

    const matcher = new RouteMatcher(routes, {
      ...DEFAULT_CONFIG,
      minScore: 0.3,
      embeddings: { enabled: true, model: "mock", weight: 0.6 },
    });

    // Paraphrased semantic query with zero shared keywords still hits via embedding
    const semanticHit = await matcher.matchHybrid(
      { query: "leaked sql handles stall server", repoKey: "repo1" },
      mockProvider,
    );
    expect(semanticHit).toHaveLength(1);
    expect(semanticHit[0]?.breakdown.embeddingScore).toBeGreaterThan(0.9);

    // Unrelated query still returns []
    const weakMiss = await matcher.matchHybrid(
      { query: "css flexbox center button", repoKey: "repo1" },
      mockProvider,
    );
    expect(weakMiss).toEqual([]);
  });
});
