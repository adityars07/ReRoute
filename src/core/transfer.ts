import { ReRouteError } from "./errors.js";
import { sanitizeText } from "./redaction.js";
import type { RouteRepository } from "./storage/route-repo.js";
import type { ExportBundle, RouteStatus, RouteStepInput, StepKind } from "./types.js";

const VALID_STATUSES = new Set<RouteStatus>(["verified", "unverified", "stale"]);
const VALID_STEP_KINDS = new Set<StepKind>(["read", "search", "edit", "test", "note"]);

/**
 * Export routes as a redacted JSON bundle. Re-runs redaction defensively on every field.
 */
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

export interface ImportSummary {
  imported: number;
  skippedDuplicates: number;
  invalid: number;
}

/**
 * Validate, redact, and import a ReRoute JSON export bundle.
 * Never executes anything from imported routes.
 * Imported routes are marked source = 'import' and status = 'unverified' unless already verified locally.
 */
export function importExportBundle(
  routesRepo: RouteRepository,
  rawJson: unknown,
  dryRun = false,
): ImportSummary {
  if (typeof rawJson !== "object" || rawJson === null || Array.isArray(rawJson)) {
    throw new ReRouteError("INVALID_BUNDLE", "Import file must be a JSON object.");
  }

  const obj = rawJson as Record<string, unknown>;
  if (obj["format"] !== "reroute-export" || obj["version"] !== 1 || !Array.isArray(obj["routes"])) {
    throw new ReRouteError(
      "INVALID_BUNDLE",
      "Expected a ReRoute export bundle with format='reroute-export' and version=1.",
    );
  }

  let imported = 0;
  let skippedDuplicates = 0;
  let invalid = 0;

  for (const item of obj["routes"]) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      invalid += 1;
      continue;
    }
    const raw = item as Record<string, unknown>;
    const title = typeof raw["title"] === "string" ? sanitizeText(raw["title"], 140) : "";
    const problemSummary =
      typeof raw["problemSummary"] === "string" ? sanitizeText(raw["problemSummary"], 600) : "";
    if (!title) {
      invalid += 1;
      continue;
    }

    const id = typeof raw["id"] === "string" && raw["id"].trim() ? raw["id"].trim() : undefined;
    if (id && routesRepo.getById(id)) {
      skippedDuplicates += 1;
      continue;
    }

    const rawSteps = Array.isArray(raw["steps"]) ? raw["steps"] : [];
    const steps: RouteStepInput[] = [];
    for (const s of rawSteps) {
      if (typeof s !== "object" || s === null || Array.isArray(s)) {
        continue;
      }
      const stepObj = s as Record<string, unknown>;
      const kind = stepObj["kind"];
      if (typeof kind !== "string" || !VALID_STEP_KINDS.has(kind as StepKind)) {
        continue;
      }
      steps.push({
        kind: kind as StepKind,
        target: typeof stepObj["target"] === "string" ? sanitizeText(stepObj["target"], 240) : "",
        summary:
          typeof stepObj["summary"] === "string" ? sanitizeText(stepObj["summary"], 280) : "",
        exitStatus: typeof stepObj["exitStatus"] === "number" ? stepObj["exitStatus"] : null,
      });
    }

    const rawStatus = raw["status"];
    // Imported routes from external files cannot self-attest local verification; mark unverified.
    const status: RouteStatus =
      typeof rawStatus === "string" && VALID_STATUSES.has(rawStatus as RouteStatus)
        ? "unverified"
        : "unverified";

    if (!dryRun) {
      routesRepo.create({
        ...(id ? { id } : {}),
        title,
        problemSummary,
        errorSignature:
          typeof raw["errorSignature"] === "string"
            ? sanitizeText(raw["errorSignature"], 240)
            : "",
        repoKey:
          typeof raw["repoKey"] === "string"
            ? sanitizeText(raw["repoKey"], 64) || "global"
            : "global",
        status,
        source: "import",
        agent:
          typeof raw["agent"] === "string" ? sanitizeText(raw["agent"], 64) || "import" : "import",
        testCommandLabel:
          typeof raw["testCommandLabel"] === "string"
            ? sanitizeText(raw["testCommandLabel"], 120)
            : "",
        steps,
      });
    }
    imported += 1;
  }

  return { imported, skippedDuplicates, invalid };
}
