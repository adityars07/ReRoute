import type { MatchResult, RouteRecord, RouteWithSteps } from "../core/types.js";

export function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

export function formatShortDate(iso: string): string {
  return iso.slice(0, 10);
}

export function printRouteList(routes: readonly RouteRecord[]): void {
  if (routes.length === 0) {
    process.stdout.write("No routes saved yet.\n");
    return;
  }

  for (const route of routes) {
    const tag = `[${route.status}]`.padEnd(12);
    const stats = `uses:${route.useCount} ok:${route.successCount} fail:${route.failureCount}`;
    process.stdout.write(
      `${route.id}  ${tag}  ${route.title}  (${route.agent}, ${stats}, ${formatShortDate(route.updatedAt)})\n`,
    );
  }
}

export function printRouteDetail(route: RouteWithSteps): void {
  process.stdout.write(`ID:       ${route.id}\n`);
  process.stdout.write(`Title:    ${route.title}\n`);
  process.stdout.write(`Status:   ${route.status} (source: ${route.source}, agent: ${route.agent})\n`);
  process.stdout.write(`RepoKey:  ${route.repoKey}\n`);
  process.stdout.write(`Updated:  ${route.updatedAt}\n`);
  process.stdout.write(
    `Outcomes: uses=${route.useCount}, success=${route.successCount}, failure=${route.failureCount}, confidence=${route.confidence.toFixed(2)}\n`,
  );
  if (route.testCommandLabel) {
    process.stdout.write(`Test:     ${route.testCommandLabel} (label only — never executed)\n`);
  }
  if (route.problemSummary) {
    process.stdout.write(`Problem:  ${route.problemSummary}\n`);
  }
  if (route.errorSignature) {
    process.stdout.write(`Error:    ${route.errorSignature}\n`);
  }
  process.stdout.write("Steps:\n");
  if (route.steps.length === 0) {
    process.stdout.write("  (none)\n");
    return;
  }
  for (const step of route.steps) {
    const exit = step.exitStatus === null ? "" : ` [exit ${step.exitStatus}]`;
    const target = step.target ? ` ${step.target}` : "";
    process.stdout.write(`  ${step.seq}. ${step.kind}${target}${exit}\n`);
    if (step.summary && step.summary !== `${step.kind} ${step.target}`.trim()) {
      process.stdout.write(`     ${step.summary}\n`);
    }
  }
}

export function printMatches(matches: readonly MatchResult[]): void {
  if (matches.length === 0) {
    process.stdout.write("No strong matches found.\n");
    return;
  }
  for (const match of matches) {
    const { route, score } = match;
    process.stdout.write(
      `${score.toFixed(2)}  ${route.id}  [${route.status}]  ${route.title}\n`,
    );
    if (route.errorSignature) {
      process.stdout.write(`      error: ${route.errorSignature}\n`);
    }
    const edits = route.steps
      .filter((s) => s.kind === "edit")
      .map((s) => s.target)
      .filter(Boolean)
      .slice(0, 4);
    if (edits.length > 0) {
      process.stdout.write(`      files: ${edits.join(", ")}\n`);
    }
  }
}
