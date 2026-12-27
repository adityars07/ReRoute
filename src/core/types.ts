/**
 * Core agent-agnostic domain types for ReRoute.
 */

export type RouteStatus = "verified" | "unverified" | "stale";

export type RouteSource = "auto" | "manual" | "import";

export type StepKind = "read" | "search" | "edit" | "test" | "note";

export type OutcomeResult = "success" | "failure" | "partial" | "skipped";

export interface RouteStepInput {
  kind: StepKind;
  target: string;
  summary: string;
  exitStatus?: number | null;
}

export interface RouteStep extends RouteStepInput {
  id: number;
  routeId: string;
  seq: number;
  exitStatus: number | null;
}

export interface RouteRecord {
  id: string;
  title: string;
  problemSummary: string;
  errorSignature: string;
  repoKey: string;
  status: RouteStatus;
  source: RouteSource;
  agent: string;
  /** Redacted display label only. NEVER executed. */
  testCommandLabel: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
  useCount: number;
  successCount: number;
  failureCount: number;
  confidence: number;
}

export interface RouteWithSteps extends RouteRecord {
  steps: RouteStep[];
}

export interface CreateRouteInput {
  id?: string;
  title: string;
  problemSummary: string;
  errorSignature?: string;
  repoKey?: string;
  status: RouteStatus;
  source: RouteSource;
  agent?: string;
  testCommandLabel?: string;
  steps: RouteStepInput[];
}

export interface SessionRecord {
  sessionId: string;
  agent: string;
  repoKey: string;
  promptSummary: string;
  lastEditSeq: number;
  lastPassSeq: number;
  lastFailSeq: number;
  lastTestLabel: string;
  finalizedAt: string | null;
  updatedAt: string;
}

export type SessionEventKind = "prompt" | "read" | "search" | "edit" | "test" | "note";

export interface SessionEventInput {
  sessionId: string;
  agent: string;
  cwd?: string;
  kind: SessionEventKind;
  target?: string;
  summary?: string;
  /** Raw command string solely for in-memory test classification & redaction; never persisted raw. */
  command?: string;
  exitStatus?: number | null;
  /** Explicit test pass indicator when exit status is known by caller or test detector. */
  passed?: boolean;
  /** Optional raw error text solely for extracting a redacted short signature. */
  errorText?: string;
}

export interface SessionEventRecord {
  id: number;
  sessionId: string;
  seq: number;
  kind: SessionEventKind;
  target: string;
  summary: string;
  isTestRun: boolean;
  testPassed: boolean | null;
  exitStatus: number | null;
  ts: string;
}

export interface MatchBreakdown {
  keywordScore: number;
  tokenOverlapScore: number;
  embeddingScore: number;
  repoBoost: number;
  statusWeight: number;
  outcomeWeight: number;
}

export interface MatchResult {
  route: RouteWithSteps;
  score: number;
  breakdown: MatchBreakdown;
}

export interface MatchOptions {
  query: string;
  repoKey?: string;
  limit?: number;
  minScore?: number;
  includeUnverified?: boolean;
}

export interface OutcomeRecord {
  id: number;
  routeId: string;
  sessionId: string | null;
  result: OutcomeResult;
  toolCallsSavedEstimate: number;
  createdAt: string;
}

export interface ReRouteStats {
  totalRoutes: number;
  verifiedRoutes: number;
  unverifiedRoutes: number;
  staleRoutes: number;
  totalUses: number;
  totalSuccesses: number;
  totalFailures: number;
  estimatedToolCallsSaved: number;
  activeSessions: number;
  byAgent: Record<string, number>;
}

export interface ReRouteConfig {
  minScore: number;
  maxRecallResults: number;
  sessionTtlHours: number;
  maxSessionEvents: number;
  maxStepsPerRoute: number;
  autoSave: boolean;
  embeddings: {
    enabled: boolean;
    model: string;
    weight: number;
  };
  extraTestPatterns: string[];
}

export interface ExportBundle {
  format: "reroute-export";
  version: 1;
  exportedAt: string;
  routes: Array<{
    id: string;
    title: string;
    problemSummary: string;
    errorSignature: string;
    repoKey: string;
    status: RouteStatus;
    source: RouteSource;
    agent: string;
    testCommandLabel: string;
    createdAt: string;
    updatedAt: string;
    steps: RouteStepInput[];
  }>;
}
