import { sanitizeText } from "./redaction.js";

export interface TestDetectionResult {
  isTestCommand: boolean;
  label: string;
  reason: string;
}

const TEST_RUNNER_PATTERNS: readonly RegExp[] = [
  /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test(?::[a-z0-9:_-]+)?\b/i,
  /\b(?:npm|pnpm|yarn)\s+exec\s+(?:vitest|jest|mocha|ava|uvu|playwright|cypress)\b/i,
  /\b(?:npx|pnpx|bunx)\s+(?:--yes\s+|-y\s+)?(?:vitest|jest|mocha|ava|uvu|tap|node\s+--test|playwright\s+test|cypress\s+run)\b/i,
  /\b(?:vitest|jest|mocha|ava|uvu)\b/i,
  /\bnode\s+(?:--[a-z0-9-]+=?\S*\s+)*--test\b/i,
  /\bbun\s+test\b/i,
  /\bdeno\s+test\b/i,
  /\bplaywright\s+test\b/i,
  /\bcypress\s+run\b/i,
  /\b(?:python3?|py)\s+-m\s+(?:pytest|unittest|nose2?)\b/i,
  /\b(?:pytest|py\.test)\b/i,
  /\buv\s+run\s+(?:--[a-z0-9-]+\s+)*pytest\b/i,
  /\bpoetry\s+run\s+pytest\b/i,
  /\btox\b/i,
  /\bgo\s+test\b/i,
  /\bcargo\s+(?:nextest\s+)?test\b/i,
  /\bzig\s+build\s+test\b/i,
  /\bctest\b/i,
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

const SPOOF_PATTERNS: readonly { pattern: RegExp; reason: string }[] = [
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
];

export function buildCommandLabel(command: string): string {
  const cleaned = command
    .trim()
    .replace(/^(?:[A-Z_][A-Z0-9_]*=(?:"[^"]*"|'[^']*'|\S+)\s+)+/i, "")
    .replace(/^\s*cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*/i, "");
  return sanitizeText(cleaned || command, 120);
}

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
      // ignore invalid user pattern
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
  const segments = cleaned
    .split(/(?:&&|\|\||;|\n)/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) {
    return { isTestCommand: false, label, reason: "no executable segments" };
  }

  for (const rule of SPOOF_PATTERNS) {
    if (rule.pattern.test(trimmed)) {
      return { isTestCommand: false, label, reason: rule.reason };
    }
  }

  const patterns = [...TEST_RUNNER_PATTERNS, ...compileExtraPatterns(extraPatterns)];
  const matchedSegment = segments.some((segment) => {
    if (/^(?:echo|printf|cat|ls|dir|pwd|cd|export|set)\b/i.test(segment)) {
      return false;
    }
    return patterns.some((pattern) => pattern.test(segment));
  });

  if (!matchedSegment) {
    return { isTestCommand: false, label, reason: "no recognized test runner" };
  }

  const lastSegment = segments[segments.length - 1] ?? "";
  if (/^(?:true|exit\s+0|echo\b|printf\b)/i.test(lastSegment)) {
    return { isTestCommand: false, label, reason: "trailing command can mask test exit code" };
  }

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
