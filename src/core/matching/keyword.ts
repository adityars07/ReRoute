/**
 * Safe tokenization and FTS5 query construction for keyword matching.
 */

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
  "have", "has", "had", "not", "but", "can", "will", "should", "would", "could",
  "into", "about", "when", "where", "which", "what", "how", "why", "fix", "bug",
  "error", "issue", "please", "help", "need", "make", "run", "running", "file",
  "files", "code", "use", "using", "there", "their", "them", "then", "also",
]);

/**
 * Extract normalized alphanumeric tokens suitable for overlap scoring and FTS5.
 */
export function tokenize(input: string): string[] {
  const lower = input.toLowerCase();
  const rawTokens = lower.match(/[a-z0-9][a-z0-9_./:-]{1,}/g) ?? [];
  const tokens: string[] = [];

  for (const raw of rawTokens) {
    // Also split dotted/slashed/camel-like identifiers into searchable parts
    const clean = raw.replace(/^[_.:/-]+|[_.:/-]+$/g, "");
    if (clean.length < 2) {
      continue;
    }
    if (!STOP_WORDS.has(clean)) {
      tokens.push(clean);
    }
    if (/[_./:-]/.test(clean)) {
      for (const part of clean.split(/[_./:-]+/)) {
        if (part.length >= 2 && !STOP_WORDS.has(part)) {
          tokens.push(part);
        }
      }
    }
  }

  return Array.from(new Set(tokens)).slice(0, 32);
}

/**
 * Build a safe FTS5 MATCH query using quoted tokens joined by OR so arbitrary
 * punctuation, stack traces, or operators in user prompts never cause syntax errors.
 */
export function buildFtsQuery(rawQuery: string): string {
  const tokens = tokenize(rawQuery)
    .map((token) => token.replace(/[^a-z0-9]/g, ""))
    .filter((token) => token.length >= 2);

  const unique = Array.from(new Set(tokens)).slice(0, 16);
  if (unique.length === 0) {
    return "";
  }
  return unique.map((token) => `"${token}"*`).join(" OR ");
}

/**
 * Compute Jaccard-like recall-oriented token overlap between query and route text.
 */
export function computeTokenOverlap(queryTokens: readonly string[], targetText: string): number {
  if (queryTokens.length === 0) {
    return 0;
  }
  const targetTokens = new Set(tokenize(targetText));
  if (targetTokens.size === 0) {
    return 0;
  }

  let matched = 0;
  for (const token of queryTokens) {
    if (targetTokens.has(token)) {
      matched += 1;
    } else {
      // Mild prefix match credit for stems/identifiers (e.g. auth -> authentication)
      for (const candidate of targetTokens) {
        if (
          token.length >= 4 &&
          candidate.length >= 4 &&
          (candidate.startsWith(token) || token.startsWith(candidate))
        ) {
          matched += 0.65;
          break;
        }
      }
    }
  }

  return Math.min(1, matched / queryTokens.length);
}

/**
 * Convert SQLite's negative BM25 rank (more negative = better match) into [0, 1].
 */
export function normalizeBm25(bm25Rank: number): number {
  const magnitude = Math.max(0, -bm25Rank);
  if (magnitude === 0) {
    return 0;
  }
  return magnitude / (magnitude + 3.5);
}
