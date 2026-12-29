import { useEffect, useState } from "react";
import {
  deleteAllRoutes,
  fetchMeta,
  fetchSettings,
  saveSettings,
  type ReRouteConfigDto,
} from "../lib/api.js";

export function SettingsPage({ onDataChanged }: { onDataChanged?: () => void }) {
  const [config, setConfig] = useState<ReRouteConfigDto | null>(null);
  const [dataDir, setDataDir] = useState<string>(".reroute/");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    void fetchSettings()
      .then(setConfig)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Failed to load settings"));
    void fetchMeta()
      .then((meta) => setDataDir(meta.dataDir))
      .catch(() => setDataDir(".reroute/"));
  }, []);

  async function persist(next: ReRouteConfigDto) {
    setConfig(next);
    setError(null);
    setStatusMsg(null);
    try {
      const updated = await saveSettings(next);
      setConfig(updated);
      setStatusMsg("Saved to .reroute/config.json");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Save failed");
    }
  }

  async function handleDeleteAll() {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setError(null);
    setStatusMsg(null);
    try {
      const deleted = await deleteAllRoutes();
      setConfirmDelete(false);
      setStatusMsg(`Deleted ${deleted} route(s).`);
      onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-3xl font-semibold tracking-tight text-white">Settings</h1>
        <p className="text-sm text-zinc-400">Stored locally on this machine.</p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}
      {statusMsg && (
        <div role="status" className="rounded-lg border border-[#5eead4]/40 bg-[#5eead4]/10 px-4 py-3 font-mono text-xs text-[#5eead4]">
          {statusMsg}
        </div>
      )}

      {config && (
        <div className="space-y-3">
          {/* Match threshold */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#222226] bg-[#0a0a0c] px-5 py-4">
            <div>
              <div className="text-[15px] font-medium text-white">Match threshold</div>
              <div className="text-xs text-zinc-400">
                Higher means fewer, closer matches ({config.minScore.toFixed(2)})
              </div>
            </div>
            <input
              type="range"
              aria-label="Match threshold"
              min="0.1"
              max="0.9"
              step="0.05"
              value={config.minScore}
              onChange={(e) => setConfig({ ...config, minScore: Number(e.target.value) })}
              onMouseUp={(e) =>
                void persist({ ...config, minScore: Number((e.target as HTMLInputElement).value) })
              }
              onKeyUp={(e) =>
                void persist({ ...config, minScore: Number((e.target as HTMLInputElement).value) })
              }
              className="w-40 accent-[#5eead4]"
            />
          </div>

          {/* Redact secrets */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-[#222226] bg-[#0a0a0c] px-5 py-4">
            <div>
              <div className="text-[15px] font-medium text-white">Redact secrets</div>
              <div className="text-xs text-zinc-400">Always on before saving</div>
            </div>
            <span className="font-mono text-xs font-medium text-[#5eead4]">On</span>
          </div>

          {/* Local embeddings */}
          <div className="space-y-3 rounded-xl border border-[#222226] bg-[#0a0a0c] px-5 py-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[15px] font-medium text-white">Local embeddings</div>
                <div className="text-xs text-zinc-400">Better matching of reworded tasks (Transformers.js)</div>
              </div>
              <input
                type="checkbox"
                aria-label="Enable local embeddings"
                checked={config.embeddings.enabled}
                onChange={(e) =>
                  void persist({
                    ...config,
                    embeddings: { ...config.embeddings, enabled: e.target.checked },
                  })
                }
                className="h-4 w-4 accent-[#5eead4]"
              />
            </div>
            {config.embeddings.enabled && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  aria-label="Embedding model ID"
                  value={config.embeddings.model}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      embeddings: { ...config.embeddings, model: e.target.value },
                    })
                  }
                  className="flex-1 rounded-lg border border-[#222226] bg-black px-3 py-1.5 font-mono text-xs text-zinc-200"
                />
                <button
                  type="button"
                  onClick={() => void persist(config)}
                  className="rounded-lg border border-[#27272a] bg-black px-3 py-1.5 font-mono text-xs text-[#5eead4] hover:border-[#5eead4]/50"
                >
                  Save
                </button>
              </div>
            )}
          </div>

          {/* Data folder */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#222226] bg-[#0a0a0c] px-5 py-4">
            <div>
              <div className="text-[15px] font-medium text-white">Data folder</div>
              <div className="text-xs text-zinc-400">Where routes are stored</div>
            </div>
            <code className="max-w-xs truncate font-mono text-xs text-zinc-200" title={dataDir}>
              {dataDir}
            </code>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <a
              href="/api/export"
              download="reroute-export.json"
              className="rounded-lg border border-[#27272a] bg-[#0a0a0c] px-4 py-2.5 text-sm font-medium text-zinc-200 transition hover:border-[#5eead4]/50 hover:text-white"
            >
              Export routes
            </a>
            <button
              type="button"
              onClick={() => void handleDeleteAll()}
              className="rounded-lg border border-[#27272a] bg-[#0a0a0c] px-4 py-2.5 text-sm font-medium text-red-400 transition hover:border-red-500/50 hover:bg-red-500/10"
            >
              {confirmDelete ? "Confirm delete all" : "Delete all routes"}
            </button>
            {confirmDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="text-xs text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
