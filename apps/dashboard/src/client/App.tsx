import { useState } from "react";
import { HeaderGlow } from "./components/HeaderGlow.js";
import { AgentsPage } from "./pages/AgentsPage.js";
import { DocsPage } from "./pages/DocsPage.js";
import { RouteDetailPage } from "./pages/RouteDetailPage.js";
import { RoutesPage } from "./pages/RoutesPage.js";
import { SettingsPage } from "./pages/SettingsPage.js";

type Tab = "routes" | "agents" | "settings" | "docs";

const NAV_ITEMS: Array<{ id: Tab; label: string }> = [
  { id: "routes", label: "ROUTES" },
  { id: "agents", label: "AGENTS" },
  { id: "settings", label: "SETTINGS" },
  { id: "docs", label: "DOCS" },
];

export function App() {
  const [tab, setTab] = useState<Tab>("routes");
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div className="min-h-screen bg-black text-zinc-100 md:flex">
      {/* Sticky full-height sidebar so the footer is never clipped */}
      <aside className="flex shrink-0 flex-col border-b border-[#18181b] bg-black md:sticky md:top-0 md:h-screen md:w-56 md:border-b-0 md:border-r">
        <div className="px-6 py-5 md:pb-6 md:pt-7">
          <div className="flex items-center gap-2">
            <span className="text-xl font-semibold tracking-tight text-[#5eead4]">ReRoute</span>
          </div>
        </div>

        <nav
          aria-label="Dashboard navigation"
          className="flex flex-1 gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:overflow-y-auto md:overflow-x-hidden md:px-3 md:pb-0"
        >
          {NAV_ITEMS.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  setTab(item.id);
                  setSelectedRouteId(null);
                }}
                className={`whitespace-nowrap rounded-lg px-3.5 py-2.5 text-left font-mono text-xs tracking-[0.12em] transition ${
                  active
                    ? "bg-gradient-to-r from-[#1d1d21] to-[#121215] font-medium text-white shadow-inner ring-1 ring-white/5"
                    : "text-zinc-400 hover:bg-[#111114] hover:text-zinc-100"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="hidden shrink-0 border-t border-[#18181b] px-5 py-4 md:block">
          <p className="font-mono text-[11px] leading-snug text-zinc-500">
            127.0.0.1 · local only
          </p>
          <p className="mt-1 font-mono text-[11px] leading-snug text-zinc-600">
            No account · No telemetry
          </p>
        </div>
      </aside>

      {/* Main area with subtle teal + amber character glow header */}
      <div className="min-w-0 flex-1 bg-black">
        <HeaderGlow />
        <main className="mx-auto w-full max-w-5xl px-5 pb-16 pt-2 md:px-10">
          {tab === "routes" &&
            (selectedRouteId ? (
              <RouteDetailPage
                routeId={selectedRouteId}
                onBack={() => setSelectedRouteId(null)}
                onDeleted={() => {
                  setSelectedRouteId(null);
                  setRefreshKey((k) => k + 1);
                }}
              />
            ) : (
              <RoutesPage
                onSelectRoute={(id) => setSelectedRouteId(id)}
                refreshKey={refreshKey}
              />
            ))}
          {tab === "agents" && <AgentsPage />}
          {tab === "settings" && (
            <SettingsPage onDataChanged={() => setRefreshKey((k) => k + 1)} />
          )}
          {tab === "docs" && <DocsPage />}
        </main>
      </div>
    </div>
  );
}
