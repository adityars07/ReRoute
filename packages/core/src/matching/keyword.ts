const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
  "have", "has", "had", "not", "but", "can", "will", "should", "would", "could",
  "into", "about", "when", "where", "which", "what", "how", "why", "fix", "bug",
  "error", "issue", "please", "help", "need", "make", "run", "running", "file",
  "files", "code", "use", "using", "there", "their", "them", "then", "also",
]);

export function tokenize(input: string): string[] {
  const rawTokens = input.toLowerCase().match(/[a-z0-9][a-z0-9_./:-]{1,}/g) ?? [];
  const tokens: string[] = [];

  for (const raw of rawTokens) {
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

export function normalizeBm25(bm25Rank: number): number {
  const magnitude = Math.max(0, -bm25Rank);
  return magnitude === 0 ? 0 : magnitude / (magnitude + 3.5);
}
