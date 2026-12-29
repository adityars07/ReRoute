import { computeRepoKey, normalizeRelativePath } from "./paths.js";
import { extractErrorSignature, sanitizeText } from "./redaction.js";
import type { RouteRepository } from "./storage/route-repo.js";
import type { SessionRepository } from "./storage/session-repo.js";
import { detectTestCommand } from "./test-detector.js";
import type {
  ReRouteConfig,
  RouteStepInput,
  RouteWithSteps,
  SessionEventInput,
  SessionEventRecord,
  SessionRecord,
} from "./types.js";

export interface CaptureResult {
  event: SessionEventRecord;
  isTestRun: boolean;
  testPassed: boolean | null;
}

export interface FinalizeResult {
  saved: boolean;
  route: RouteWithSteps | null;
  reason: string;
}

export function isSessionVerifiedForAutoSave(session: SessionRecord): {
  ok: boolean;
  reason: string;
} {
  if (session.lastEditSeq <= 0) {
    return { ok: false, reason: "no file edit recorded before test pass" };
  }
  if (session.lastPassSeq <= 0) {
    return { ok: false, reason: "no passing real test run recorded" };
  }
  if (session.lastPassSeq <= session.lastEditSeq) {
    return { ok: false, reason: "files were edited after the last passing test run" };
  }
  if (session.lastFailSeq > session.lastPassSeq) {
    return { ok: false, reason: "a test run failed after the last passing test run" };
  }
  return { ok: true, reason: "verified passing test run after last file edit" };
}

function deriveTitle(promptSummary: string, editedTargets: readonly string[]): string {
  if (promptSummary) {
    const firstSentence = promptSummary.split(/[.!?\n]/)[0]?.trim() ?? promptSummary;
    if (firstSentence.length >= 6) {
      return sanitizeText(firstSentence, 120);
    }
  }
  if (editedTargets.length > 0) {
    const first = editedTargets[0] ?? "files";
    const extra = editedTargets.length > 1 ? ` (+${editedTargets.length - 1} more)` : "";
    return sanitizeText(`Update ${first}${extra}`, 120);
  }
  return "Verified bugfix route";
}

function compressEventsToSteps(
  events: readonly SessionEventRecord[],
  maxSteps: number,
): RouteStepInput[] {
  const steps: RouteStepInput[] = [];
  for (const event of events) {
    if (event.kind === "prompt") continue;
    const prev = steps[steps.length - 1];
    if (
      prev &&
      prev.kind === event.kind &&
      prev.target === event.target &&
      (event.kind === "read" || event.kind === "search" || event.kind === "edit")
    ) {
      continue;
    }
    steps.push({
      kind: event.kind,
      target: event.target,
      summary: event.summary,
      exitStatus: event.exitStatus,
    });
  }
  if (steps.length <= maxSteps) return steps;
  return [...steps.slice(0, Math.max(1, maxSteps - 2)), ...steps.slice(-2)];
}

export class CaptureService {
  public constructor(
    private readonly sessions: SessionRepository,
    private readonly routes: RouteRepository,
    private readonly config: ReRouteConfig,
  ) {}

  public recordEvent(input: SessionEventInput): CaptureResult {
    const repoKey = computeRepoKey(input.cwd);
    let isTestRun = false;
    let testPassed: boolean | null = null;
    let exitStatus: number | null = input.exitStatus === undefined ? null : input.exitStatus;
    let target = input.target ? normalizeRelativePath(input.target, input.cwd) : "";
    let summary = sanitizeText(input.summary, 280);

    if (input.kind === "test") {
      const commandText = input.command ?? input.target ?? "";
      const detection = detectTestCommand(commandText, this.config.extraTestPatterns);
      isTestRun = detection.isTestCommand;
      target = detection.label || sanitizeText(target, 120);

      if (input.passed !== undefined) {
        testPassed = input.passed;
      } else if (exitStatus !== null) {
        testPassed = exitStatus === 0;
      }

      if (isTestRun) {
        const statusWord =
          testPassed === true ? "passed" : testPassed === false ? "failed" : "completed";
        const errorSig =
          testPassed === false && input.errorText
            ? ` — ${extractErrorSignature(input.errorText, 120)}`
            : "";
        summary = sanitizeText(`test ${statusWord}: ${target}${errorSig}`, 280);
      } else {
        summary = sanitizeText(`command (${detection.reason})`, 160);
      }
    } else if (input.kind === "prompt") {
      target = "prompt";
      summary = sanitizeText(input.summary ?? "", 500);
    } else if (input.kind === "edit") {
      target = sanitizeText(target, 240);
      summary = sanitizeText(summary || `edited ${target || "file"}`, 240);
      exitStatus = null;
    } else if (input.kind === "read" || input.kind === "search") {
      target = sanitizeText(target, 240);
      summary = sanitizeText(summary || `${input.kind} ${target || "workspace"}`, 240);
      exitStatus = null;
    }

    const event = this.sessions.appendEvent({
      sessionId: input.sessionId,
      agent: sanitizeText(input.agent, 64) || "unknown",
      repoKey,
      kind: input.kind,
      target,
      summary,
      isTestRun,
      testPassed,
      exitStatus,
      maxEvents: this.config.maxSessionEvents,
    });

    return { event, isTestRun, testPassed };
  }

  public finalizeSession(sessionId: string): FinalizeResult {
    if (!this.config.autoSave) {
      return { saved: false, route: null, reason: "autoSave disabled in config" };
    }
    const session = this.sessions.getSession(sessionId);
    if (!session) {
      return { saved: false, route: null, reason: "session not found" };
    }
    const verification = isSessionVerifiedForAutoSave(session);
    if (!verification.ok) {
      return { saved: false, route: null, reason: verification.reason };
    }

    const events = this.sessions.getEvents(sessionId);
    const editedTargets = Array.from(
      new Set(events.filter((e) => e.kind === "edit" && e.target.length > 0).map((e) => e.target)),
    );
    const lastFailure = [...events]
      .reverse()
      .find((e) => e.isTestRun && e.testPassed === false);

    const route = this.routes.create({
      title: deriveTitle(session.promptSummary, editedTargets),
      problemSummary:
        session.promptSummary ||
        (editedTargets.length > 0
          ? `Resolved issue touching ${editedTargets.slice(0, 4).join(", ")}`
          : "Verified fix after passing test run"),
      errorSignature: lastFailure ? extractErrorSignature(lastFailure.summary, 240) : "",
      repoKey: session.repoKey,
      status: "verified",
      source: "auto",
      agent: session.agent,
      testCommandLabel: session.lastTestLabel,
      steps: compressEventsToSteps(events, this.config.maxStepsPerRoute),
    });

    this.sessions.markFinalizedAndClear(sessionId);
    this.sessions.pruneExpired(this.config.sessionTtlHours);

    return { saved: true, route, reason: verification.reason };
  }
}
