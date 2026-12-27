/**
 * Typed error and non-blocking execution helpers for ReRoute.
 */

export class ReRouteError extends Error {
  public readonly code: string;

  public constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ReRouteError";
    this.code = code;
  }
}

export function isDebugEnabled(): boolean {
  const value = process.env["REROUTE_DEBUG"];
  return value === "1" || value === "true";
}

function formatDetail(detail: unknown): string {
  if (detail instanceof Error) {
    return detail.message;
  }
  if (typeof detail === "string" || typeof detail === "number" || typeof detail === "boolean") {
    return String(detail);
  }
  try {
    return JSON.stringify(detail);
  } catch {
    return "[unserializable]";
  }
}

export function debugLog(scope: string, message: string, detail?: unknown): void {
  if (!isDebugEnabled()) {
    return;
  }
  const suffix = detail === undefined ? "" : ` ${formatDetail(detail)}`;
  process.stderr.write(`[reroute:${scope}] ${message}${suffix}\n`);
}

/**
 * Execute a hook or advisory operation so failures never block the coding agent.
 */
export async function runNonBlocking<T>(
  scope: string,
  fallback: T,
  fn: () => T | Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    debugLog(scope, "Non-blocking error suppressed:", error);
    return fallback;
  }
}
