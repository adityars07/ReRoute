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

/**
 * Check whether a session satisfies the strict verification rule:
 *   1. At least one file edit occurred.
 *   2. A real test command passed STRICTLY AFTER the last file edit.
 *   3. No failing test run occurred after that passing run.
 */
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
    if (event.kind === "prompt") {
      continue;
    }

    const stepKind = event.kind;
    const prev = steps[steps.length - 1];
    // Deduplicate consecutive identical read/search/edit events on the same target
    if (
      prev &&
      prev.kind === stepKind &&
      prev.target === event.target &&
      (stepKind === "read" || stepKind === "search" || stepKind === "edit")
    ) {
      continue;
    }

    steps.push({
      kind: stepKind,
      target: event.target,
      summary: event.summary,
      exitStatus: event.exitStatus,
    });
  }

  if (steps.length <= maxSteps) {
    return steps;
  }

  // Always preserve trailing test verification step(s) when truncating
  const head = steps.slice(0, Math.max(1, maxSteps - 2));
  const tail = steps.slice(-2);
  return [...head, ...tail];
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
    let exitStatus: number | null =
      input.exitStatus === undefined ? null : input.exitStatus;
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
        // Non-test command is not recorded as a verifying test run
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

  /**
   * Attempt to finalize a session into a verified route.
   * Only saves when real tests passed strictly after the last file edit.
   */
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
      new Set(
        events
          .filter((event) => event.kind === "edit" && event.target.length > 0)
          .map((event) => event.target),
      ),
    );

    const lastFailureEvent = [...events]
      .reverse()
      .find((event) => event.isTestRun && event.testPassed === false);

    const errorSignature = lastFailureEvent
      ? extractErrorSignature(lastFailureEvent.summary, 240)
      : "";

    const problemSummary =
      session.promptSummary ||
      (editedTargets.length > 0
        ? `Resolved issue touching ${editedTargets.slice(0, 4).join(", ")}`
        : "Verified fix after passing test run");

    const title = deriveTitle(session.promptSummary, editedTargets);
    const steps = compressEventsToSteps(events, this.config.maxStepsPerRoute);

    const route = this.routes.create({
      title,
      problemSummary,
      errorSignature,
      repoKey: session.repoKey,
      status: "verified",
      source: "auto",
      agent: session.agent,
      testCommandLabel: session.lastTestLabel,
      steps,
    });

    this.sessions.markFinalizedAndClear(sessionId);
    this.sessions.pruneExpired(this.config.sessionTtlHours);

    return { saved: true, route, reason: verification.reason };
  }
}
