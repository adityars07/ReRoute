import { useEffect, useState } from "react";
import { fetchRoutes, fetchStats, type RouteItem, type StatsData } from "../lib/api.js";

function statusText(status: RouteItem["status"]): { label: string; color: string } {
  if (status === "verified") return { label: "Tests passed", color: "text-[#5eead4]" };
  if (status === "unverified") return { label: "Added by hand, unverified", color: "text-[#f59e0b]" };
  return { label: "Needs review", color: "text-red-400" };
}

export function RoutesPage({
  onSelectRoute,
  refreshKey,
}: {
  onSelectRoute: (id: string) => void;
  refreshKey: number;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [stats, setStats] = useState<StatsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void fetchStats().then(setStats).catch(() => setStats(null));
  }, [refreshKey]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      fetchRoutes(query, status)
        .then((items) => {
          if (active) setRoutes(items);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, status, refreshKey]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight text-white">Saved Routes</h1>
        <span className="font-mono text-xs text-zinc-500">
          {stats ? `${stats.totalRoutes} saved · ${stats.verifiedRoutes} verified` : "Local .reroute/"}
        </span>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="route-search" className="text-sm text-zinc-300">
            Search routes
          </label>
          <select
            aria-label="Filter routes by status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-lg border border-[#222226] bg-[#0a0a0c] px-2.5 py-1 font-mono text-xs text-zinc-300"
          >
            <option value="">All statuses</option>
            <option value="verified">Tests passed</option>
            <option value="unverified">Unverified</option>
            <option value="stale">Needs review</option>
          </select>
        </div>
        <input
          id="route-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder=""
          className="w-full rounded-xl border border-[#222226] bg-[#0a0a0c] px-4 py-3.5 text-sm text-white placeholder-zinc-600 transition focus:border-[#5eead4]/60 focus:outline-none"
        />
      </div>

      {loading ? (
        <p className="py-4 font-mono text-xs text-zinc-500">Searching local SQLite index…</p>
      ) : routes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#222226] bg-[#0a0a0c] p-8 text-center">
          <p className="text-sm text-zinc-300">
            {query.trim()
              ? "No routes cleared the minimum recall threshold."
              : "No routes saved in .reroute/ yet."}
          </p>
          <p className="mt-2 font-mono text-xs text-zinc-500">
            Try: reroute save --title &quot;Fix auth test&quot; --file src/auth.ts
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {routes.map((route) => {
            const st = statusText(route.status);
            const subtitle = route.testCommandLabel || route.errorSignature || route.problemSummary || route.id;
            return (
              <button
                key={route.id}
                type="button"
                onClick={() => onSelectRoute(route.id)}
                className="flex w-full flex-wrap items-center justify-between gap-4 rounded-xl border border-[#222226] bg-[#0a0a0c] px-5 py-4 text-left transition hover:border-[#5eead4]/40 hover:bg-[#101214]"
              >
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-[15px] font-medium text-white">{route.title}</h2>
                  <p className="mt-1 truncate font-mono text-xs text-zinc-400">{subtitle}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {typeof route.score === "number" && (
                    <span className="font-mono text-xs text-zinc-500">
                      {route.score.toFixed(2)}
                    </span>
                  )}
                  <span className={`font-mono text-xs font-medium ${st.color}`}>{st.label}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
