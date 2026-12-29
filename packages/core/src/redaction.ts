/**
 * Defense-in-depth, idempotent secret redaction and allowlist sanitization.
 * Runs BEFORE any value is persisted to SQLite or exported to JSON.
 */

const REDACTED = "[REDACTED]";

interface RedactionRule {
  name: string;
  pattern: RegExp;
  replace?: string;
}

const REDACTION_RULES: readonly RedactionRule[] = [
  {
    name: "pem_private_key",
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gi,
    replace: `[REDACTED_PRIVATE_KEY]`,
  },
  { name: "anthropic_key", pattern: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g },
  { name: "openai_key", pattern: /\bsk-(?:proj-|svcacct-|live-|test-)?[A-Za-z0-9_-]{16,}\b/g },
  { name: "github_token", pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { name: "github_pat", pattern: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/g },
  { name: "aws_access_key", pattern: /\b(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}\b/g },
  { name: "google_api_key", pattern: /\bAIza[0-9A-Za-z_-]{30,}\b/g },
  { name: "slack_token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: "stripe_key", pattern: /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { name: "stripe_whsec", pattern: /\bwhsec_[A-Za-z0-9]{16,}\b/g },
  { name: "npm_token", pattern: /\bnpm_[A-Za-z0-9]{20,}\b/g },
  { name: "pypi_token", pattern: /\bpypi-[A-Za-z0-9_-]{24,}\b/g },
  { name: "hf_token", pattern: /\bhf_[A-Za-z0-9]{20,}\b/g },
  { name: "sendgrid_key", pattern: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g },
  { name: "jwt", pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  {
    name: "auth_header",
    pattern: /\b(Authorization\s*:\s*(?:Bearer|Basic|Token)\s+)(?!\[REDACTED)[^\s'",;]+/gi,
    replace: `$1${REDACTED}`,
  },
  {
    name: "bearer_token",
    pattern: /\b(Bearer\s+)(?!\[REDACTED)[A-Za-z0-9._~+/=-]{16,}/gi,
    replace: `$1${REDACTED}`,
  },
  {
    name: "url_credentials",
    pattern: /\b([a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)(?!\[REDACTED)([^@\s/]+)(@)/gi,
    replace: `$1${REDACTED}$3`,
  },
  {
    name: "secret_assignment",
    pattern:
      /(\b(?:password|passwd|pwd|secret|whsec|api[_-]?key|x-api-key|access[_-]?key|auth[_-]?key|auth[_-]?token|private[_-]?token|client[_-]?secret|private[_-]?key|session[_-]?token|refresh[_-]?token|access[_-]?token|webhook[_-]?secret|signing[_-]?secret|signing[_-]?key|database[_-]?url|db[_-]?password|token)\b["']?\s*[:=]\s*["']?)(?!\[REDACTED)([^"'\s,;}\]]{4,})/gi,
    replace: `$1${REDACTED}`,
  },
  {
    name: "aws_secret_assignment",
    pattern: /\b(AWS_SECRET_ACCESS_KEY\s*=\s*["']?)(?!\[REDACTED)[^\s"']+/gi,
    replace: `$1${REDACTED}`,
  },
  {
    name: "cli_secret_flag",
    pattern: /(--(?:token|password|secret|api-key|apikey|auth)\s+)(?!\[REDACTED)([^\s'"]+)/gi,
    replace: `$1${REDACTED}`,
  },
];

function shannonEntropy(value: string): number {
  const counts = new Map<string, number>();
  for (const ch of value) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  const len = value.length;
  for (const count of counts.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function redactHighEntropyTokens(input: string): string {
  return input.replace(/\b[A-Za-z0-9+/=_-]{32,}\b/g, (token) => {
    if (/^[0-9a-f]{32,40}$/i.test(token)) {
      return token;
    }
    if (/^[a-z]+(?:[_-][a-z]+)+$/i.test(token)) {
      return token;
    }
    if (/[A-Za-z]/.test(token) && /[0-9]/.test(token) && shannonEntropy(token) >= 4.0) {
      return REDACTED;
    }
    return token;
  });
}

export function redactSecrets(input: string): string {
  if (!input) {
    return "";
  }
  let output = input;
  for (const rule of REDACTION_RULES) {
    output = output.replace(rule.pattern, rule.replace ?? REDACTED);
  }
  output = redactHighEntropyTokens(output);
  return output;
}

export function sanitizeText(input: string | undefined, maxLength: number): string {
  if (!input) {
    return "";
  }
  const boundedInput = input.length > maxLength * 8 ? input.slice(0, maxLength * 8) : input;
  const singleLine = redactSecrets(boundedInput).replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxLength) {
    return singleLine;
  }
  return `${singleLine.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function extractErrorSignature(errorText: string | undefined, maxLength = 240): string {
  if (!errorText) {
    return "";
  }
  const lines = redactSecrets(errorText.slice(0, 4096))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const errorLine =
    lines.find((line) =>
      /(?:error|exception|failed|assertionerror|typeerror|referenceerror|syntaxerror|err_|cannot find|not found|enoent|panic:)/i.test(
        line,
      ),
    ) ??
    lines[0] ??
    "";

  return sanitizeText(errorLine, maxLength);
}

const FORBIDDEN_CONTENT_KEYS = new Set([
  "content",
  "contents",
  "file_content",
  "file_text",
  "new_string",
  "old_string",
  "new_source",
  "old_source",
  "patch",
  "diff",
  "edits",
  "source",
  "body",
  "text",
]);

export function containsForbiddenContentKey(key: string): boolean {
  return FORBIDDEN_CONTENT_KEYS.has(key.toLowerCase());
}
