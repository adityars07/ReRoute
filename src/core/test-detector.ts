import { sanitizeText } from "./redaction.js";

/**
 * Classifies shell commands as real test suite executions vs non-test / spoofed commands.
 * ReRoute NEVER executes saved command labels — they are redacted metadata only.
 */

export interface TestDetectionResult {
  isTestCommand: boolean;
  /** Redacted, concise label (e.g., "vitest run", "pytest tests/auth.py"). */
  label: string;
  /** Reason when rejected or classified. */
  reason: string;
}

/**
 * Known real test runner invocations across Node, Python, Go, Rust, Ruby, Java, .NET, PHP, Elixir.
 */
const TEST_RUNNER_PATTERNS: readonly RegExp[] = [
  // Node / JS / TS package runners
  /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test(?::[a-z0-9:_-]+)?\b/i,
  /\b(?:npm|pnpm|yarn)\s+exec\s+(?:vitest|jest|mocha|ava|uvu|playwright|cypress)\b/i,
  /\b(?:npx|pnpx|bunx)\s+(?:--yes\s+|-y\s+)?(?:vitest|jest|mocha|ava|uvu|tap|node\s+--test|playwright\s+test|cypress\s+run)\b/i,
  /\b(?:vitest|jest|mocha|ava|uvu)\b/i,
  /\bnode\s+(?:--[a-z0-9-]+=?\S*\s+)*--test\b/i,
  /\bbun\s+test\b/i,
  /\bdeno\s+test\b/i,
  /\bplaywright\s+test\b/i,
  /\bcypress\s+run\b/i,
  // Python
  /\b(?:python3?|py)\s+-m\s+(?:pytest|unittest|nose2?)\b/i,
  /\b(?:pytest|py\.test)\b/i,
  /\buv\s+run\s+(?:--[a-z0-9-]+\s+)*pytest\b/i,
  /\bpoetry\s+run\s+pytest\b/i,
  /\btox\b/i,
  // Go / Rust / Zig / C / C++
  /\bgo\s+test\b/i,
  /\bcargo\s+(?:nextest\s+)?test\b/i,
  /\bzig\s+build\s+test\b/i,
  /\bctest\b/i,
  // Ruby / PHP / Elixir / JVM / .NET / Swift
  /\b(?:bundle\s+exec\s+)?(?:rspec|minitest|rake\s+test)\b/i,
  /\brails\s+test\b/i,
  /\b(?:vendor\/bin\/)?(?:phpunit|pest)\b/i,
  /\bmix\s+test\b/i,
  /\b(?:\.\/)?(?:mvn|mvnw)\s+(?:[\w:-]+\s+)*test\b/i,
  /\b(?:\.\/)?(?:gradle|gradlew)\s+(?:[\w:-]+\s+)*test\b/i,
  /\bdotnet\s+test\b/i,
  /\bswift\s+test\b/i,
  /\bmake\s+(?:test|check)\b/i,
];

/**
 * Patterns that spoof success or run in non-verifying modes.
 */
const SPOOF_OR_NON_VERIFY_PATTERNS: readonly { pattern: RegExp; reason: string }[] = [
  { pattern: /\|\|\s*(?:true|exit\s+0|:)\b/i, reason: "exit status masked with || true" },
  { pattern: /;\s*exit\s+0\b/i, reason: "exit status forced with ; exit 0" },
  { pattern: /;\s*true\s*$/i, reason: "trailing ; true masks exit status" },
  { pattern: /\|\s*(?:cat|true|head|tail)\s*$/i, reason: "piped output can mask exit code" },
  { pattern: /\s(?:--help|-h|--version|-v)\b/i, reason: "help/version flag is not a test run" },
  {
    pattern: /\s(?:--list|--collect-only|--list-tests|--show-config|--dry-run)\b/i,
    reason: "listing/dry-run mode does not execute tests",
  },
  {
    pattern: /\b(?:vitest|jest|mocha|pytest|cargo\s+watch)\b[^|&;]*\s(?:--watch|-w)\b(?!\s*=\s*false)/i,
    reason: "watch mode is not a single verified test run",
  },
  {
    pattern: /^\s*(?:echo|printf|cat|ls|dir|pwd|whoami|git\s+(?:status|diff|log|add|commit))\b/i,
    reason: "non-test shell utility",
  },
];

/**
 * Strip leading environment variable assignments (e.g., `API_KEY=secret npm test`)
 * and inline shell redirections to produce a safe, redacted display label.
 */
export function buildCommandLabel(command: string): string {
  const withoutLeadingEnvs = command
    .trim()
    .replace(/^(?:[A-Z_][A-Z0-9_]*=(?:"[^"]*"|'[^']*'|\S+)\s+)+/i, "")
    .replace(/^\s*cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*/i, "");

  return sanitizeText(withoutLeadingEnvs || command, 120);
}

/**
 * Strip quoted echo/print arguments and comments before matching test runner patterns
 * so `echo "npm test passed"` is never misclassified as a real test run.
 */
function stripNonExecutableSegments(command: string): string {
  return command
    .replace(/#[^\n]*$/gm, "")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'[^']*'/g, "''");
}

function compileExtraPatterns(extraPatterns: readonly string[]): RegExp[] {
  const compiled: RegExp[] = [];
  for (const raw of extraPatterns) {
    try {
      compiled.push(new RegExp(raw, "i"));
    } catch {
      // Ignore invalid user regex safely
    }
  }
  return compiled;
}

export function detectTestCommand(
  command: string,
  extraPatterns: readonly string[] = [],
): TestDetectionResult {
  const trimmed = command.trim();
  if (!trimmed) {
    return { isTestCommand: false, label: "", reason: "empty command" };
  }

  const label = buildCommandLabel(trimmed);
  const cleaned = stripNonExecutableSegments(trimmed);

  // Split shell chains and evaluate segments individually
  const segments = cleaned
    .split(/(?:&&|\|\||;|\n)/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) {
    return { isTestCommand: false, label, reason: "no executable segments" };
  }

  // Reject spoofing/masking patterns on the full command
  for (const rule of SPOOF_OR_NON_VERIFY_PATTERNS) {
    if (rule.pattern.test(trimmed) && rule.pattern !== SPOOF_OR_NON_VERIFY_PATTERNS[SPOOF_OR_NON_VERIFY_PATTERNS.length - 1]?.pattern) {
      return { isTestCommand: false, label, reason: rule.reason };
    }
  }

  // Check if any executable segment matches a real test runner (skip pure cd/env/echo)
  const patterns = [...TEST_RUNNER_PATTERNS, ...compileExtraPatterns(extraPatterns)];

  let matchedSegment = false;
  for (const segment of segments) {
    if (/^(?:echo|printf|cat|ls|dir|pwd|cd|export|set)\b/i.test(segment)) {
      continue;
    }
    if (patterns.some((pattern) => pattern.test(segment))) {
      matchedSegment = true;
      break;
    }
  }

  if (!matchedSegment) {
    return { isTestCommand: false, label, reason: "no recognized test runner" };
  }

  // Ensure the final command segment isn't overriding exit code with `echo`/`true`
  const lastSegment = segments[segments.length - 1] ?? "";
  if (/^(?:true|exit\s+0|echo\b|printf\b)/i.test(lastSegment)) {
    return { isTestCommand: false, label, reason: "trailing command can mask test exit code" };
  }

  // Reject vitest bare invocation without `run` when interactive (allow `vitest run`, `npx vitest run`, CI=1 vitest)
  if (
    /\bvitest\b/i.test(cleaned) &&
    !/\bvitest\s+run\b/i.test(cleaned) &&
    !/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b/i.test(cleaned) &&
    !/\bCI=(?:1|true)\b/i.test(trimmed) &&
    !/\b--run\b/i.test(trimmed)
  ) {
    return { isTestCommand: false, label, reason: "bare vitest without run/CI may run in watch mode" };
  }

  return { isTestCommand: true, label, reason: "matched test runner" };
}
