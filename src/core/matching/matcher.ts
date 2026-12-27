import type { RouteRepository } from "../storage/route-repo.js";
import type { MatchOptions, MatchResult, ReRouteConfig, RouteWithSteps } from "../types.js";
import { cosineSimilarity, decodeVector, trigramSimilarity } from "./cosine.js";
import type { EmbeddingProvider } from "./embeddings.js";
import { buildFtsQuery, computeTokenOverlap, normalizeBm25, tokenize } from "./keyword.js";

function routeSearchText(route: RouteWithSteps): string {
  const stepText = route.steps
    .map((step) => `${step.target} ${step.summary}`)
    .join(" ");
  return `${route.title} ${route.problemSummary} ${route.errorSignature} ${stepText}`;
}

function statusWeightFor(status: RouteWithSteps["status"]): number {
  switch (status) {
    case "verified":
      return 1.0;
    case "unverified":
      return 0.82;
    case "stale":
      return 0.5;
  }
}

function outcomeWeightFor(route: RouteWithSteps): number {
  const total = route.successCount + route.failureCount;
  if (total === 0) {
    return 1.0;
  }
  const rate = (route.successCount + 1) / (total + 2);
  return 0.65 + rate * 0.45;
}

export class RouteMatcher {
  public constructor(
    private readonly routes: RouteRepository,
    private readonly config: ReRouteConfig,
  ) {}

  /**
   * Synchronous keyword + BM25 + token-overlap + trigram matcher.
   * Weak matches below `minScore` return [].
   */
  public match(options: MatchOptions): MatchResult[] {
    const query = options.query.trim();
    if (!query) {
      return [];
    }

    const limit = Math.max(1, Math.min(20, options.limit ?? this.config.maxRecallResults));
    const minScore = options.minScore ?? this.config.minScore;
    const includeUnverified = options.includeUnverified ?? true;
    const queryTokens = tokenize(query);
    if (queryTokens.length === 0) {
      return [];
    }

    const ftsQuery = buildFtsQuery(query);
    const ftsHits = ftsQuery ? this.routes.searchFts(ftsQuery, 30) : [];
    if (ftsHits.length === 0) {
      return [];
    }

    const results: MatchResult[] = [];
    for (const hit of ftsHits) {
      const route = this.routes.getById(hit.routeId);
      if (!route) {
        continue;
      }
      if (!includeUnverified && route.status === "unverified") {
        continue;
      }

      const fullText = routeSearchText(route);
      const keywordScore = normalizeBm25(hit.bm25);
      const tokenOverlapScore = computeTokenOverlap(queryTokens, fullText);
      const triScore = trigramSimilarity(query, `${route.title} ${route.errorSignature}`);

      if (tokenOverlapScore < 0.2 && triScore < 0.25) {
        continue;
      }

      const baseRelevance = keywordScore * 0.45 + tokenOverlapScore * 0.42 + triScore * 0.13;
      const repoBoost =
        options.repoKey && route.repoKey === options.repoKey ? 1.12 : 1.0;
      const statusWeight = statusWeightFor(route.status);
      const outcomeWeight = outcomeWeightFor(route);

      const finalScore = Number(
        Math.min(1, baseRelevance * repoBoost * statusWeight * outcomeWeight).toFixed(4),
      );
      if (finalScore < minScore) {
        continue;
      }

      results.push({
        route,
        score: finalScore,
        breakdown: {
          keywordScore: Number(keywordScore.toFixed(4)),
          tokenOverlapScore: Number(tokenOverlapScore.toFixed(4)),
          embeddingScore: 0,
          repoBoost,
          statusWeight,
          outcomeWeight: Number(outcomeWeight.toFixed(4)),
        },
      });
    }

    results.sort((a, b) => b.score - a.score);
    return results.slice(0, limit);
  }

  /**
   * Hybrid matcher blending keyword/FTS5 + optional local embeddings when a provider is available.
   * Falls back seamlessly to keyword-only matching when provider is null.
   */
  public async matchHybrid(
    options: MatchOptions,
    provider: EmbeddingProvider | null,
  ): Promise<MatchResult[]> {
    if (!provider) {
      return this.match(options);
    }

    const query = options.query.trim();
    if (!query) {
      return [];
    }

    const queryVec = await provider.embed(query);
    if (!queryVec) {
      return this.match(options);
    }

    const limit = Math.max(1, Math.min(20, options.limit ?? this.config.maxRecallResults));
    const minScore = options.minScore ?? this.config.minScore;
    const includeUnverified = options.includeUnverified ?? true;
    const embWeight = this.config.embeddings.weight;

    // Seed candidates from both FTS5 and stored embeddings
    const keywordMatches = new Map<string, MatchResult>();
    for (const m of this.match({ ...options, minScore: 0, limit: 30 })) {
      keywordMatches.set(m.route.id, m);
    }

    const candidateIds = new Set<string>(keywordMatches.keys());
    const embScores = new Map<string, number>();

    for (const row of this.routes.listEmbeddings()) {
      const vec = decodeVector(row.embedding);
      const sim = cosineSimilarity(queryVec, vec);
      if (sim >= 0.35) {
        embScores.set(row.routeId, sim);
        candidateIds.add(row.routeId);
      }
    }

    const results: MatchResult[] = [];
    for (const routeId of candidateIds) {
      const route = this.routes.getById(routeId);
      if (!route) {
        continue;
      }
      if (!includeUnverified && route.status === "unverified") {
        continue;
      }

      const kw = keywordMatches.get(routeId);
      const kwBase = kw
        ? kw.breakdown.keywordScore * 0.5 + kw.breakdown.tokenOverlapScore * 0.5
        : 0;
      const embScore = embScores.get(routeId) ?? 0;

      const blended = kwBase * (1 - embWeight) + embScore * embWeight;
      const repoBoost =
        options.repoKey && route.repoKey === options.repoKey ? 1.12 : 1.0;
      const statusWeight = statusWeightFor(route.status);
      const outcomeWeight = outcomeWeightFor(route);

      const finalScore = Number(
        Math.min(1, blended * repoBoost * statusWeight * outcomeWeight).toFixed(4),
      );
      if (finalScore < minScore) {
        continue;
      }

      results.push({
        route,
        score: finalScore,
        breakdown: {
          keywordScore: kw?.breakdown.keywordScore ?? 0,
          tokenOverlapScore: kw?.breakdown.tokenOverlapScore ?? 0,
          embeddingScore: Number(embScore.toFixed(4)),
          repoBoost,
          statusWeight,
          outcomeWeight: Number(outcomeWeight.toFixed(4)),
        },
      });
    }

    results.sort((a, b) => b.score - a.score);
    return results.slice(0, limit);
  }
}
