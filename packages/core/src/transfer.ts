import { ReRouteError } from "./errors.js";
import { sanitizeText } from "./redaction.js";
import { ExportBundleSchema } from "./schemas.js";
import type { RouteRepository } from "./storage/route-repo.js";
import type { ExportBundle } from "./types.js";

export interface ImportSummary {
  imported: number;
  skippedDuplicates: number;
  invalid: number;
}

export function buildExportBundle(routesRepo: RouteRepository, repoKey?: string): ExportBundle {
  const routes = routesRepo.listAllWithSteps(repoKey);
  return {
    format: "reroute-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    routes: routes.map((route) => ({
      id: route.id,
      title: sanitizeText(route.title, 140),
      problemSummary: sanitizeText(route.problemSummary, 600),
      errorSignature: sanitizeText(route.errorSignature, 240),
      repoKey: sanitizeText(route.repoKey, 64) || "global",
      status: route.status,
      source: route.source,
      agent: sanitizeText(route.agent, 64) || "manual",
      testCommandLabel: sanitizeText(route.testCommandLabel, 120),
      createdAt: route.createdAt,
      updatedAt: route.updatedAt,
      steps: route.steps.map((step) => ({
        kind: step.kind,
        target: sanitizeText(step.target, 240),
        summary: sanitizeText(step.summary, 280),
        exitStatus: step.exitStatus,
      })),
    })),
  };
}

export function importExportBundle(
  routesRepo: RouteRepository,
  rawJson: unknown,
  dryRun = false,
): ImportSummary {
  const parsed = ExportBundleSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new ReRouteError(
      "INVALID_BUNDLE",
      `Invalid ReRoute export bundle: ${parsed.error.issues[0]?.message ?? "schema mismatch"}`,
    );
  }

  let imported = 0;
  let skippedDuplicates = 0;
  let invalid = 0;

  for (const item of parsed.data.routes) {
    const title = sanitizeText(item.title, 140);
    if (!title) {
      invalid += 1;
      continue;
    }
    if (item.id && routesRepo.getById(item.id)) {
      skippedDuplicates += 1;
      continue;
    }

    if (!dryRun) {
      // Imported routes can never self-attest local verification; always mark unverified.
      routesRepo.create({
        ...(item.id ? { id: item.id } : {}),
        title,
        problemSummary: sanitizeText(item.problemSummary, 600),
        errorSignature: sanitizeText(item.errorSignature, 240),
        repoKey: sanitizeText(item.repoKey, 64) || "global",
        status: "unverified",
        source: "import",
        agent: sanitizeText(item.agent, 64) || "import",
        testCommandLabel: sanitizeText(item.testCommandLabel, 120),
        steps: item.steps.map((s) => ({
          kind: s.kind,
          target: sanitizeText(s.target, 240),
          summary: sanitizeText(s.summary, 280),
          exitStatus: s.exitStatus ?? null,
        })),
      });
    }
    imported += 1;
  }

  return { imported, skippedDuplicates, invalid };
}
