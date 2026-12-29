import { useEffect, useState } from "react";
import { deleteRoute, fetchRouteDetail, type RouteItem } from "../lib/api.js";

function stepLabel(kind: string): string {
  if (kind === "test") return "Run test";
  if (kind === "edit") return "Edit file";
  if (kind === "read") return "Read file";
  if (kind === "search") return "Search";
  return "Note";
}

export function RouteDetailPage({
  routeId,
  onBack,
  onDeleted,
}: {
  routeId: string;
  onBack: () => void;
  onDeleted: () => void;
}) {
  const [route, setRoute] = useState<RouteItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setError(null);
    fetchRouteDetail(routeId)
      .then((data) => {
        if (active) setRoute(data);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load route");
      });
    return () => {
      active = false;
    };
  }, [routeId]);

  function copySteps() {
    if (!route) return;
    const lines = [
      route.title,
      ...(route.steps ?? []).map((s, idx) => `${idx + 1}. [${s.kind}] ${s.target || s.summary}`),
    ];
    void navigator.clipboard.writeText(lines.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function handleDelete() {
    if (!route || deleting) return;
    setDeleting(true);
    try {
      await deleteRoute(route.id);
      onDeleted();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Delete failed");
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="text-sm text-zinc-400 transition hover:text-[#5eead4]"
      >
        Back to routes
      </button>

      {error && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {!route && !error && <p className="font-mono text-xs text-zinc-500">Loading route…</p>}

      {route && (
        <article className="space-y-7">
          <header className="space-y-2">
            <h1 className="text-3xl font-semibold tracking-tight text-white">{route.title}</h1>
            <p className="text-sm text-zinc-400">
              {route.status === "verified"
                ? "Verified route. Saved after real tests passed."
                : route.status === "unverified"
                  ? "Added manually or imported. Unverified."
                  : "Marked stale after repeated failures."}
              {route.problemSummary && route.problemSummary !== route.title
                ? ` ${route.problemSummary}`
                : ""}
            </p>
            <p className="font-mono text-xs text-zinc-500">
              {route.id} · {route.agent} · confidence {route.confidence.toFixed(2)} · ok:{route.successCount} fail:{route.failureCount}
            </p>
          </header>

          {route.errorSignature && (
            <section className="space-y-1.5">
              <h2 className="font-mono text-xs uppercase tracking-wider text-zinc-500">
                Redacted error signature
              </h2>
              <pre className="overflow-x-auto rounded-xl border border-[#222226] bg-[#0a0a0c] px-4 py-3 font-mono text-xs text-[#f59e0b]">
                {route.errorSignature}
              </pre>
            </section>
          )}

          <section className="space-y-4">
            <h2 className="text-lg font-semibold text-white">Steps</h2>
            {(route.steps ?? []).length === 0 ? (
              <p className="text-sm text-zinc-500">No steps recorded.</p>
            ) : (
              <ol className="space-y-5 border-l-2 border-[#5eead4] pl-5">
                {(route.steps ?? []).map((step) => (
                  <li key={step.id} className="space-y-0.5">
                    <div className="text-sm font-semibold text-white">
                      {step.summary && step.summary !== step.target ? step.summary : stepLabel(step.kind)}
                    </div>
                    {step.target && (
                      <div className="font-mono text-xs text-zinc-400">{step.target}</div>
                    )}
                    {step.exitStatus !== null && (
                      <div className={`font-mono text-[11px] ${step.exitStatus === 0 ? "text-[#5eead4]" : "text-[#f59e0b]"}`}>
                        exit {step.exitStatus}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={copySteps}
              className="rounded-lg border border-[#27272a] bg-[#0a0a0c] px-4 py-2.5 text-sm font-medium text-zinc-200 transition hover:border-[#5eead4]/50 hover:text-white"
            >
              {copied ? "Copied" : "Copy steps"}
            </button>
            <button
              type="button"
              onClick={() => void handleDelete()}
              disabled={deleting}
              className="rounded-lg border border-[#27272a] bg-[#0a0a0c] px-4 py-2.5 text-sm font-medium text-red-400 transition hover:border-red-500/50 hover:bg-red-500/10 disabled:opacity-50"
            >
              {deleting ? "Deleting…" : "Forget route"}
            </button>
          </div>

          {(route.outcomes ?? []).length > 0 && (
            <section className="space-y-2 border-t border-[#18181b] pt-5">
              <h2 className="font-mono text-xs uppercase tracking-wider text-zinc-500">
                Outcome history
              </h2>
              <ul className="space-y-1.5">
                {(route.outcomes ?? []).map((out) => (
                  <li
                    key={out.id}
                    className="flex flex-wrap items-center justify-between rounded-lg border border-[#1f1f23] bg-[#0a0a0c] px-3.5 py-2 font-mono text-xs"
                  >
                    <span className="text-zinc-200">{out.result}</span>
                    <span className="text-zinc-500">
                      est. saved: {out.toolCallsSavedEstimate} · {out.createdAt.slice(0, 19).replace("T", " ")}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </article>
      )}
    </div>
  );
}
